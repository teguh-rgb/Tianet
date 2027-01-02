-- CreateEnum
CREATE TYPE "StatusServis" AS ENUM ('DITERIMA', 'DIAGNOSIS', 'MENUNGGU_PERSETUJUAN', 'MENUNGGU_SPAREPART', 'DIKERJAKAN', 'QC', 'SIAP_DIAMBIL', 'DIAMBIL', 'BATAL');

-- AlterTable
ALTER TABLE "Pelanggan" ADD COLUMN     "aktif" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "Servis" (
    "id" TEXT NOT NULL,
    "idUnit" TEXT NOT NULL,
    "noFaktur" TEXT,
    "pelangganId" TEXT NOT NULL,
    "teknisiId" TEXT,
    "diterimaOlehId" TEXT NOT NULL,
    "jenisUnit" TEXT NOT NULL,
    "merekModel" TEXT NOT NULL,
    "spesifikasi" TEXT,
    "kelengkapan" TEXT,
    "keluhan" TEXT NOT NULL,
    "diagnosis" TEXT,
    "hargaAwal" DECIMAL(15,2),
    "hargaDeal" DECIMAL(15,2),
    "biayaAdmin" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "status" "StatusServis" NOT NULL DEFAULT 'DITERIMA',
    "tanggalMasuk" TIMESTAMPTZ(3) NOT NULL,
    "dibuatPada" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "diubahPada" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Servis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RiwayatStatusServis" (
    "id" TEXT NOT NULL,
    "servisId" TEXT NOT NULL,
    "penggunaId" TEXT NOT NULL,
    "status" "StatusServis" NOT NULL,
    "waktu" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dibuatPada" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "diubahPada" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "RiwayatStatusServis_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Servis_idUnit_key" ON "Servis"("idUnit");

-- CreateIndex
CREATE UNIQUE INDEX "Servis_noFaktur_key" ON "Servis"("noFaktur");

-- CreateIndex
CREATE INDEX "Servis_pelangganId_idx" ON "Servis"("pelangganId");

-- CreateIndex
CREATE INDEX "Servis_teknisiId_idx" ON "Servis"("teknisiId");

-- CreateIndex
CREATE INDEX "Servis_diterimaOlehId_idx" ON "Servis"("diterimaOlehId");

-- CreateIndex
CREATE INDEX "Servis_status_idx" ON "Servis"("status");

-- CreateIndex
CREATE INDEX "Servis_tanggalMasuk_idx" ON "Servis"("tanggalMasuk");

-- CreateIndex
CREATE INDEX "RiwayatStatusServis_servisId_idx" ON "RiwayatStatusServis"("servisId");

-- CreateIndex
CREATE INDEX "RiwayatStatusServis_penggunaId_idx" ON "RiwayatStatusServis"("penggunaId");

-- CreateIndex
CREATE INDEX "RiwayatStatusServis_status_idx" ON "RiwayatStatusServis"("status");

-- CreateIndex
CREATE INDEX "RiwayatStatusServis_waktu_idx" ON "RiwayatStatusServis"("waktu");

-- CreateIndex
CREATE INDEX "Pelanggan_aktif_idx" ON "Pelanggan"("aktif");

-- AddForeignKey
ALTER TABLE "Servis" ADD CONSTRAINT "Servis_pelangganId_fkey" FOREIGN KEY ("pelangganId") REFERENCES "Pelanggan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Servis" ADD CONSTRAINT "Servis_teknisiId_fkey" FOREIGN KEY ("teknisiId") REFERENCES "Pengguna"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Servis" ADD CONSTRAINT "Servis_diterimaOlehId_fkey" FOREIGN KEY ("diterimaOlehId") REFERENCES "Pengguna"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiwayatStatusServis" ADD CONSTRAINT "RiwayatStatusServis_servisId_fkey" FOREIGN KEY ("servisId") REFERENCES "Servis"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RiwayatStatusServis" ADD CONSTRAINT "RiwayatStatusServis_penggunaId_fkey" FOREIGN KEY ("penggunaId") REFERENCES "Pengguna"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
