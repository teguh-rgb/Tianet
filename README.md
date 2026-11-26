# Tianet

Kerangka repository untuk pengembangan Tianet.

## Struktur

- `backend/` — kode layanan backend
- `frontend/` — kode aplikasi frontend
- `docs/` — dokumentasi proyek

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

Repository ini saat ini baru berisi kerangka direktori. Belum ada kode aplikasi atau perintah untuk menjalankan backend/frontend.
