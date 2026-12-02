ALTER TABLE "Peran" ADD COLUMN "kode" TEXT;

UPDATE "Peran"
SET "kode" = CASE
  WHEN "nama" = 'Approver' THEN 'APPROVER'
  WHEN "nama" = 'Admin' THEN 'ADMIN'
  WHEN "nama" IN ('Kasir/Keuangan', 'Kasir / Keuangan') THEN 'KASIR'
  WHEN "nama" = 'Teknisi' THEN 'TEKNISI'
  ELSE NULL
END;

UPDATE "Peran"
SET "nama" = 'Kasir / Keuangan'
WHERE "kode" = 'KASIR';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Peran" WHERE "kode" IS NULL) THEN
    RAISE EXCEPTION 'Cannot add role codes: an existing role name has no mapping.';
  END IF;
END
$$;

ALTER TABLE "Peran" ALTER COLUMN "kode" SET NOT NULL;
CREATE UNIQUE INDEX "Peran_kode_key" ON "Peran"("kode");
