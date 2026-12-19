const pool = require('../config/db');

async function listProducts({ search = '', category_id = '', supplier_id = '', page = '', limit = '' } = {}) {
  let sql = `
    SELECT p.*, c.name AS category_name, s.name AS supplier_name
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    LEFT JOIN suppliers s ON p.supplier_id = s.id
    WHERE 1=1
  `;
  const params = [];
  let paramIndex = 1;

  if (search) {
    sql += ` AND (p.name ILIKE $${paramIndex++} OR p.sku_code ILIKE $${paramIndex++})`;
    params.push(`%${search}%`, `%${search}%`);
  }
  if (category_id) {
    sql += ` AND p.category_id = $${paramIndex++}`;
    params.push(category_id);
  }
  if (supplier_id) {
    sql += ` AND p.supplier_id = $${paramIndex++}`;
    params.push(supplier_id);
  }

  sql += ' ORDER BY p.name ASC';
  if (limit) {
    const limitNum = Math.max(1, parseInt(limit, 10) || 50);
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const offset = (pageNum - 1) * limitNum;
    sql += ` LIMIT $${paramIndex++} OFFSET $${paramIndex++}`;
    params.push(limitNum, offset);
  }
  const result = await pool.query(sql, params);

  return result.rows.map((p) => ({
    ...p,
    stok_menipis: p.stock_qty <= p.min_stock
  }));
}

async function getProductById(id) {
  const result = await pool.query(`
    SELECT p.*, c.name AS category_name, s.name AS supplier_name
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    LEFT JOIN suppliers s ON p.supplier_id = s.id
    WHERE p.id = $1
  `, [id]);
  if (result.rows[0]) {
    result.rows[0].stok_menipis = result.rows[0].stock_qty <= result.rows[0].min_stock;
  }
  return result.rows[0] || null;
}

async function createProduct({
  category_id, supplier_id, sku_code, name, unit,
  buy_price, sell_price, stock_qty, min_stock
}) {
  const existing = await pool.query('SELECT id FROM products WHERE sku_code = $1', [sku_code]);
  if (existing.rows.length > 0) {
    const err = new Error('Kode SKU sudah terdaftar');
    err.statusCode = 409;
    throw err;
  }

  const result = await pool.query(
    `INSERT INTO products
      (category_id, supplier_id, sku_code, name, unit, buy_price, sell_price, stock_qty, min_stock)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [category_id, supplier_id || null, sku_code, name, unit,
     parseFloat(buy_price), parseFloat(sell_price),
     parseInt(stock_qty), parseInt(min_stock)]
  );
  const created = await getProductById(result.rows[0].id);
  if (parseFloat(sell_price) < parseFloat(buy_price)) {
    created.warning = 'Harga jual lebih rendah daripada harga beli';
  }
  return created;
}

async function updateProduct(id, data) {
  const prod = await getProductById(id);
  if (!prod) {
    const err = new Error('Barang tidak ditemukan');
    err.statusCode = 404;
    throw err;
  }

  if (data.sku_code && data.sku_code !== prod.sku_code) {
    const dup = await pool.query('SELECT id FROM products WHERE sku_code = $1 AND id != $2', [data.sku_code, id]);
    if (dup.rows.length > 0) {
      const err = new Error('Kode SKU sudah digunakan barang lain');
      err.statusCode = 409;
      throw err;
    }
  }

  const fields = [];
  const values = [];
  let paramIndex = 1;

  const updatable = ['category_id', 'supplier_id', 'sku_code', 'name', 'unit', 'buy_price', 'sell_price', 'stock_qty', 'min_stock'];
  updatable.forEach((key) => {
    if (data[key] !== undefined) {
      fields.push(`${key} = $${paramIndex++}`);
      values.push(key === 'supplier_id' && data[key] === '' ? null : data[key]);
    }
  });

  if (fields.length === 0) return prod;

  values.push(id);
  await pool.query(`UPDATE products SET ${fields.join(', ')} WHERE id = $${paramIndex}`, values);
  const updated = await getProductById(id);
  if (parseFloat(updated.sell_price) < parseFloat(updated.buy_price)) {
    updated.warning = 'Harga jual lebih rendah daripada harga beli';
  }
  return updated;
}

async function deleteProduct(id) {
  const prod = await getProductById(id);
  if (!prod) {
    const err = new Error('Barang tidak ditemukan');
    err.statusCode = 404;
    throw err;
  }

  const trans = await pool.query('SELECT id FROM stock_transactions WHERE product_id = $1 LIMIT 1', [id]);
  if (trans.rows.length > 0) {
    const err = new Error('Barang memiliki riwayat transaksi dan tidak dapat dihapus');
    err.statusCode = 409;
    throw err;
  }

  await pool.query('DELETE FROM products WHERE id = $1', [id]);
  return { id, message: 'Barang berhasil dihapus' };
}

async function getLowStockProducts() {
  const result = await pool.query(`
    SELECT p.*, c.name AS category_name
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    WHERE p.stock_qty <= p.min_stock
    ORDER BY p.name ASC
  `);
  return result.rows.map((p) => ({ ...p, stok_menipis: true }));
}

module.exports = {
  listProducts, getProductById, createProduct, updateProduct, deleteProduct, getLowStockProducts
};
