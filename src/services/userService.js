const bcrypt = require('bcryptjs');
const pool = require('../config/db');

/**
 * Dapatkan daftar akun kasir (hanya role KASIR), dengan pencarian opsional.
 */
async function listKasir(search = '') {
  let sql = 'SELECT id, full_name, username, email, role, created_at FROM users WHERE role = $1';
  const params = ['KASIR'];
  if (search) {
    sql += ' AND (full_name ILIKE $2 OR username ILIKE $3)';
    params.push(`%${search}%`, `%${search}%`);
  }
  sql += ' ORDER BY created_at DESC';
  const result = await pool.query(sql, params);
  return result.rows;
}

/**
 * Detail akun kasir berdasarkan ID.
 */
async function getKasirById(id) {
  const result = await pool.query(
    'SELECT id, full_name, username, email, role, created_at FROM users WHERE id = $1 AND role = $2',
    [id, 'KASIR']
  );
  return result.rows[0] || null;
}

/**
 * Buat akun kasir baru (hanya PEMILIK).
 */
async function createKasir({ full_name, username, email, password }, pemilikId) {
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
    'INSERT INTO users (full_name, username, email, password_hash, role) VALUES ($1, $2, $3, $4, $5) RETURNING id',
    [full_name, username, email, passwordHash, 'KASIR']
  );

  return {
    id: result.rows[0].id,
    full_name,
    username,
    email,
    role: 'KASIR'
  };
}

/**
 * Update data akun kasir (hanya PEMILIK). Tidak boleh mengubah username/email jika duplikat.
 */
async function updateKasir(id, { full_name, email, password }) {
  const kasir = await getKasirById(id);
  if (!kasir) {
    const err = new Error('Akun kasir tidak ditemukan');
    err.statusCode = 404;
    throw err;
  }

  const fields = [];
  const values = [];
  let paramIndex = 1;

  if (full_name !== undefined) { fields.push(`full_name = $${paramIndex++}`); values.push(full_name); }
  if (email !== undefined) {
    const dup = await pool.query('SELECT id FROM users WHERE email = $1 AND id != $2', [email, id]);
    if (dup.rows.length > 0) {
      const err = new Error('Email sudah digunakan akun lain');
      err.statusCode = 409;
      throw err;
    }
    fields.push(`email = $${paramIndex++}`); values.push(email);
  }
  if (password !== undefined) {
    fields.push(`password_hash = $${paramIndex++}`); values.push(bcrypt.hashSync(password, 10));
  }

  if (fields.length === 0) return kasir;

  values.push(id);
  await pool.query(`UPDATE users SET ${fields.join(', ')} WHERE id = $${paramIndex}`, values);
  return getKasirById(id);
}

/**
 * Hapus akun kasir (hanya PEMILIK). Tidak boleh menghapus diri sendiri, dan tidak boleh jika punya riwayat transaksi.
 */
async function deleteKasir(id, pemilikId) {
  if (parseInt(id) === parseInt(pemilikId)) {
    const err = new Error('Tidak boleh menghapus akun PEMILIK sendiri');
    err.statusCode = 400;
    throw err;
  }

  const kasir = await getKasirById(id);
  if (!kasir) {
    const err = new Error('Akun kasir tidak ditemukan');
    err.statusCode = 404;
    throw err;
  }

  const trans = await pool.query('SELECT id FROM stock_transactions WHERE user_id = $1 LIMIT 1', [id]);
  if (trans.rows.length > 0) {
    const err = new Error('Akun kasir memiliki riwayat transaksi dan tidak dapat dihapus');
    err.statusCode = 409;
    throw err;
  }

  await pool.query('DELETE FROM users WHERE id = $1', [id]);
  return { id, message: 'Akun kasir berhasil dihapus' };
}

module.exports = { listKasir, getKasirById, createKasir, updateKasir, deleteKasir };
