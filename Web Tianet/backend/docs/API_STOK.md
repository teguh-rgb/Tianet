# Dokumentasi API Stok dan Supplier (Minggu 7)

Base URL: `http://localhost:3000/api` (sesuai `PORT` di `.env`).

## Autentikasi, CORS, dan Format Error

- **Sesi**: cookie `httpOnly` bernama `sesi` (masa berlaku 8 jam). Frontend wajib mengirim `credentials: "include"`.
- **CORS**: `credentials: true`; origin pengembangan bawaan yang diizinkan adalah `http://localhost:5173` dan `http://127.0.0.1:5173` (atau daftar di env `CORS_ORIGIN`).
- **Format error**: JSON dengan field `pesan`:
  ```json
  { "pesan": "Penjelasan error dalam bahasa Indonesia." }
  ```
- **Harga modal**: untuk pengguna yang memiliki peran `TEKNISI`, field `hargaModal` otomatis dihapus dari seluruh response JSON (middleware `hideCostPriceForTechnician`).
- **Status umum**:
  - `400`: input/filter/paginasi tidak valid (validasi Zod) atau tanggal barang masuk melebihi hari ini (WIB).
  - `401`: belum login / sesi tidak valid / akun nonaktif.
  - `403`: peran pengguna tidak berhak mengakses endpoint.
  - `404`: data tidak ditemukan.
  - `409`: konflik state/data (barang nonaktif, barang memiliki pengajuan hapus `MENUNGGU`, nomor faktur supplier duplikat per supplier, stok tidak cukup, konflik transaksi bersamaan, atau nama supplier duplikat).
  - `500`: kesalahan server.

---

## Ringkasan Endpoint

| Method | Endpoint | Peran Diizinkan | Keterangan |
|---|---|---|---|
| `POST` | `/api/stok/barang-masuk` | `ADMIN` | Catat barang masuk (FR-STK-04) |
| `POST` | `/api/stok/barang-keluar` | `ADMIN` | Catat barang keluar (FR-STK-05) |
| `GET` | `/api/stok/pergerakan` | `ADMIN`, `APPROVER`* | Riwayat pergerakan stok (FR-STK-11) |
| `GET` | `/api/supplier` | `ADMIN`, `APPROVER`* | Daftar supplier |
| `GET` | `/api/supplier/:id` | `ADMIN`, `APPROVER`* | Detail supplier |
| `POST` | `/api/supplier` | `ADMIN` | Tambah supplier baru |
| `PATCH` | `/api/supplier/:id` | `ADMIN` | Ubah data supplier |

> \* **Asumsi sementara**: akses baca `GET /api/stok/pergerakan`, `GET /api/supplier`, dan `GET /api/supplier/:id` diberikan kepada `ADMIN` dan `APPROVER`. Perlu konfirmasi tim/pemilik toko.

---

## 1. Barang Masuk

`POST /api/stok/barang-masuk`

**Peran**: `ADMIN`

### Request Body

Semua field wajib diisi dan tidak boleh ada field tambahan (`.strict()`).

| Field | Tipe | Aturan Validasi |
|---|---|---|
| `supplierId` | `string` | Non-kosong (ID supplier/cuid) |
| `barangId` | `string` | Non-kosong (ID barang/cuid), barang harus `aktif: true` dan tidak memiliki pengajuan hapus berstatus `MENUNGGU` |
| `tanggal` | `string` | Format `YYYY-MM-DD` atau string tanggal ISO valid; tidak boleh melebihi akhir hari ini zona waktu `Asia/Jakarta` (WIB) |
| `noFakturSupplier` | `string` | 1–128 karakter setelah `trim`; unik per `supplierId` (`@@unique([supplierId, noFakturSupplier])`) |
| `jumlah` | `number` | `> 0`, maksimal 3 angka desimal, muat di `Decimal(12,3)` |
| `hargaModal` | `number` | `>= 0`, maksimal 2 angka desimal, muat di `Decimal(14,2)` |

Contoh:
```json
{
  "supplierId": "clxsup001...",
  "barangId": "clxbrg001...",
  "tanggal": "2026-12-21",
  "noFakturSupplier": "F-2026-001",
  "jumlah": 3.5,
  "hargaModal": 125000
}
```

### Response `201 Created`

