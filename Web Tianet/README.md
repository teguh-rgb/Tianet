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
- Form tambah barang dapat memuat dropdown dengan `GET /api/kategori`, `GET /api/merek`, `GET /api/satuan`, dan `GET /api/lokasi`. Semua endpoint memerlukan sesi ADMIN atau APPROVER dan mengembalikan `{ id, nama }` untuk data master aktif saja. Seed mengisi contoh data untuk keempat master tersebut.
- `POST /api/barang` memerlukan `kategoriId`, `merekId`, `satuanId`, dan `lokasiId`.
- `POST /api/barang/impor` menerima multipart field `file` dengan file `.xlsx` maksimal 5 MB. File `.csv` ditolak dengan HTTP 400; batasi pilihan file frontend ke `.xlsx`.
