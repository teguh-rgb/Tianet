# Tianet

Kerangka repository untuk pengembangan Tianet.

## Struktur

- `backend/` — kode layanan backend
- `frontend/` — kode aplikasi frontend
- `docs/` — dokumentasi proyek

Lihat [ringkasan proyek dan status pengerjaan](docs/RINGKASAN_PROYEK.md) untuk gambaran cakupan, fitur yang sudah tersedia, cara menjalankan, serta pekerjaan dan keputusan yang masih terbuka.

## Alur branch

- `main` — versi stabil
- `develop` — integrasi pekerjaan
- `feature/nama-fitur` — contoh branch fitur; buat branch fitur baru dari `develop`

Setelah repository dipublikasikan ke remote, anggota tim dapat menjalankan:

```bash
git clone <URL-repository>
cd <nama-folder-repository>
git switch develop
git switch -c feature/nama-fitur
```

## Backend

Perlu Node.js 18 atau lebih baru. Dari folder proyek:

```bash
cd "Web Tianet/backend"
npm install
npm run dev
```

Server berjalan di port `3000` secara default. Periksa endpoint health di `http://localhost:3000/api/health`; responsnya adalah `ok`.

Jalankan pengujian backend dengan `npm test`.

## Setup board Trello

Dari folder `Web Tianet`, atur kredensial Trello sebagai environment variable lalu jalankan skrip:

```powershell
$env:TRELLO_API_KEY="API_KEY_KAMU"
$env:TRELLO_TOKEN="TOKEN_KAMU"
node setup-trello.mjs
```

Skrip akan membuat board, empat list, label, kartu Minggu 1–14, due date, dan checklist.
Jangan menyimpan API key atau token langsung di dalam file `setup-trello.mjs`.

## Database lokal

