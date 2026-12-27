# WarungSync Backend REST API

Backend untuk aplikasi **WarungSync: Aplikasi Manajemen Stok & Supplier** (Project Akhir PAM 2026).
Dibangun dengan **Node.js + Express.js + PostgreSQL** sesuai SRS dan dokumentasi pedoman project.

## Struktur Project

```
WarungSyncBackend/
├── package.json
├── .env
├── .env.example
├── server.js
├── README.md
├── database/
│   ├── schema.sql      (CREATE TABLE lengkap dengan PK, FK, constraint, index)
│   └── seed.sql        (data dummy + akun default PEMILIK & KASIR)
└── src/
    ├── config/db.js           (koneksi pool PostgreSQL)
    ├── middleware/
    │   ├── authMiddleware.js  (verifikasi JWT & RBAC PEMILIK/KASIR)
    │   └── errorHandler.js    (global error handler JSON seragam)
    ├── routes/
    │   ├── auth.js
    │   ├── users.js
    │   ├── categories.js
    │   ├── suppliers.js
    │   ├── products.js
    │   ├── transactions.js
    │   └── reports.js
    ├── controllers/
    │   ├── authController.js
    │   ├── userController.js
    │   ├── categoryController.js
    │   ├── supplierController.js
    │   ├── productController.js
    │   ├── transactionController.js
    │   └── reportController.js
    ├── services/
    │   ├── authService.js
    │   ├── userService.js
    │   ├── categoryService.js
    │   ├── supplierService.js
    │   ├── productService.js
    │   ├── transactionService.js
    │   └── reportService.js
    └── utils/
        ├── response.js
        ├── validation.js      (Zod skema validasi)
        └── export.js          (CSV & PDF export)
```

## Teknologi

- Node.js + Express.js
- PostgreSQL (`pg` / node-postgres dengan connection pool)
- dotenv, cors, bcryptjs, jsonwebtoken, zod, pdfkit, helmet, express-rate-limit
- Arsitektur berlapis: Route → Controller → Service → DB (pool)
- Semua response JSON: `{ success, message, data }`
- Parameterized query (anti SQL Injection)
- Password tidak pernah dikembalikan dalam response

## Setup di PostgreSQL

1. Pastikan PostgreSQL sudah terpasang dan service berjalan.
2. Buka terminal di folder `WarungSyncBackend`.
3. Buat database:
   ```bash
   createdb -U postgres warungsync
   ```
   Atau lewat psql:
   ```sql
   CREATE DATABASE warungsync;
   ```
4. Jalankan skema:
   ```bash
   psql -U postgres -d warungsync -f database/schema.sql
   ```
5. Masukkan data dummy:
   ```bash
   psql -U postgres -d warungsync -f database/seed.sql
   ```

> Jika `psql` meminta password, masukkan password user `postgres` kamu.

## Setup `.env`

Salin `.env.example` ke `.env` (sudah disediakan di folder). Isikan:

| Variabel | Contoh | Keterangan |
|----------|--------|------------|
| PORT | 3000 | Port server |
| DB_HOST | localhost | Host PostgreSQL |
| DB_PORT | 5432 | Port PostgreSQL |
| DB_USER | postgres | User PostgreSQL |
| DB_PASSWORD | (isi password kamu) | Password PostgreSQL |
| DB_NAME | warungsync | Nama database |
| JWT_SECRET | (string acak panjang) | Kunci rahasia JWT (wajib ganti) |
| JWT_ACCESS_EXPIRES_IN | 15m | Masa berlaku Access Token |
| JWT_REFRESH_EXPIRES_IN | 7d | Masa berlaku Refresh Token |
| CORS_ORIGINS | http://localhost:3000,... | Origin yang diizinkan (pisahkan koma) |

## Menjalankan Server

```bash
# Install dependencies
npm install

# Jalankan produksi
npm start

# Jalankan development (auto restart dengan nodemon)
npm run dev
```

Server akan berjalan di: `http://localhost:3000`

## Verifikasi

Buka di browser atau Postman:
```
GET http://localhost:3000/api/health
```
Respons sukses:
```json
{
  "success": true,
  "message": "Server berjalan dan database terhubung",
  "data": { "status": "ok", "database": "connected", "port": 3000 }
}
```

## Akun Default (Seed)

| Role | Username | Email | Password |
|------|----------|-------|----------|
| PEMILIK | pemilik | pemilik@warungsync.id | admin123 |
| KASIR | kasir | kasir@warungsync.id | kasir123 |

Password sudah di-hash bcrypt di `database/seed.sql`.

## Daftar Endpoint Lengkap

Semua response menggunakan format `{ success: boolean, message: string, data: any }`.

### Auth (`/api/auth`)

