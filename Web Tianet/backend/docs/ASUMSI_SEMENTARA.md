# Asumsi Sementara Backend Minggu 7

Dokumen ini mencatat 7 asumsi sementara yang diterapkan pada backend Minggu 7 (branch `feat/stok-minggu7`), hal-hal yang masih di luar cakupan, serta ringkasan perbedaan kontrak API antara backend dan `tianet-frontend` untuk memudahkan integrasi oleh Raes (`VITE_USE_MOCK=false`).

## Status 7 Asumsi Sementara

| # | Asumsi Sementara | Status | Implementasi / Catatan |
|---|---|---|---|
| 1 | Tabel `BarangKeluar` + `referensiId` + `keterangan` | **Selesai** | Model `BarangKeluar` ditambahkan di `prisma/schema.prisma` (`id`, `barangId`, `dicatatOlehId`, `tanggal`, `jumlah Decimal(12,3)`, `alasan AlasanStok`, `keterangan String?`, `dibuatPada`, `diubahPada`, index `barangId`/`dicatatOlehId`/`tanggal`/`alasan`, relasi `onDelete: Restrict, onUpdate: Cascade` ke `Barang` dan `Pengguna` `"BarangKeluarDicatatOleh"`). `POST /api/stok/barang-keluar` menyimpan record `BarangKeluar` di dalam transaksi `Serializable`, menerima field opsional `keterangan`, mengembalikan `barangKeluar`, dan mengisi `PergerakanStok.referensiId` dengan `barangKeluar.id`. |
| 2 | Alasan `GARANSI` | **Selesai** | Enum `AlasanStok` sudah memuat `GARANSI`; validasi `POST /api/stok/barang-keluar` kini mengizinkan `GARANSI`, `DIPAKAI_INTERNAL`, dan `RUSAK`. |
| 3 | Faktur unik per supplier & validasi tanggal barang masuk | **Selesai** | Hasil pemeriksaan database dev dan `tianet_test` tidak menemukan duplikat `(supplierId, noFakturSupplier)`. Constraint `@@unique([supplierId, noFakturSupplier])` ditambahkan pada `BarangMasuk` dan error Prisma `P2002` dipetakan ke HTTP `409`. Tanggal barang masuk yang melebihi akhir hari ini zona waktu `Asia/Jakarta` (`23:59:59.999+07:00`) ditolak dengan HTTP `400`. |
| 4 | Metode `hargaModal` (harga beli terakhir) | **Selesai** | Metode harga beli terakhir dipertahankan. Bila `tanggal` barang masuk baru lebih lama dari `tanggal` `BarangMasuk` terbaru untuk barang tersebut, `Barang.hargaModal` tidak ditimpa (stok tetap bertambah dan record `BarangMasuk` tetap mencatat harga modal pada faktur tersebut). |
| 5 | Blokir barang yang sedang `MENUNGGU` pengajuan hapus | **Selesai** | `POST /api/stok/barang-masuk` dan `POST /api/stok/barang-keluar` memeriksa `PengajuanHapus` (`entitas: 'Barang'`, `entitasId`, `status: 'MENUNGGU'`) di dalam transaksi `Serializable` dan menolak dengan HTTP `409`. |
| 6 | Konsistensi multi-role `TEKNISI` (`hargaModal`) | **Selesai** | `src/utils/hapus-harga-modal.js` disamakan dengan `src/middleware/hide-cost-price.middleware.js`: keduanya menyembunyikan `hargaModal` selama pengguna **memiliki** peran `TEKNISI` (`.includes('TEKNISI')`), bukan hanya ketika seluruh perannya `TEKNISI`. |
| 7 | Akses baca riwayat stok & supplier | **Selesai** | `GET /api/stok/pergerakan`, `GET /api/supplier`, dan `GET /api/supplier/:id` tetap dapat diakses oleh `ADMIN` dan `APPROVER`. |

## Catatan di Luar Cakupan Minggu 7

Hal-hal berikut sengaja **tidak** diubah pada Minggu 7 dan menunggu keputusan/sprint berikutnya:

