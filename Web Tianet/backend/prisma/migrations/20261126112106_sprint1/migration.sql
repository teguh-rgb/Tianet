-- CreateEnum
CREATE TYPE "KondisiBarang" AS ENUM ('BARU', 'SECOND', 'KANIBALAN', 'RUSAK');

-- CreateTable
CREATE TABLE "Pengguna" (
    "id" TEXT NOT NULL,
    "nama" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "kataSandiHash" TEXT NOT NULL,
    "aktif" BOOLEAN NOT NULL DEFAULT true,
    "dibuatPada" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "diubahPada" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Pengguna_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Peran" (
    "id" TEXT NOT NULL,
    "nama" TEXT NOT NULL,
    "dibuatPada" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "diubahPada" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Peran_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PenggunaPeran" (
    "penggunaId" TEXT NOT NULL,
    "peranId" TEXT NOT NULL,
    "dibuatPada" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "diubahPada" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PenggunaPeran_pkey" PRIMARY KEY ("penggunaId","peranId")
);

-- CreateTable
CREATE TABLE "Pelanggan" (
    "id" TEXT NOT NULL,
    "nama" TEXT NOT NULL,
    "noWa" TEXT NOT NULL,
    "alamat" TEXT,
    "dibuatPada" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "diubahPada" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Pelanggan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Supplier" (
    "id" TEXT NOT NULL,
    "nama" TEXT NOT NULL,
    "kontak" TEXT NOT NULL,
    "dibuatPada" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "diubahPada" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Kategori" (
    "id" TEXT NOT NULL,
    "nama" TEXT NOT NULL,
    "aktif" BOOLEAN NOT NULL DEFAULT true,
    "dibuatPada" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "diubahPada" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Kategori_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Merek" (
    "id" TEXT NOT NULL,
    "nama" TEXT NOT NULL,
    "aktif" BOOLEAN NOT NULL DEFAULT true,
    "dibuatPada" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "diubahPada" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Merek_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Lokasi" (
    "id" TEXT NOT NULL,
    "nama" TEXT NOT NULL,
    "aktif" BOOLEAN NOT NULL DEFAULT true,
    "dibuatPada" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "diubahPada" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Lokasi_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Satuan" (
    "id" TEXT NOT NULL,
    "nama" TEXT NOT NULL,
    "aktif" BOOLEAN NOT NULL DEFAULT true,
    "dibuatPada" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "diubahPada" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Satuan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Barang" (
    "id" TEXT NOT NULL,
    "kategoriId" TEXT NOT NULL,
    "merekId" TEXT NOT NULL,
    "seri" TEXT NOT NULL,
    "kondisi" "KondisiBarang" NOT NULL,
    "satuanId" TEXT NOT NULL,
    "lokasiId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "spesifikasi" TEXT,
    "hargaModal" DECIMAL(14,2),
    "hargaJual" DECIMAL(14,2) NOT NULL,
    "stok" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "dibuatPada" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "diubahPada" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Barang_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LogAktivitas" (
    "id" TEXT NOT NULL,
    "waktu" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "penggunaId" TEXT NOT NULL,
    "aksi" TEXT NOT NULL,
    "entitas" TEXT NOT NULL,
    "entitasId" TEXT NOT NULL,
    "dataSebelum" JSONB,
    "dataSesudah" JSONB,

    CONSTRAINT "LogAktivitas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Pengguna_username_key" ON "Pengguna"("username");

-- CreateIndex
CREATE INDEX "Pengguna_aktif_idx" ON "Pengguna"("aktif");

-- CreateIndex
CREATE UNIQUE INDEX "Peran_nama_key" ON "Peran"("nama");

-- CreateIndex
CREATE INDEX "PenggunaPeran_peranId_idx" ON "PenggunaPeran"("peranId");

-- CreateIndex
CREATE INDEX "Pelanggan_nama_idx" ON "Pelanggan"("nama");

-- CreateIndex
CREATE INDEX "Pelanggan_noWa_idx" ON "Pelanggan"("noWa");

-- CreateIndex
CREATE INDEX "Supplier_nama_idx" ON "Supplier"("nama");

-- CreateIndex
CREATE UNIQUE INDEX "Kategori_nama_key" ON "Kategori"("nama");

-- CreateIndex
CREATE UNIQUE INDEX "Merek_nama_key" ON "Merek"("nama");

-- CreateIndex
CREATE UNIQUE INDEX "Lokasi_nama_key" ON "Lokasi"("nama");

-- CreateIndex
CREATE UNIQUE INDEX "Satuan_nama_key" ON "Satuan"("nama");

-- CreateIndex
CREATE INDEX "Barang_kategoriId_idx" ON "Barang"("kategoriId");

-- CreateIndex
CREATE INDEX "Barang_merekId_idx" ON "Barang"("merekId");

-- CreateIndex
CREATE INDEX "Barang_satuanId_idx" ON "Barang"("satuanId");

-- CreateIndex
CREATE INDEX "Barang_lokasiId_idx" ON "Barang"("lokasiId");

-- CreateIndex
CREATE INDEX "Barang_seri_idx" ON "Barang"("seri");

-- CreateIndex
CREATE INDEX "Barang_status_idx" ON "Barang"("status");

-- CreateIndex
CREATE INDEX "LogAktivitas_penggunaId_waktu_idx" ON "LogAktivitas"("penggunaId", "waktu");

-- CreateIndex
CREATE INDEX "LogAktivitas_entitas_entitasId_idx" ON "LogAktivitas"("entitas", "entitasId");

-- CreateIndex
CREATE INDEX "LogAktivitas_waktu_idx" ON "LogAktivitas"("waktu");

-- AddForeignKey
ALTER TABLE "PenggunaPeran" ADD CONSTRAINT "PenggunaPeran_penggunaId_fkey" FOREIGN KEY ("penggunaId") REFERENCES "Pengguna"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PenggunaPeran" ADD CONSTRAINT "PenggunaPeran_peranId_fkey" FOREIGN KEY ("peranId") REFERENCES "Peran"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Barang" ADD CONSTRAINT "Barang_kategoriId_fkey" FOREIGN KEY ("kategoriId") REFERENCES "Kategori"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Barang" ADD CONSTRAINT "Barang_merekId_fkey" FOREIGN KEY ("merekId") REFERENCES "Merek"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Barang" ADD CONSTRAINT "Barang_satuanId_fkey" FOREIGN KEY ("satuanId") REFERENCES "Satuan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Barang" ADD CONSTRAINT "Barang_lokasiId_fkey" FOREIGN KEY ("lokasiId") REFERENCES "Lokasi"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LogAktivitas" ADD CONSTRAINT "LogAktivitas_penggunaId_fkey" FOREIGN KEY ("penggunaId") REFERENCES "Pengguna"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
