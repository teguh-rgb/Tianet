CREATE TYPE "AlasanStok" AS ENUM (
  'BARANG_MASUK',
  'PENJUALAN',
  'SERVIS',
  'GARANSI',
  'DIPAKAI_INTERNAL',
  'RUSAK'
);

CREATE TABLE "BarangMasuk" (
  "id" TEXT NOT NULL,
  "supplierId" TEXT NOT NULL,
  "barangId" TEXT NOT NULL,
  "hutangId" TEXT,
  "dicatatOlehId" TEXT NOT NULL,
  "tanggal" TIMESTAMPTZ(3) NOT NULL,
  "noFakturSupplier" TEXT NOT NULL,
  "jumlah" DECIMAL(12,3) NOT NULL,
  "hargaModal" DECIMAL(15,2) NOT NULL,
  "dibuatPada" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "diubahPada" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "BarangMasuk_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PergerakanStok" (
  "id" TEXT NOT NULL,
  "barangId" TEXT NOT NULL,
  "penggunaId" TEXT NOT NULL,
  "tanggal" TIMESTAMPTZ(3) NOT NULL,
  "jumlah" DECIMAL(12,3) NOT NULL,
  "alasan" "AlasanStok" NOT NULL,
  "referensiTipe" TEXT NOT NULL,
  "referensiId" TEXT NOT NULL,
  "dibuatPada" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "diubahPada" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "PergerakanStok_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "BarangMasuk_supplierId_idx" ON "BarangMasuk"("supplierId");
CREATE INDEX "BarangMasuk_barangId_idx" ON "BarangMasuk"("barangId");
CREATE INDEX "BarangMasuk_tanggal_idx" ON "BarangMasuk"("tanggal");
CREATE INDEX "BarangMasuk_dicatatOlehId_idx" ON "BarangMasuk"("dicatatOlehId");

CREATE INDEX "PergerakanStok_barangId_idx" ON "PergerakanStok"("barangId");
CREATE INDEX "PergerakanStok_penggunaId_idx" ON "PergerakanStok"("penggunaId");
CREATE INDEX "PergerakanStok_tanggal_idx" ON "PergerakanStok"("tanggal");
CREATE INDEX "PergerakanStok_alasan_idx" ON "PergerakanStok"("alasan");
CREATE INDEX "PergerakanStok_referensiTipe_referensiId_idx" ON "PergerakanStok"("referensiTipe", "referensiId");

ALTER TABLE "BarangMasuk"
  ADD CONSTRAINT "BarangMasuk_supplierId_fkey"
  FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "BarangMasuk"
  ADD CONSTRAINT "BarangMasuk_barangId_fkey"
  FOREIGN KEY ("barangId") REFERENCES "Barang"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "BarangMasuk"
  ADD CONSTRAINT "BarangMasuk_dicatatOlehId_fkey"
  FOREIGN KEY ("dicatatOlehId") REFERENCES "Pengguna"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PergerakanStok"
  ADD CONSTRAINT "PergerakanStok_barangId_fkey"
  FOREIGN KEY ("barangId") REFERENCES "Barang"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PergerakanStok"
  ADD CONSTRAINT "PergerakanStok_penggunaId_fkey"
  FOREIGN KEY ("penggunaId") REFERENCES "Pengguna"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