| Metode | Endpoint | Role | Deskripsi | Body Contoh |
|--------|----------|------|-----------|-------------|
| POST | `/api/auth/register` | Publik | Registrasi akun PEMILIK | `{ "full_name": "...", "username": "...", "email": "...", "password": "...", "confirm_password": "..." }` |
| POST | `/api/auth/login` | Publik | Login, dapatkan Access Token + Refresh Token | `{ "username": "pemilik", "password": "admin123" }` |
| POST | `/api/auth/refresh` | Publik | Refresh Access Token | `{ "refreshToken": "..." }` |
| POST | `/api/auth/logout` | Semua | Logout (cabut refresh token) | `{ "refreshToken": "..." }` (Header: `Authorization: Bearer <accessToken>`) |
| GET | `/api/auth/me` | Semua | Profil pengguna yang login | Header: `Authorization: Bearer <token>` |

Contoh response login:
```json
{
  "success": true,
  "message": "Login berhasil",
  "data": {
    "user": { "id": 1, "full_name": "Pemilik Utama", "username": "pemilik", "email": "pemilik@warungsync.id", "role": "PEMILIK" },
    "accessToken": "eyJhbGciOiJIUzI1NiIs...",
    "refreshToken": "eyJhbGciOiJIUzI1NiIs..."
  }
}
```

### Users / Akun Kasir (`/api/users`) — Hanya PEMILIK

| Metode | Endpoint | Deskripsi |
|--------|----------|-----------|
| GET | `/api/users` | Daftar akun kasir (+ query `?search=`) |
| GET | `/api/users/:id` | Detail akun kasir |
| POST | `/api/users` | Buat akun kasir baru |
| PUT | `/api/users/:id` | Ubah akun kasir |
| DELETE | `/api/users/:id` | Hapus akun kasir |

Contoh body create kasir:
```json
{ "full_name": "Budi", "username": "kasir2", "email": "kasir2@warungsync.id", "password": "kasir123" }
```

### Categories (`/api/categories`)

| Metode | Endpoint | Role | Deskripsi |
|--------|----------|------|-----------|
| GET | `/api/categories` | Semua | Daftar kategori (+ `?search=`) |
| GET | `/api/categories/:id` | Semua | Detail kategori |
| POST | `/api/categories` | PEMILIK | Buat kategori |
| PUT | `/api/categories/:id` | PEMILIK | Ubah kategori |
| DELETE | `/api/categories/:id` | PEMILIK | Hapus kategori |

Contoh body: `{ "name": "Sembako", "description": "Bahan pokok" }`

### Suppliers (`/api/suppliers`)

| Metode | Endpoint | Role | Deskripsi |
|--------|----------|------|-----------|
| GET | `/api/suppliers` | Semua | Daftar supplier (+ `?search=`) |
| GET | `/api/suppliers/:id` | Semua | Detail supplier |
| POST | `/api/suppliers` | PEMILIK | Buat supplier |
| PUT | `/api/suppliers/:id` | PEMILIK | Ubah supplier |
| DELETE | `/api/suppliers/:id` | PEMILIK | Hapus supplier |

Contoh body: `{ "name": "CV. Sembako Makmur", "phone_number": "081234567890", "address": "...", "notes": "..." }`

### Products (`/api/products`)

| Metode | Endpoint | Role | Deskripsi |
|--------|----------|------|-----------|
| GET | `/api/products` | Semua | Daftar barang (+ `?search=`, `?category_id=`, `?supplier_id=`, `?page=`, `?limit=`) |
| GET | `/api/products/low-stock` | Semua | Barang stok menipis |
| GET | `/api/products/:id` | Semua | Detail barang |
| POST | `/api/products` | PEMILIK | Buat barang |
| PUT | `/api/products/:id` | PEMILIK | Ubah barang |
| DELETE | `/api/products/:id` | PEMILIK | Hapus barang |

Contoh body create produk:
```json
{
  "category_id": "1",
  "supplier_id": "1",
  "sku_code": "SKU-010",
  "name": "Mie Instan",
  "unit": "pcs",
  "buy_price": "3000",
  "sell_price": "3500",
  "stock_qty": "100",
  "min_stock": "20"
}
```

### Transactions (`/api/transactions`)

| Metode | Endpoint | Role | Deskripsi |
|--------|----------|------|-----------|
| POST | `/api/transactions` | PEMILIK & KASIR | Catat transaksi stok (IN/OUT) |
| GET | `/api/transactions` | Semua | Riwayat transaksi (+ filter `?search=`, `?transaction_type=`, `?start_date=`, `?end_date=`, `?user_id=`, `?page=`, `?limit=`) |
| GET | `/api/transactions/:id` | Semua | Detail transaksi |
| PUT | `/api/transactions/:id` | PEMILIK | Ubah catatan transaksi (alias: `/api/transactions/:id/notes`) |
| DELETE | `/api/transactions/:id` | PEMILIK | Batalkan transaksi (kembalikan stok) |

