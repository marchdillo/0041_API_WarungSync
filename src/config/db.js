const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT) || 5432,
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'postgres',
  database: process.env.DB_NAME || 'warungsync',
  max: 10,
  idleTimeoutMillis: 30000,
});

pool.connect()
  .then((client) => {
    console.log('[DB] Terhubung ke PostgreSQL database:', process.env.DB_NAME);
    client.release();
  })
  .catch((err) => {
    console.error('[DB] Gagal terhubung ke database:', err.message);
  });

module.exports = pool;