```json
{
  "barangMasuk": {
    "id": "clxmsk001...",
    "supplierId": "clxsup001...",
    "barangId": "clxbrg001...",
    "hutangId": null,
    "dicatatOlehId": "clxusr001...",
    "tanggal": "2026-12-21T00:00:00.000Z",
    "noFakturSupplier": "F-2026-001",
    "jumlah": "3.5",
    "hargaModal": "125000",
    "dibuatPada": "2026-12-21T08:00:00.000Z",
    "diubahPada": "2026-12-21T08:00:00.000Z",
    "supplier": { "id": "clxsup001...", "nama": "PT Sumber Komponen" },
    "barang": { "id": "clxbrg001...", "seri": "Kabel LAN Cat 6" },
    "dicatatOleh": { "id": "clxusr001...", "nama": "Admin" }
  },
  "pergerakanStok": {
    "id": "clxmov001...",
    "barangId": "clxbrg001...",
    "penggunaId": "clxusr001...",
    "tanggal": "2026-12-21T00:00:00.000Z",
    "jumlah": "3.5",
    "alasan": "BARANG_MASUK",
    "referensiTipe": "BARANG_MASUK",
    "referensiId": "clxmsk001...",
    "dibuatPada": "2026-12-21T08:00:00.000Z",
    "diubahPada": "2026-12-21T08:00:00.000Z"
  },
  "barang": {
    "id": "clxbrg001...",
    "stok": "8.5",
    "hargaModal": "125000",
    "...": "field Barang lainnya"
  }
}
```

### Error

- `400`: `Data barang masuk tidak valid.` / `Tanggal barang masuk tidak boleh melebihi hari ini (WIB).` / `Jumlah harus lebih dari 0 dan maksimal 3 angka desimal.` / `Harga modal harus berupa angka non-negatif dengan maksimal 2 angka desimal.`
- `401`: `Autentikasi diperlukan.`
- `403`: `Anda tidak berhak mengakses fitur ini.`
- `404`: `Supplier tidak ditemukan.` / `Barang tidak ditemukan.`
- `409`:
  - `Barang sudah dinonaktifkan dan tidak dapat menerima transaksi stok.`
  - `Barang sedang memiliki pengajuan hapus yang menunggu persetujuan dan tidak dapat menerima transaksi stok.`
  - `Nomor faktur supplier tersebut sudah pernah dicatat untuk supplier ini.`
  - `Stok berubah bersamaan. Silakan coba lagi.`

### Catatan Perilaku

- Dieksekusi dalam transaksi PostgreSQL `Serializable` secara atomik bersama penambahan `Barang.stok`, pembaruan kondisional `Barang.hargaModal`, pembuatan `PergerakanStok`, dan pencatatan `LogAktivitas` (`aksi: "BARANG_MASUK"`).
- **Metode `hargaModal` (harga beli terakhir)**: jika `tanggal` barang masuk baru lebih lama daripada `tanggal` transaksi `BarangMasuk` terbaru untuk barang tersebut, `Barang.hargaModal` tidak ditimpa dengan harga lama (namun stok tetap bertambah dan record `BarangMasuk` tetap menyimpan harga modal pada faktur tersebut).
- **Faktur unik**: kombinasi `(supplierId, noFakturSupplier)` dijaga unik di database (`P2002` dipetakan ke HTTP `409`).
- **Blokir pengajuan hapus `MENUNGGU`**: barang yang masih memiliki `PengajuanHapus` berstatus `MENUNGGU` ditolak dengan HTTP `409`.
- **Tanggal WIB**: batas tanggal masa depan memakai akhir hari `Asia/Jakarta` (`23:59:59.999+07:00`) agar transaksi dini hari tidak salah ditolak akibat selisih UTC.
- Belum ada endpoint `GET /api/stok/barang-masuk` / refactor `BarangMasuk` menjadi multi-baris (`BarangMasukDetail`).

---

## 2. Barang Keluar

`POST /api/stok/barang-keluar`

**Peran**: `ADMIN`

### Request Body

Semua field wajib diisi kecuali `keterangan`, dan tidak boleh ada field tambahan (`.strict()`).

| Field | Tipe | Aturan Validasi |
|---|---|---|
| `barangId` | `string` | Non-kosong (ID barang/cuid), barang harus `aktif: true` dan tidak memiliki pengajuan hapus berstatus `MENUNGGU` |
| `tanggal` | `string` | Format `YYYY-MM-DD` atau string tanggal ISO valid |
| `jumlah` | `number` | `> 0`, maksimal 3 angka desimal, muat di `Decimal(12,3)` |
| `alasan` | `string` | Salah satu dari `"GARANSI"`, `"DIPAKAI_INTERNAL"`, atau `"RUSAK"` |
| `keterangan` | `string \| null` (opsional) | Maksimal 500 karakter setelah `trim`; string kosong dinormalisasi menjadi `null` |

