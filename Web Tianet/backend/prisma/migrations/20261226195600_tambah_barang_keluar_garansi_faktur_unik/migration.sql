-- CreateTable
CREATE TABLE "BarangKeluar" (
    "id" TEXT NOT NULL,
    "barangId" TEXT NOT NULL,
    "dicatatOlehId" TEXT NOT NULL,
    "tanggal" TIMESTAMPTZ(3) NOT NULL,
    "jumlah" DECIMAL(12,3) NOT NULL,
    "alasan" "AlasanStok" NOT NULL,
    "keterangan" TEXT,
    "dibuatPada" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "diubahPada" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "BarangKeluar_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BarangKeluar_barangId_idx" ON "BarangKeluar"("barangId");

-- CreateIndex
CREATE INDEX "BarangKeluar_dicatatOlehId_idx" ON "BarangKeluar"("dicatatOlehId");

-- CreateIndex
CREATE INDEX "BarangKeluar_tanggal_idx" ON "BarangKeluar"("tanggal");

-- CreateIndex
CREATE INDEX "BarangKeluar_alasan_idx" ON "BarangKeluar"("alasan");

-- CreateIndex
CREATE UNIQUE INDEX "BarangMasuk_supplierId_noFakturSupplier_key" ON "BarangMasuk"("supplierId", "noFakturSupplier");

-- AddForeignKey
ALTER TABLE "BarangKeluar" ADD CONSTRAINT "BarangKeluar_barangId_fkey" FOREIGN KEY ("barangId") REFERENCES "Barang"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BarangKeluar" ADD CONSTRAINT "BarangKeluar_dicatatOlehId_fkey" FOREIGN KEY ("dicatatOlehId") REFERENCES "Pengguna"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
