const pool = require('../config/db');

async function listCategories(search = '') {
  let sql = 'SELECT * FROM categories WHERE 1=1';
  const params = [];
  let paramIndex = 1;
  if (search) {
    sql += ` AND name ILIKE $${paramIndex++}`;
    params.push(`%${search}%`);
  }
  sql += ' ORDER BY name ASC';
  const result = await pool.query(sql, params);
  return result.rows;
}

async function getCategoryById(id) {
  const result = await pool.query('SELECT * FROM categories WHERE id = $1', [id]);
  return result.rows[0] || null;
}

async function createCategory({ name, description }) {
  const existing = await pool.query('SELECT id FROM categories WHERE name = $1', [name]);
  if (existing.rows.length > 0) {
    const err = new Error('Nama kategori sudah terdaftar');
    err.statusCode = 409;
    throw err;
  }
  const result = await pool.query(
    'INSERT INTO categories (name, description) VALUES ($1, $2) RETURNING id',
    [name, description || null]
  );
  return { id: result.rows[0].id, name, description };
}

async function updateCategory(id, { name, description }) {
  const cat = await getCategoryById(id);
  if (!cat) {
    const err = new Error('Kategori tidak ditemukan');
    err.statusCode = 404;
    throw err;
  }

  if (name !== undefined && name !== cat.name) {
    const dup = await pool.query('SELECT id FROM categories WHERE name = $1 AND id != $2', [name, id]);
    if (dup.rows.length > 0) {
      const err = new Error('Nama kategori sudah digunakan');
      err.statusCode = 409;
      throw err;
    }
  }

  await pool.query('UPDATE categories SET name = $1, description = $2 WHERE id = $3', [
    name !== undefined ? name : cat.name,
    description !== undefined ? description : cat.description,
    id
  ]);
  return getCategoryById(id);
}

async function deleteCategory(id) {
  const cat = await getCategoryById(id);
  if (!cat) {
    const err = new Error('Kategori tidak ditemukan');
    err.statusCode = 404;
    throw err;
  }

  const prod = await pool.query('SELECT id FROM products WHERE category_id = $1 LIMIT 1', [id]);
  if (prod.rows.length > 0) {
    const err = new Error('Kategori masih digunakan oleh barang');
    err.statusCode = 409;
    throw err;
  }

  await pool.query('DELETE FROM categories WHERE id = $1', [id]);
  return { id, message: 'Kategori berhasil dihapus' };
}

module.exports = { listCategories, getCategoryById, createCategory, updateCategory, deleteCategory };