Contoh body transaksi OUT (Kasir penjualan):
```json
{ "product_id": "1", "quantity": "2" }
```
Contoh body transaksi IN (Pemilik restock):
```json
{ "product_id": "1", "quantity": "10", "transaction_type": "IN", "supplier_id": "1", "unit_price": "74000", "notes": "Restock bulan ini" }
```

Query filter riwayat: `?start_date=2026-12-01&end_date=2026-12-27&transaction_type=OUT&user_id=2`

### Reports (`/api/reports`) — Hanya PEMILIK

| Metode | Endpoint | Deskripsi |
|--------|----------|-----------|
| GET | `/api/reports/stock` | Rekap stok barang saat ini |
| GET | `/api/reports/transactions` | Rekap transaksi (+ filter tanggal/tipe) |
| GET | `/api/reports/export/stock/csv` | Export laporan stok ke CSV |
| GET | `/api/reports/export/transactions/csv` | Export laporan transaksi ke CSV |
| GET | `/api/reports/export/stock/pdf` | Export laporan stok ke PDF |
| GET | `/api/reports/export/transactions/pdf` | Export laporan transaksi ke PDF |

## Kode Status HTTP

- 200: Berhasil
- 201: Data berhasil dibuat
- 400: Input tidak valid
- 401: Token tidak ada / tidak valid / kedaluwarsa
- 403: Role tidak berhak
- 404: Data tidak ditemukan
- 409: Konflik data (duplikat / masih digunakan)
- 500: Kesalahan server

## Catatan Implementasi

- Transaksi stok (IN/OUT) menggunakan **PostgreSQL DB Transaction** (`BEGIN`/`COMMIT`/`ROLLBACK`) dengan `SELECT ... FOR UPDATE` agar update stok atomic dan konsisten.
- Stok produk tidak boleh negatif (validasi di aplikasi + constraint database).
- Password disimpan sebagai hash bcrypt, tidak pernah dikembalikan dalam response JSON.
- Semua query menggunakan parameterized query (anti SQL Injection).
- RBAC diterapkan di sisi server (tidak hanya di UI), sesuai SRS.
- Refresh Token disimpan di database (`refresh_tokens`) sehingga dapat dicabut saat logout.
- Endpoint login/register dibatasi rate limit (20 request/15 menit per IP).
- Account lockout: 5x gagal login mengunci akun selama 30 menit.
- Helmet dan CORS terbatas untuk keamanan header dan origin.

## Testing di Postman

1. Login via `POST /api/auth/login` (contoh: `pemilik` / `admin123`).
2. Salin `accessToken` dari response.
3. Gunakan token di header: `Authorization: Bearer <accessToken>`.
4. Coba endpoint sesuai role (PEMILIK bisa akses semua; KASIR dibatasi).

## Status Fitur (Sesuai SRS v1.0 & Pedoman PAM 2026)

| No | Fitur (SRS) | Backend REST API | Aplikasi Android (Compose) | Keterangan |
|----|-------------|------------------|----------------------------|------------|
| 3.1 | Autentikasi & Otorisasi Berbasis Peran (JWT + Refresh Token + RBAC) | Selesai | Belum di repo ini | `register`, `login`, `refresh`, `logout`, `me`, lockout 5x gagal |
| 3.2 | Manajemen Akun Kasir (CRUDS) | Selesai | Belum di repo ini | Khusus `PEMILIK` (`ILIKE` search) |
| 3.3 | Manajemen Kategori Barang (CRUDS) | Selesai | Belum di repo ini | `PEMILIK` CRUDS, `KASIR` Read/Filter |
| 3.4 | Manajemen Supplier (CRUDS) | Selesai | Belum di repo ini | `PEMILIK` CRUDS, `KASIR` Read/Filter |
| 3.5 | Manajemen Barang / Produk (CRUDS + Stok Menipis) | Selesai | Belum di repo ini | `PEMILIK` CRUDS, `KASIR` Read/Search |
| 3.6 | Manajemen Transaksi Barang Masuk & Keluar (CRUDS) | Selesai | Belum di repo ini | Atomic DB transaction, filter pencatat, ubah catatan, batal |
| 3.7 | Ekspor & Pembacaan Laporan Lokal (.csv / .pdf) | Selesai | Belum di repo ini | Endpoint JSON & Export CSV/PDF tersedia |

## Log Progres Mingguan

| Minggu | Tanggal | Progres yang Dikerjakan | Status |
|--------|---------|-------------------------|--------|
| 1 | 2026-12-28 | Inisialisasi backend Express + PostgreSQL, schema & seed, auth JWT + RBAC, 5 fitur CRUDS, ekspor CSV/PDF, dan penyelarasan endpoint dengan SRS v1.0 | Selesai (Backend) |

> Lihat juga [Panduan Penggunaan Singkat](PANDUAN_PENGGUNA.md) untuk alur Pemilik Toko dan Kasir.
