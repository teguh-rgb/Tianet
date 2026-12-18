-- CreateEnum
CREATE TYPE "StatusPengajuan" AS ENUM ('MENUNGGU', 'DISETUJUI', 'DITOLAK');

-- AlterTable
ALTER TABLE "Barang" ADD COLUMN     "aktif" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "garansiBulan" INTEGER,
ADD COLUMN     "stokMinimum" DECIMAL(14,3);

-- CreateTable
CREATE TABLE "PengajuanHapus" (
    "id" TEXT NOT NULL,
    "pengajuId" TEXT NOT NULL,
    "penyetujuId" TEXT,
    "entitas" TEXT NOT NULL,
    "entitasId" TEXT NOT NULL,
    "dataDihapus" JSONB NOT NULL,
    "alasan" TEXT NOT NULL,
    "status" "StatusPengajuan" NOT NULL DEFAULT 'MENUNGGU',
    "waktu" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dibuatPada" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "diubahPada" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PengajuanHapus_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PengajuanHapus_pengajuId_idx" ON "PengajuanHapus"("pengajuId");

-- CreateIndex
CREATE INDEX "PengajuanHapus_penyetujuId_idx" ON "PengajuanHapus"("penyetujuId");

-- CreateIndex
CREATE INDEX "PengajuanHapus_entitas_entitasId_idx" ON "PengajuanHapus"("entitas", "entitasId");

-- CreateIndex
CREATE INDEX "PengajuanHapus_status_idx" ON "PengajuanHapus"("status");

-- CreateIndex
CREATE INDEX "PengajuanHapus_waktu_idx" ON "PengajuanHapus"("waktu");

-- CreateIndex
CREATE INDEX "Barang_aktif_idx" ON "Barang"("aktif");

-- AddForeignKey
ALTER TABLE "PengajuanHapus" ADD CONSTRAINT "PengajuanHapus_pengajuId_fkey" FOREIGN KEY ("pengajuId") REFERENCES "Pengguna"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PengajuanHapus" ADD CONSTRAINT "PengajuanHapus_penyetujuId_fkey" FOREIGN KEY ("penyetujuId") REFERENCES "Pengguna"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