- **Refactor `BarangMasuk` menjadi multi-baris (`BarangMasukDetail`)**: saat ini 1 request `POST /api/stok/barang-masuk` masih mencatat 1 baris barang per transaksi.
- **Unit kanibalan (`FR-STK-09`)**: belum ada model/endpoint kanibalan.
- **Hutang supplier (`FR-KEU-07`)**: kolom `BarangMasuk.hutangId` masih opsional dan belum terhubung ke modul keuangan.
- **Endpoint daftar khusus `GET /api/stok/barang-masuk` dan `GET /api/stok/barang-keluar`**: belum tersedia; riwayat stok terpusat melalui `GET /api/stok/pergerakan`.
- **Opsi akses `TEKNISI` ke riwayat stok**: saat ini `GET /api/stok/pergerakan` hanya untuk `ADMIN` dan `APPROVER`; bila pemilik toko menginginkan teknisi melihat riwayat stok tanpa `hargaModal`, perlu penyesuaian `requireRole` di `src/routes/stok.routes.js`.

## Ringkasan Perbedaan Kontrak Backend vs `tianet-frontend`

Panduan singkat dari inspeksi *read-only* `tianet-frontend/src/api/client.js` dan halaman stok saat menyambungkan frontend dengan `VITE_USE_MOCK=false`:

| Area | `tianet-frontend` saat ini | Backend saat ini |
|---|---|---|
| Format error JSON | Membaca `data.message` (dan opsional `data.field`) | Mengirim `{ pesan: "..." }` |
| Auth ganti sandi | `PUT /auth/password` | `PUT /api/auth/password` (sama) |
| Pengguna | `/users`, `/users/:id`, `/users/:id/status`, `/users/:id/reset-password` | `/api/pengguna`, `/api/pengguna/:id` (`PATCH`), `/api/pengguna/:id/password` (`PATCH`) |
| Barang | `GET/POST /barang`, `PATCH /barang/:id`, `POST /barang/impor`, `POST /barang/:id/ajukan-hapus`, `GET /pengajuan-hapus`, `POST /pengajuan-hapus/:id/putusan`, `GET /barang/:id/riwayat` | `GET/POST /api/barang`, `PUT/PATCH /api/barang/:id`, `POST /api/barang/impor` (multipart Excel `.xlsx`), `POST /api/barang/:id/pengajuan-hapus`, `GET /api/barang/pengajuan-hapus`, `PATCH /api/barang/pengajuan-hapus/:pengajuanId`, `GET /api/barang/:id/log` |
| Supplier | `GET/POST /supplier`, `PATCH /supplier/:id` | `GET/POST /api/supplier`, `PATCH /api/supplier/:id` (sama; ID bertipe `string` cuid, bukan angka) |
| Barang masuk | `GET /barang-masuk`, `POST /barang-masuk` dengan `{ tanggal, supplierId: Number, faktur, baris: [...] }` | `POST /api/stok/barang-masuk` dengan 1 baris `{ supplierId: string, barangId: string, tanggal, noFakturSupplier, jumlah, hargaModal }`; `GET` belum tersedia |
| Barang keluar | `GET /barang-keluar`, `POST /barang-keluar` dengan `{ barangId, jumlah, alasan: "Garansi" \| "Dipakai internal" \| "Rusak", keterangan }` | `POST /api/stok/barang-keluar` dengan `{ barangId, tanggal, jumlah, alasan: "GARANSI" \| "DIPAKAI_INTERNAL" \| "RUSAK", keterangan? }`; `GET` belum tersedia |
| Riwayat stok | `GET /barang/:id/riwayat` mengharapkan `{ barang, riwayat }` (termasuk `stokAkhir`, `keterangan`, `oleh`) | `GET /api/stok/pergerakan?barangId=...` mengembalikan `{ pergerakan, pergerakanStok, paginasi }` |
| CORS pengujian lokal/LAN | Akses via `localhost:5173`, `127.0.0.1:5173`, atau IP LAN `192.168.1.x:5173` | Atur `CORS_ORIGIN` di `.env` backend (lihat contoh di `.env.example`), dan kirim `credentials: "include"` |