> **Catatan**: `PENJUALAN` dan `SERVIS` akan dicatat otomatis oleh modulnya masing-masing.

Contoh:
```json
{
  "barangId": "clxbrg001...",
  "tanggal": "2026-12-21",
  "jumlah": 2,
  "alasan": "DIPAKAI_INTERNAL",
  "keterangan": "Dipakai untuk perakitan PC toko"
}
```

### Response `201 Created`

```json
{
  "barangKeluar": {
    "id": "clxklr001...",
    "barangId": "clxbrg001...",
    "dicatatOlehId": "clxusr001...",
    "tanggal": "2026-12-21T00:00:00.000Z",
    "jumlah": "2",
    "alasan": "DIPAKAI_INTERNAL",
    "keterangan": "Dipakai untuk perakitan PC toko",
    "dibuatPada": "2026-12-21T09:00:00.000Z",
    "diubahPada": "2026-12-21T09:00:00.000Z",
    "barang": { "id": "clxbrg001...", "seri": "Kabel LAN Cat 6" },
    "dicatatOleh": { "id": "clxusr001...", "nama": "Admin" }
  },
  "pergerakanStok": {
    "id": "clxmov002...",
    "barangId": "clxbrg001...",
    "penggunaId": "clxusr001...",
    "tanggal": "2026-12-21T00:00:00.000Z",
    "jumlah": "-2",
    "alasan": "DIPAKAI_INTERNAL",
    "referensiTipe": "BARANG_KELUAR",
    "referensiId": "clxklr001...",
    "dibuatPada": "2026-12-21T09:00:00.000Z",
    "diubahPada": "2026-12-21T09:00:00.000Z"
  },
  "barang": {
    "id": "clxbrg001...",
    "stok": "6.5",
    "...": "field Barang lainnya"
  }
}
```

> **Catatan desain**: setiap barang keluar menyimpan record pada tabel `BarangKeluar` dan mengisi `PergerakanStok.referensiId` dengan `barangKeluar.id`.

### Error

- `400`: `Data barang keluar tidak valid.` / `Jumlah harus lebih dari 0 dan maksimal 3 angka desimal.`
- `401`: `Autentikasi diperlukan.`
- `403`: `Anda tidak berhak mengakses fitur ini.`
- `404`: `Barang tidak ditemukan.`
- `409`:
  - `Barang sudah dinonaktifkan dan tidak dapat menerima transaksi stok.`
  - `Barang sedang memiliki pengajuan hapus yang menunggu persetujuan dan tidak dapat menerima transaksi stok.`
  - `Stok barang tidak mencukupi. Sisa stok: <stok>.`
  - `Stok berubah bersamaan. Silakan coba lagi.`

### Catatan Atomisitas

- Pengurangan stok menggunakan transaksi `Serializable` **dan** conditional update atomik (`WHERE id = ... AND aktif = true AND stok >= jumlah`), sehingga stok tidak bisa menjadi negatif saat dua request datang bersamaan.

---

## 3. Riwayat Pergerakan Stok

`GET /api/stok/pergerakan`

**Peran**: `ADMIN`, `APPROVER`*

### Query Parameter (semua opsional, `.strict()`)

| Parameter | Tipe | Keterangan |
|---|---|---|
| `barangId` | `string` | Filter per ID barang |
| `alasan` | `enum` | `BARANG_MASUK`, `PENJUALAN`, `SERVIS`, `GARANSI`, `DIPAKAI_INTERNAL`, `RUSAK` |
| `tanggalMulai` | `string` | Filter tanggal mulai (`YYYY-MM-DD` atau ISO) |
| `tanggalSelesai` | `string` | Filter tanggal selesai (`YYYY-MM-DD` inklusif sampai `23:59:59.999Z` atau ISO) |
| `page` | `string` | Bilangan bulat `>= 1` (default `1`) |
| `limit` | `string` | Bilangan bulat `1–100` (default `20`) |

### Response `200 OK`

