const pool = require('../config/db');

/**
 * Catat transaksi stok (IN / OUT) secara atomic dalam satu DB transaction PostgreSQL.
 * - IN (restock): menambah stock_qty produk, supplier_id wajib diisi
 * - OUT (penjualan): mengurangi stock_qty produk, validasi stok cukup, supplier_id kosong
 */
async function createTransaction({ product_id, quantity, transaction_type, supplier_id, unit_price, notes }, userId, userRole) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Ambil produk dengan lock untuk mencegah race condition
    const productResult = await client.query(
      'SELECT id, supplier_id, stock_qty, sell_price, buy_price FROM products WHERE id = $1 FOR UPDATE',
      [product_id]
    );
    const product = productResult.rows[0];
    if (!product) {
      const err = new Error('Barang tidak ditemukan');
      err.statusCode = 404;
      throw err;
    }

    const qty = parseInt(quantity, 10);
    let transactionType;
    let effectiveSupplierId = null;
    let unitPrice;
    let newStock;

    if (userRole === 'KASIR') {
      // Kasir hanya boleh transaksi OUT (penjualan). Jika menyertakan tipe IN atau supplier_id, tolak dengan 403.
      if (transaction_type === 'IN' || supplier_id) {
        const err = new Error('KASIR tidak boleh mencatat transaksi masuk (IN)');
        err.statusCode = 403;
        throw err;
      }
      transactionType = 'OUT';
      effectiveSupplierId = null;
      unitPrice = parseFloat(product.sell_price);
      if (product.stock_qty < qty) {
        const err = new Error(`Stok tidak mencukupi (tersisa ${product.stock_qty})`);
        err.statusCode = 400;
        throw err;
      }
      newStock = product.stock_qty - qty;
    } else {
      // PEMILIK bisa IN atau OUT; gunakan transaction_type jika dikirim, atau fallback IN bila supplier_id diisi
      transactionType = transaction_type || (supplier_id ? 'IN' : 'OUT');

      if (transactionType === 'IN') {
        effectiveSupplierId = supplier_id || product.supplier_id || null;
        unitPrice = (unit_price !== undefined && unit_price !== '')
          ? parseFloat(unit_price)
          : parseFloat(product.buy_price);
        newStock = product.stock_qty + qty;
      } else {
        effectiveSupplierId = null;
        unitPrice = parseFloat(product.sell_price);
        if (product.stock_qty < qty) {
          const err = new Error(`Stok tidak mencukupi (tersisa ${product.stock_qty})`);
          err.statusCode = 400;
          throw err;
        }
        newStock = product.stock_qty - qty;
      }
    }

    const totalPrice = qty * unitPrice;

    // Catat transaksi (RETURNING id untuk mendapatkan ID yang diinsert)
    const transResult = await client.query(
      `INSERT INTO stock_transactions
        (product_id, user_id, supplier_id, transaction_type, quantity, unit_price, total_price, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [product_id, userId, effectiveSupplierId, transactionType, qty, unitPrice, totalPrice, notes || null]
    );

    // Update stok produk secara atomic
    await client.query(
      'UPDATE products SET stock_qty = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
      [newStock, product_id]
    );

    await client.query('COMMIT');

    const rows = await pool.query(`
      SELECT st.*, p.name AS product_name, p.stock_qty AS new_stock, p.min_stock,
             (p.stock_qty <= p.min_stock) AS stok_menipis,
             u.full_name AS pencatat
      FROM stock_transactions st
      LEFT JOIN products p ON st.product_id = p.id
      LEFT JOIN users u ON st.user_id = u.id
      WHERE st.id = $1
    `, [transResult.rows[0].id]);

    return rows.rows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Daftar riwayat transaksi dengan filter dan pencarian.
 * PEMILIK lihat semua, KASIR hanya transaksi miliknya.
 */
async function listTransactions({ search = '', transaction_type = '', start_date = '', end_date = '', user_id = '', page = '', limit = '' } = {}, userId, userRole) {
  let sql = `
    SELECT st.*, p.name AS product_name, p.sku_code, u.full_name AS pencatat, u.role AS pencatat_role
    FROM stock_transactions st
    LEFT JOIN products p ON st.product_id = p.id
    LEFT JOIN users u ON st.user_id = u.id
    WHERE 1=1
  `;
  const params = [];
  let paramIndex = 1;

  if (userRole === 'KASIR') {
    sql += ` AND st.user_id = $${paramIndex++}`;
    params.push(userId);
  } else if (user_id) {
    sql += ` AND st.user_id = $${paramIndex++}`;
    params.push(user_id);
  }

  if (search) {
    sql += ` AND (p.name ILIKE $${paramIndex++} OR p.sku_code ILIKE $${paramIndex++})`;
    params.push(`%${search}%`, `%${search}%`);
  }
  if (transaction_type) {
    sql += ` AND st.transaction_type = $${paramIndex++}`;
    params.push(transaction_type);
  }
  if (start_date) {
    sql += ` AND DATE(st.transaction_date) >= $${paramIndex++}`;
    params.push(start_date);
  }
  if (end_date) {
    sql += ` AND DATE(st.transaction_date) <= $${paramIndex++}`;
    params.push(end_date);
  }

  sql += ' ORDER BY st.transaction_date DESC';
  if (limit) {
    const limitNum = Math.max(1, parseInt(limit, 10) || 50);
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const offset = (pageNum - 1) * limitNum;
    sql += ` LIMIT $${paramIndex++} OFFSET $${paramIndex++}`;
    params.push(limitNum, offset);
  }
  const result = await pool.query(sql, params);
  return result.rows;
}

async function getTransactionById(id, userId, userRole) {
  let sql = `
    SELECT st.*, p.name AS product_name, p.sku_code, u.full_name AS pencatat
    FROM stock_transactions st
    LEFT JOIN products p ON st.product_id = p.id
    LEFT JOIN users u ON st.user_id = u.id
    WHERE st.id = $1
  `;
  const params = [id];
  let paramIndex = 2;

  if (userRole === 'KASIR') {
    sql += ` AND st.user_id = $${paramIndex++}`;
    params.push(userId);
  }

  const result = await pool.query(sql, params);
  return result.rows[0] || null;
}

/**
 * Ubah catatan (notes) transaksi (hanya PEMILIK).
 */
async function updateTransactionNotes(id, notes, userId) {
  const trans = await getTransactionById(id, userId, 'PEMILIK');
  if (!trans) {
    const err = new Error('Transaksi tidak ditemukan atau tidak boleh diubah');
    err.statusCode = 404;
    throw err;
  }
  await pool.query('UPDATE stock_transactions SET notes = $1 WHERE id = $2', [notes, id]);
  return { id, notes, message: 'Catatan transaksi berhasil diubah' };
}

/**
 * Batalkan transaksi (hanya PEMILIK), kembalikan stok sesuai jenis.
 * Pembatalan IN mengurangi stok, ditolak jika membuat stok negatif.
 */
async function cancelTransaction(id, userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const result = await client.query(
      'SELECT id, transaction_type, quantity, product_id FROM stock_transactions WHERE id = $1 FOR UPDATE',
      [id]
    );
    const trans = result.rows[0];
    if (!trans) {
      const err = new Error('Transaksi tidak ditemukan');
      err.statusCode = 404;
      throw err;
    }

    const prodResult = await client.query(
      'SELECT id, stock_qty FROM products WHERE id = $1 FOR UPDATE',
      [trans.product_id]
    );
    const product = prodResult.rows[0];
    if (!product) {
      const err = new Error('Barang terkait transaksi tidak ditemukan');
      err.statusCode = 404;
      throw err;
    }

    let newStock;
    if (trans.transaction_type === 'OUT') {
      newStock = product.stock_qty + trans.quantity;
    } else {
      newStock = product.stock_qty - trans.quantity;
      if (newStock < 0) {
        const err = new Error('Pembatalan ditolak: akan membuat stok menjadi negatif');
        err.statusCode = 400;
        throw err;
      }
    }

    await client.query('DELETE FROM stock_transactions WHERE id = $1', [id]);
    await client.query(
      'UPDATE products SET stock_qty = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
      [newStock, trans.product_id]
    );

    await client.query('COMMIT');
    return { id, message: 'Transaksi berhasil dibatalkan dan stok dikembalikan' };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  createTransaction, listTransactions, getTransactionById,
  updateTransactionNotes, cancelTransaction
};