Backend menggunakan PostgreSQL dan Prisma 7.10.1. Siapkan database PostgreSQL lokal, salin `.env.example` menjadi `.env`, lalu isi `DATABASE_URL`, `JWT_SECRET`, dan `SEED_APPROVER_PASSWORD`. Buat `JWT_SECRET` acak minimal 32 karakter, misalnya dengan `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Jangan commit `.env`.
Cookie sesi bertanda tangan berlaku 8 jam dan hanya dapat dibaca server. Password seed harus minimal 8 karakter dan maksimal 72 byte UTF-8.

Dari folder proyek, jalankan:

```powershell
cd ".\Web Tianet\backend"
npm install
npx prisma validate
npx prisma migrate dev --name sprint1
npx prisma db seed
```

Seed membuat peran, akun Approver, serta contoh kategori, merek, lokasi, dan satuan. Ganti kredensial contoh di `.env` dengan nilai lokal sebelum menjalankan perintah database.

Endpoint autentikasi tersedia di `POST /api/auth/login`, `GET /api/auth/me`, dan `POST /api/auth/logout`. Middleware peran mengembalikan 403 untuk akses tanpa peran yang diwajibkan; respons bagi Teknisi menghilangkan properti `hargaModal`.

### Kontrak API data barang untuk frontend

- `GET /api/barang` tanpa parameter `aktif` hanya menampilkan barang aktif. Gunakan `?aktif=false` untuk daftar barang nonaktif dan `?aktif=true` untuk memperjelas filter aktif.
- Form tambah barang dapat memuat dropdown dengan `GET /api/kategori`, `GET /api/merek`, `GET /api/satuan`, dan `GET /api/lokasi`. Semua endpoint memerlukan sesi ADMIN dan mengembalikan `{ id, nama }` untuk data master aktif saja. Seed mengisi contoh data untuk keempat master tersebut.
- `POST /api/barang` memerlukan `kategoriId`, `merekId`, `satuanId`, dan `lokasiId`.
- Operasi tambah/ubah/impor dan pengajuan hapus barang hanya untuk ADMIN; APPROVER memutuskan persetujuan hapus. Perubahan `aktif` hanya terjadi melalui persetujuan hapus, bukan `POST`/`PUT`/`PATCH` barang.
- `GET /api/barang` menerima `status=aktif|nonaktif|semua`; tanpa filter tetap hanya barang aktif. Parameter lama `aktif=true|false` dan nilai status bisnis terpakai (`TERSEDIA`/`PROMO`) tetap didukung. Filter status bisnis tambahan tersedia sebagai `statusBarang=<nilai>`. `sortBy` menerima kolom model yang diizinkan (`id`, `kategoriId`, `merekId`, `satuanId`, `lokasiId`, `seri`, `kondisi`, `status`, `spesifikasi`, `hargaJual`, `stok`, `garansiBulan`, `stokMinimum`, `aktif`, `dibuatPada`, `diubahPada`); `sortOrder=asc|desc`. Default urutan `dibuatPada desc`, lalu `id desc`; `limit` default 20 dan maksimal 100. Harga modal/beli tidak termasuk kolom sort/filter.
- Setiap objek barang mempertahankan field `aktif` dan menambahkan `statusAktif: { kode, label }` (`AKTIF/Aktif` atau `NONAKTIF/Nonaktif`).
- `POST /api/barang/impor` menerima multipart field `file` dengan MIME Excel `.xlsx` maksimal 5 MB, paling banyak 5.000 baris data, dan ukuran isi ZIP hasil ekstrak maksimal 64 MB. File `.csv`, tipe MIME lain, atau header wajib yang hilang ditolak dengan HTTP 400; batasi pilihan file frontend ke `.xlsx`.
- Template berisi Sheet 1 `Data Barang` dengan header saja dan Sheet 2 `Panduan & Contoh` dengan petunjuk serta tiga contoh. Parser membaca `Data Barang`, atau sheet pertama jika sheet itu tidak tersedia.

### Asumsi Sementara Data Barang (Siap Revisi)

| Poin | Aturan sementara saat ini | Lokasi file/konstanta untuk revisi |
|---|---|---|
| Duplikasi barang | Nama/seri dinormalisasi dengan trim, lowercase, dan spasi tunggal; identitas juga memakai `merekId` dan `kategoriId`. Hanya barang aktif yang memblokir create/update/impor; null master memakai fallback konsisten. | `backend/src/config/barang-policy.js`: `normalizeBarangIdentity`, `NULL_MEREK_ID`, `NULL_KATEGORI_ID`, `DUPLICATE_BARANG_MESSAGE`. |
| Status aktif | Metadata `statusAktif` memetakan boolean tanpa menghapus `aktif`; filter menerima `status=aktif|nonaktif|semua`, dan parameter lama `aktif=true|false` tetap berfungsi. Filter status bisnis `TERSEDIA`/`PROMO` tetap kompatibel; nilai tambahan memakai `statusBarang`. | `backend/src/config/barang-policy.js`: `BARANG_STATUS_METADATA`, `BARANG_STATUS_FILTERS`, `LEGACY_BARANG_STATUS_FILTERS`; `backend/src/controllers/barang.controller.js`: query dan serialisasi response. |
| Approval, sort, dan pagination | Self-approval ditolak (`403`); default pagination 1/20, maksimal 100; sort hanya kolom model dalam allowlist dan tidak menyediakan harga modal/beli. Default sort tetap `dibuatPada desc`, `id desc`. | `backend/src/config/barang-policy.js`: `ALLOW_SELF_APPROVAL`, `DEFAULT_PAGE`, `DEFAULT_LIMIT`, `MAX_LIMIT`, `BARANG_SORT_BY_ALLOWLIST`, `BARANG_SORT_ORDER_ALLOWLIST`, `DEFAULT_BARANG_SORT_BY`, `DEFAULT_BARANG_SORT_ORDER`. |
| Template dan header impor | `.xlsx` saja; Sheet 1 bersih untuk input, Sheet 2 memberi panduan dan 3 contoh. Header aliases terpusat; batas 5 MB, 5.000 baris, 64 MB hasil ekstrak. | `backend/src/config/barang-policy.js`: `IMPORT_HEADER_ALIASES`; `backend/src/services/barang-impor.service.js`: `buildBarangTemplateWorkbook` dan parser. |

`npm audit` sebelum remediasi melaporkan 23 temuan (11 moderate, 7 high, 5 critical; `--omit=dev`: 15). `npm audit fix` tanpa `--force` mengubah hanya versi dalam major yang sama pada lockfile dan menurunkan jumlah menjadi 20 (9 moderate, 7 high, 4 critical; `--omit=dev`: 14). Sisa advisory utama berada pada jalur ExcelJS/unzipper yang digunakan untuk impor, Zod dan Prisma yang memerlukan perubahan major menurut npm, serta tar pada dependency install-time bcrypt. Tidak ada upgrade major yang dipaksakan; tinjau detail advisory sebelum rencana upgrade terpisah.
