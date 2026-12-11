const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');

const ACCESS_SECRET = process.env.JWT_SECRET;
const ACCESS_EXPIRES = process.env.JWT_ACCESS_EXPIRES_IN || '15m';
const REFRESH_EXPIRES = process.env.JWT_REFRESH_EXPIRES_IN || '7d';
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 30;

function parseDurationToMs(str, fallbackMs) {
  if (!str) return fallbackMs;
  const m = String(str).match(/^(\d+)([smhd])$/);
  if (!m) return fallbackMs;
  const n = parseInt(m[1], 10);
  const unit = { s: 1000, m: 60000, h: 3600000, d: 86400000 }[m[2]];
  return n * unit;
}

/**
 * Daftarkan akun PEMILIK baru.
 */
async function register({ full_name, username, email, password }) {
  const existing = await pool.query(
    'SELECT id FROM users WHERE username = $1 OR email = $2',
    [username, email]
  );
  if (existing.rows.length > 0) {
    const err = new Error('Username atau email sudah terdaftar');
    err.statusCode = 409;
    throw err;
  }

  const passwordHash = bcrypt.hashSync(password, 10);
  const result = await pool.query(
    `INSERT INTO users (full_name, username, email, password_hash, role)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [full_name, username, email, passwordHash, 'PEMILIK']
  );

  const user = { id: result.rows[0].id, full_name, username, email, role: 'PEMILIK' };
  const accessToken = generateAccessToken(user);
  const refreshToken = jwt.sign({ id: user.id }, ACCESS_SECRET, { expiresIn: REFRESH_EXPIRES });
  const expiresAt = new Date(Date.now() + parseDurationToMs(REFRESH_EXPIRES, 7 * 24 * 60 * 60 * 1000));
  await pool.query(
    'INSERT INTO refresh_tokens (user_id, token, expires_at) VALUES ($1, $2, $3)',
    [user.id, refreshToken, expiresAt]
  );
  return { user, accessToken, refreshToken };
}

/**
 * Login: cek lockout, verifikasi kredensial, buat Access Token + Refresh Token (simpan di DB).
 */
async function login({ username, password }) {
  // Cek apakah akun terkunci
  const userResult = await pool.query(
    'SELECT id, full_name, username, email, password_hash, role, failed_attempts, locked_until FROM users WHERE username = $1 OR email = $2',
    [username, username]
  );
  const user = userResult.rows[0];
  if (!user) {
    const err = new Error('Username atau password salah');
    err.statusCode = 401;
    throw err;
  }

  // Cek lockout
  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    const err = new Error(`Akun terkunci sementara karena terlalu banyak percobaan gagal. Coba lagi setelah ${user.locked_until}`);
    err.statusCode = 403;
    throw err;
  }

  // Verifikasi password
  const valid = bcrypt.compareSync(password, user.password_hash);
  if (!valid) {
    // Increment failed attempts
    let newFailed = (user.failed_attempts || 0) + 1;
    let lockedUntil = null;
    if (newFailed >= MAX_FAILED_ATTEMPTS) {
      const lockUntil = new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000);
      lockedUntil = lockUntil;
      newFailed = newFailed;
    }
    await pool.query(
      'UPDATE users SET failed_attempts = $1, locked_until = $2 WHERE id = $3',
      [newFailed, lockedUntil, user.id]
    );

    const err = new Error('Username atau password salah');
    err.statusCode = 401;
    throw err;
  }

  // Login berhasil: reset failed attempts
  await pool.query(
    'UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = $1',
    [user.id]
  );

  const userSafe = { id: user.id, full_name: user.full_name, username: user.username, email: user.email, role: user.role };
  const accessToken = generateAccessToken(userSafe);

  // Simpan Refresh Token ke DB
  const refreshToken = jwt.sign({ id: user.id }, ACCESS_SECRET, { expiresIn: REFRESH_EXPIRES });
  const expiresAt = new Date(Date.now() + parseDurationToMs(REFRESH_EXPIRES, 7 * 24 * 60 * 60 * 1000));
  await pool.query(
    'INSERT INTO refresh_tokens (user_id, token, expires_at) VALUES ($1, $2, $3)',
    [user.id, refreshToken, expiresAt]
  );

  return { user: userSafe, accessToken, refreshToken };
}

/**
 * Refresh Access Token menggunakan Refresh Token (verifikasi dari DB).
 */
async function refresh(refreshToken) {
  let decoded;
  try {
    decoded = jwt.verify(refreshToken, ACCESS_SECRET);
  } catch (err) {
    const e = new Error('Refresh Token tidak valid atau kedaluwarsa');
    e.statusCode = 401;
    throw e;
  }

  // Verifikasi token masih ada di DB dan belum expired
  const tokenResult = await pool.query(
    'SELECT id, user_id FROM refresh_tokens WHERE token = $1 AND expires_at > NOW()',
    [refreshToken]
  );
  if (tokenResult.rows.length === 0) {
    const err = new Error('Refresh Token tidak valid atau sudah dicabut');
    err.statusCode = 401;
    throw err;
  }

  const userResult = await pool.query(
    'SELECT id, full_name, username, email, role FROM users WHERE id = $1',
    [decoded.id]
  );
  const user = userResult.rows[0];
  if (!user) {
    const err = new Error('Pengguna tidak ditemukan');
    err.statusCode = 404;
    throw err;
  }

  const userSafe = { id: user.id, full_name: user.full_name, username: user.username, email: user.email, role: user.role };
  const accessToken = generateAccessToken(userSafe);
  return { accessToken, user: userSafe };
}

/**
 * Logout: hapus Refresh Token dari DB (cabut akses sisi server).
 */
async function logout(refreshToken, userId) {
  if (refreshToken) {
    await pool.query(
      'DELETE FROM refresh_tokens WHERE token = $1 AND user_id = $2',
      [refreshToken, userId]
    );
  } else {
    // Cabut semua token milik user
    await pool.query('DELETE FROM refresh_tokens WHERE user_id = $1', [userId]);
  }
  return { message: 'Berhasil keluar' };
}

/**
 * Ambil profil pengguna yang sedang login (tanpa password_hash).
 */
async function getProfile(userId) {
  const result = await pool.query(
    'SELECT id, full_name, username, email, role, created_at FROM users WHERE id = $1',
    [userId]
  );
  return result.rows[0] || null;
}

function generateAccessToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role },
    ACCESS_SECRET,
    { expiresIn: ACCESS_EXPIRES }
  );
}

module.exports = { register, login, refresh, logout, getProfile, MAX_FAILED_ATTEMPTS, LOCKOUT_MINUTES };
