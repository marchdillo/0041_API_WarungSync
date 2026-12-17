const pool = require('../config/db');

async function listSuppliers(search = '') {
  let sql = 'SELECT * FROM suppliers WHERE 1=1';
  const params = [];
  let paramIndex = 1;
  if (search) {
    sql += ` AND (name ILIKE $${paramIndex++} OR phone_number ILIKE $${paramIndex++})`;
    params.push(`%${search}%`, `%${search}%`);
  }
  sql += ' ORDER BY name ASC';
  const result = await pool.query(sql, params);
  return result.rows;
}

async function getSupplierById(id) {
  const result = await pool.query('SELECT * FROM suppliers WHERE id = $1', [id]);
  return result.rows[0] || null;
}

async function createSupplier({ name, phone_number, address, notes }) {
  const result = await pool.query(
    'INSERT INTO suppliers (name, phone_number, address, notes) VALUES ($1, $2, $3, $4) RETURNING id',
    [name, phone_number, address || null, notes || null]
  );
  return { id: result.rows[0].id, name, phone_number, address, notes };
}

async function updateSupplier(id, { name, phone_number, address, notes }) {
  const sup = await getSupplierById(id);
  if (!sup) {
    const err = new Error('Supplier tidak ditemukan');
    err.statusCode = 404;
    throw err;
  }
  await pool.query(
    'UPDATE suppliers SET name = $1, phone_number = $2, address = $3, notes = $4 WHERE id = $5',
    [name !== undefined ? name : sup.name,
     phone_number !== undefined ? phone_number : sup.phone_number,
     address !== undefined ? address : sup.address,
     notes !== undefined ? notes : sup.notes,
     id]
  );
  return getSupplierById(id);
}

async function deleteSupplier(id) {
  const sup = await getSupplierById(id);
  if (!sup) {
    const err = new Error('Supplier tidak ditemukan');
    err.statusCode = 404;
    throw err;
  }

  const prod = await pool.query('SELECT id FROM products WHERE supplier_id = $1 LIMIT 1', [id]);
  if (prod.rows.length > 0) {
    const err = new Error('Supplier masih terkait dengan barang');
    err.statusCode = 409;
    throw err;
  }

  const trans = await pool.query('SELECT id FROM stock_transactions WHERE supplier_id = $1 LIMIT 1', [id]);
  if (trans.rows.length > 0) {
    const err = new Error('Supplier masih terkait dengan transaksi');
    err.statusCode = 409;
    throw err;
  }

  await pool.query('DELETE FROM suppliers WHERE id = $1', [id]);
  return { id, message: 'Supplier berhasil dihapus' };
}

module.exports = { listSuppliers, getSupplierById, createSupplier, updateSupplier, deleteSupplier };