```json
{
  "pergerakan": [
    {
      "id": "clxmov002...",
      "barangId": "clxbrg001...",
      "penggunaId": "clxusr001...",
      "tanggal": "2026-12-21T00:00:00.000Z",
      "jumlah": "-2",
      "alasan": "DIPAKAI_INTERNAL",
      "referensiTipe": "BARANG_KELUAR",
      "referensiId": "clxbrg001...",
      "barang": {
        "id": "clxbrg001...",
        "seri": "Kabel LAN Cat 6",
        "stok": "6.5",
        "hargaModal": "125000"
      },
      "pengguna": {
        "id": "clxusr001...",
        "nama": "Admin"
      }
    }
  ],
  "pergerakanStok": [ "...identik dengan pergerakan..." ],
  "paginasi": {
    "halaman": 1,
    "batas": 20,
    "total": 1,
    "totalHalaman": 1
  }
}
```

### Error

- `400`: `Filter atau paginasi riwayat stok tidak valid.` / `Batas data per halaman maksimal 100.` / `Rentang tanggal stok tidak valid.`
- `401`: `Autentikasi diperlukan.`
- `403`: `Anda tidak berhak mengakses fitur ini.`

---

## 4. API Supplier

### 4.1 Daftar Supplier

`GET /api/supplier`

**Peran**: `ADMIN`, `APPROVER`*

Query parameter opsional (`.strict()`): `search` (mencari substring pada `nama` atau `kontak`, case-insensitive).

Response `200 OK`:
```json
{
  "supplier": [
    {
      "id": "clxsup001...",
      "nama": "PT Sumber Komponen",
      "kontak": "081234567890",
      "dibuatPada": "2026-12-01T00:00:00.000Z",
      "diubahPada": "2026-12-01T00:00:00.000Z"
    }
  ]
}
```

Error: `400` (`Filter supplier tidak valid.`), `401`, `403`.

### 4.2 Detail Supplier

`GET /api/supplier/:id`

**Peran**: `ADMIN`, `APPROVER`*

Response `200 OK`: `{ "supplier": { ... } }`

Error: `401`, `403`, `404` (`Supplier tidak ditemukan.`).

### 4.3 Tambah Supplier

`POST /api/supplier`

**Peran**: `ADMIN`

Request body (`.strict()`):
```json
{
  "nama": "CV Jaya Abadi",
  "kontak": "082200001111"
}
```

- `nama`: wajib, 1–128 karakter setelah `trim`, unik tanpa membedakan huruf besar/kecil.
- `kontak`: wajib bertipe `string`, boleh kosong `""`, maksimal 128 karakter setelah `trim`.

Response `201 Created`: `{ "supplier": { ... } }`

Mencatat log aktivitas `TAMBAH_SUPPLIER` pada entitas `Supplier`.

Error:
- `400`: `Data supplier tidak valid.`
- `401`: `Autentikasi diperlukan.`
- `403`: `Anda tidak berhak mengakses fitur ini.`
- `409`: `Supplier dengan nama tersebut sudah ada.` / `Data supplier berubah bersamaan. Silakan coba lagi.`

### 4.4 Ubah Supplier

`PATCH /api/supplier/:id`

**Peran**: `ADMIN`

Request body (`.strict()`, minimal satu field diisi):
```json
{
  "nama": "CV Jaya Abadi Baru",
  "kontak": ""
}
```

Response `200 OK`: `{ "supplier": { ... } }`

Mencatat log aktivitas `UBAH_SUPPLIER` (`dataSebelum` dan `dataSesudah`) pada entitas `Supplier`.

Error:
- `400`: `Data perubahan supplier tidak valid.`
- `401`: `Autentikasi diperlukan.`
- `403`: `Anda tidak berhak mengakses fitur ini.`
- `404`: `Supplier tidak ditemukan.`
- `409`: `Supplier dengan nama tersebut sudah ada.` / `Data supplier berubah bersamaan. Silakan coba lagi.`

---

## Di Luar Cakupan Minggu 7

- Refactor `BarangMasuk` menjadi transaksi multi-baris (`BarangMasukDetail`).
- Fitur unit kanibalan (`FR-STK-09`).
- Modul hutang supplier (`FR-KEU-07`).
- Endpoint daftar riwayat khusus `GET /api/stok/barang-masuk` dan `GET /api/stok/barang-keluar`.
- Opsi akses baca riwayat stok untuk `TEKNISI` (saat ini hanya `ADMIN` dan `APPROVER`).

Lihat juga [ASUMSI_SEMENTARA.md](./ASUMSI_SEMENTARA.md) untuk daftar lengkap 7 asumsi sementara dan ringkasan perbedaan kontrak dengan frontend.
