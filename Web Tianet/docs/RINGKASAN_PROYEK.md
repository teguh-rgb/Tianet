# Ringkasan Proyek Tianet

## Gambaran umum

Tianet adalah proyek sistem informasi berbasis web untuk operasional Tianet Computer Bandung. Cakupan yang tergambar pada ERD dan SRS meliputi data pengguna dan hak akses, katalog serta stok barang, pembelian/barang masuk, penjualan, servis komputer, pembayaran, kas harian, pengeluaran, utang, retur garansi, dan audit aktivitas.

ERD Tianet v1 menyebut 29 tabel yang direncanakan untuk beberapa sprint. Implementasi saat ini masih berfokus pada fondasi backend dan Sprint 1; seluruh cakupan ERD belum menjadi fitur aktif.

## Teknologi dan struktur

- **Backend:** Express 5, JavaScript, PostgreSQL, Prisma 7, dan adapter `pg`.
- **Tes backend:** Vitest dan Supertest.
- **Frontend:** folder `frontend/` masih berupa kerangka kosong.
- **Dokumentasi:** [README proyek](../README.md), [ERD Tianet v1](../../Document%20Tianet/ERD_Tianet_v1.pdf), dan [SRS Tianet v1.1](../../Document%20Tianet/SRS_Tianet_v1.1.pdf).

Backend berada di `backend/src/`, dengan route, controller, middleware, dan utility terpisah. Skema aktif dan migrasi berada di `backend/prisma/`.

## Yang sudah dikerjakan

### Fondasi backend dan basis data

- Server Express memiliki pemeriksaan kesehatan di `GET /api/health`.
- Prisma terhubung ke PostgreSQL; skema aktif berisi 11 model Sprint 1.
- Migrasi Sprint 1 dan migrasi penambahan kode peran tersedia.
- Seed membuat empat peran (`APPROVER`, `ADMIN`, `KASIR`, `TEKNISI`), akun Approver, serta contoh kategori, merek, lokasi, dan satuan.

### Autentikasi dan otorisasi

- Login, sesi melalui cookie bertanda tangan, pemeriksaan sesi aktif, ubah kata sandi, dan logout.
- Kata sandi disimpan sebagai hash bcrypt; validasi panjang kata sandi diterapkan.
- Middleware membatasi akses berdasarkan peran. Endpoint pengelolaan pengguna dan log dibatasi untuk Approver.
- Akun yang dinonaktifkan langsung kehilangan akses meskipun masih memiliki cookie sesi lama.
- Respons untuk Teknisi menyembunyikan informasi harga modal.

### Pengguna dan audit log

- Endpoint untuk melihat, membuat, dan memperbarui pengguna, termasuk peran dan status aktif; tersedia juga reset kata sandi.
- Pergantian peran dilakukan dalam transaksi agar perubahan gagal secara utuh bila kode peran tidak valid.
- Perubahan pengguna ditulis sebagai log di dalam transaksi yang sama; informasi kata sandi dibersihkan dari snapshot log.
- Approver aktif terakhir tidak dapat dinonaktifkan atau kehilangan perannya.
- `GET /api/log` mendukung filter pengguna, entitas, rentang tanggal, dan paginasi.

### Tes dan draf perluasan skema

- Tes unit/mock tetap dipertahankan.
- Tes integrasi menggunakan PostgreSQL nyata dan database terpisah `tianet_test`. Hasil terakhir: **19 tes unit/mock dan 7 tes integrasi lulus**.
- [Draf skema 29 model](../backend/prisma/draft/schema-lengkap.prisma) sudah diformat dan divalidasi Prisma. Draf tersebut **belum** menjadi schema aktif dan belum memiliki migrasi.

## Cara menjalankan backend

Prasyarat: Node.js 18 atau lebih baru dan PostgreSQL. Dari folder `Web Tianet/backend`:

