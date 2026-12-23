const pool = require('../config/db');
const { toCsv, toPdfBuffer, generateFileName } = require('../utils/export');

/**
 * Rekap laporan stok barang saat ini.
 */
async function getStockReport() {
  const result = await pool.query(`
    SELECT p.sku_code, p.name AS produk, c.name AS kategori,
           s.name AS supplier, p.unit, p.stock_qty AS stok,
           p.min_stock AS stok_minimum,
           p.buy_price AS harga_beli, p.sell_price AS harga_jual,
           CASE WHEN p.stock_qty <= p.min_stock THEN 1 ELSE 0 END AS stok_menipis
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    LEFT JOIN suppliers s ON p.supplier_id = s.id
    ORDER BY p.name ASC
  `);
  return result.rows;
}

/**
 * Rekap laporan transaksi dengan filter tanggal dan tipe.
 */
async function getTransactionReport({ start_date = '', end_date = '', transaction_type = '' } = {}) {
  let sql = `
    SELECT st.transaction_date, st.transaction_type, p.name AS produk,
           p.sku_code, st.quantity, st.unit_price AS harga_satuan,
           st.total_price AS total, u.full_name AS pencatat,
           st.notes
    FROM stock_transactions st
    LEFT JOIN products p ON st.product_id = p.id
    LEFT JOIN users u ON st.user_id = u.id
    WHERE 1=1
  `;
  const params = [];
  let paramIndex = 1;

  if (start_date) {
    sql += ` AND DATE(st.transaction_date) >= $${paramIndex++}`;
    params.push(start_date);
  }
  if (end_date) {
    sql += ` AND DATE(st.transaction_date) <= $${paramIndex++}`;
    params.push(end_date);
  }
  if (transaction_type) {
    sql += ` AND st.transaction_type = $${paramIndex++}`;
    params.push(transaction_type);
  }

  sql += ' ORDER BY st.transaction_date DESC';
  const result = await pool.query(sql, params);
  return result.rows;
}

/**
 * Export laporan stok ke CSV.
 */
async function exportStockCsv() {
  const data = await getStockReport();
  if (!data || data.length === 0) {
    const err = new Error('Tidak ada data untuk diekspor');
    err.statusCode = 400;
    throw err;
  }
  const columns = ['sku_code', 'produk', 'kategori', 'supplier', 'unit', 'stok', 'stok_minimum', 'harga_beli', 'harga_jual', 'stok_menipis'];
  const csv = toCsv(data, columns);
  return { fileName: generateFileName('stok', 'csv'), content: csv, mimeType: 'text/csv' };
}

/**
 * Export laporan transaksi ke CSV.
 */
async function exportTransactionCsv({ start_date = '', end_date = '', transaction_type = '' } = {}) {
  const data = await getTransactionReport({ start_date, end_date, transaction_type });
  if (!data || data.length === 0) {
    const err = new Error('Tidak ada data untuk diekspor');
    err.statusCode = 400;
    throw err;
  }
  const columns = ['transaction_date', 'transaction_type', 'produk', 'sku_code', 'quantity', 'harga_satuan', 'total', 'pencatat', 'notes'];
  const csv = toCsv(data, columns);
  return { fileName: generateFileName('transaksi', 'csv'), content: csv, mimeType: 'text/csv' };
}

/**
 * Export laporan stok ke PDF.
 */
async function exportStockPdf() {
  const data = await getStockReport();
  if (!data || data.length === 0) {
    const err = new Error('Tidak ada data untuk diekspor');
    err.statusCode = 400;
    throw err;
  }
  const columns = ['sku_code', 'produk', 'kategori', 'supplier', 'unit', 'stok', 'stok_minimum', 'harga_beli', 'harga_jual'];
  const pdfBuffer = await toPdfBuffer('Laporan Stok Barang', columns, data);
  return { fileName: generateFileName('stok', 'pdf'), content: pdfBuffer, mimeType: 'application/pdf', isBuffer: true };
}

/**
 * Export laporan transaksi ke PDF.
 */
async function exportTransactionPdf({ start_date = '', end_date = '', transaction_type = '' } = {}) {
  const data = await getTransactionReport({ start_date, end_date, transaction_type });
  if (!data || data.length === 0) {
    const err = new Error('Tidak ada data untuk diekspor');
    err.statusCode = 400;
    throw err;
  }
  const columns = ['transaction_date', 'transaction_type', 'produk', 'sku_code', 'quantity', 'harga_satuan', 'total', 'pencatat'];
  const pdfBuffer = await toPdfBuffer('Laporan Transaksi', columns, data);
  return { fileName: generateFileName('transaksi', 'pdf'), content: pdfBuffer, mimeType: 'application/pdf', isBuffer: true };
}

module.exports = {
  getStockReport, getTransactionReport,
  exportStockCsv, exportTransactionCsv, exportStockPdf, exportTransactionPdf
};
