require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const errorHandler = require('./src/middleware/errorHandler');

const authRoutes = require('./src/routes/auth');
const userRoutes = require('./src/routes/users');
const categoryRoutes = require('./src/routes/categories');
const supplierRoutes = require('./src/routes/suppliers');
const productRoutes = require('./src/routes/products');
const transactionRoutes = require('./src/routes/transactions');
const reportRoutes = require('./src/routes/reports');

const app = express();
const PORT = process.env.PORT || 3000;

// Security headers (Helmet)
app.use(helmet());

// CORS terbatas (hanya origin yang diizinkan)
// Untuk development Android emulator, izinkan localhost. Ganti dengan origin produksi nyata.
const allowedOrigins = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(',').map((o) => o.trim())
  : ['http://localhost:3000', 'http://10.0.2.2:3000', 'http://127.0.0.1:3000'];

app.use(cors({
  origin: (origin, callback) => {
    // Izinkan request tanpa origin (mobile apps, Postman, dll.)
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error('Dilarang oleh kebijakan CORS'), false);
  },
  credentials: true
}));

// Rate limiting untuk endpoint auth (login/register) — mencegah brute force
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 menit
  max: 20,                  // maksimal 20 request per window per IP
  message: {
    success: false,
    message: 'Terlalu banyak percobaan login/register, coba lagi dalam 15 menit',
    data: null
  },
  standardHeaders: true,
  legacyHeaders: false
});

app.use(express.json());

// Health check
app.get('/api/health', async (req, res) => {
  try {
    const pool = require('./src/config/db');
    const result = await pool.query('SELECT 1 AS connected');
    res.json({
      success: true,
      message: 'Server berjalan dan database terhubung',
      data: { status: 'ok', database: 'connected', port: PORT }
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Server berjalan tetapi database terputus',
      data: { status: 'error', database: 'disconnected', error: err.message }
    });
  }
});

// Route API (rate limit hanya pada auth)
app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/suppliers', supplierRoutes);
app.use('/api/products', productRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/reports', reportRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ success: false, message: 'Endpoint tidak ditemukan', data: null });
});

// Global error handler
app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`[SERVER] Berjalan di http://localhost:${PORT}`);
});

module.exports = app;