1. Pasang dependency dengan `npm install`.
2. Salin `.env.example` menjadi `.env`, lalu isi `DATABASE_URL`, `JWT_SECRET` (minimal 32 karakter), dan `SEED_APPROVER_PASSWORD`. Jangan commit file env atau kredensial.
3. Terapkan migrasi yang tersedia dengan `npx prisma migrate deploy`.
4. Isi data awal dengan `npm run db:seed`.
5. Jalankan server dengan `npm run dev`; pemeriksaan kesehatan tersedia di `http://localhost:3000/api/health`.

Tes unit/mock dijalankan dengan `npm test`. Untuk tes PostgreSQL nyata, siapkan `.env.test` yang menunjuk hanya ke database uji, lalu jalankan `npm run test:integrasi`. Runner menolak database yang namanya tidak mengandung `test`, menerapkan migrasi, lalu menjalankan tes integrasi. Jangan arahkan tes integrasi ke database pengembangan atau produksi.

## Hal yang masih sulit atau perlu diputuskan

1. **Frontend belum dibangun.** Belum ada alur UI yang menghubungkan pengguna dengan API backend.
2. **Perlu konfirmasi enum ERD.** Daftar `AlasanStok`, `StatusServis`, `StatusPermintaan`, dan `StatusPengajuan` tampak tidak lengkap pada ERD (beberapa daftar berakhir dengan koma atau hanya berisi satu nilai). Draf hanya memasukkan nilai yang tercantum.
3. **Aturan pembayaran belum tegas.** ERD membolehkan `penjualanId` dan `servisId` pada pembayaran sama-sama opsional, tetapi tidak menyatakan apakah tepat satu harus diisi.
4. **Referensi polimorfik tidak memiliki FK langsung.** `referensiTipe`/`referensiId` pada pergerakan stok serta `entitas`/`entitasId` pada pengajuan hapus membutuhkan aturan validasi tambahan.
5. **Aturan unik perlu dikonfirmasi.** `HutangS5.noFaktur` tidak ditandai unik di ERD; perlu diputuskan apakah nomor faktur unik global atau per supplier. `ServisS4.idUnit` ditandai unik, yang mungkin mencegah pencatatan servis berulang untuk unit yang sama.
6. **Keterkaitan retur dan detail transaksi belum lengkap.** ERD tidak menghubungkan retur ke baris detail penjualan, sehingga kesesuaian barang retur dengan penjualan tidak dijamin oleh relasi tersebut. Aturan antara `jenis` dan `barangId` pada rincian servis juga belum dinyatakan.
7. **Presisi data lama dan usulan baru berbeda.** Sprint 1 menggunakan `Decimal(14,2)` untuk harga dan `Decimal(14,3)` untuk stok; draf model baru menggunakan presisi usulan `Decimal(15,2)` dan `Decimal(12,3)`. Perlu persetujuan sebelum penyatuan dan migrasi.
8. **Draf skema belum siap diterapkan.** Perlu keputusan bisnis atas poin-poin di atas, peninjauan relasi/indeks, lalu migrasi bertahap dan tes terhadap database uji sebelum menjadi schema aktif.
9. **Belum ada validasi end-to-end frontend atau deployment.** Tes yang tersedia saat ini membuktikan endpoint backend, bukan pengalaman aplikasi lengkap, beban tinggi, atau perilaku produksi.
10. **Perubahan lokal belum seluruhnya di-commit.** Periksa `git status` dan sepakati kepemilikan perubahan dengan tim sebelum melakukan commit atau membersihkan working tree.

## Langkah berikutnya yang disarankan

1. Konfirmasi aturan bisnis dan nilai enum dengan pemilik proses berdasarkan SRS/ERD.
2. Sepakati desain final model serta batas Sprint untuk setiap bagian ERD.
3. Implementasikan frontend secara bertahap setelah kontrak API dan alur pengguna disepakati.
4. Ubah schema aktif dan buat migrasi hanya setelah desain disetujui; pertahankan pengujian pada database terpisah.
5. Tambahkan tes alur transaksi stok, penjualan, servis, pembayaran, dan kas saat fitur terkait mulai diimplementasikan.
