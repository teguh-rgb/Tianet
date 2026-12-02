import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { hashPassword } from "../src/utils/password.js";

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} must be set before running the seed.`);
  }
  return value;
}

const databaseUrl = requiredEnv("DATABASE_URL");
const approverPassword = requiredEnv("SEED_APPROVER_PASSWORD");
const approverName = process.env.SEED_APPROVER_NAME?.trim() || "Approver";
const approverUsername = process.env.SEED_APPROVER_USERNAME?.trim() || "approver";
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});

const roles = [
  { kode: "APPROVER", nama: "Approver" },
  { kode: "ADMIN", nama: "Admin" },
  { kode: "KASIR", nama: "Kasir / Keuangan" },
  { kode: "TEKNISI", nama: "Teknisi" },
];
const categoryNames = ["Laptop", "Komponen", "Aksesori"];
const brandNames = ["ASUS", "Lenovo", "HP"];
const locationNames = ["Gudang Utama", "Etalase"];
const unitNames = ["unit", "meter"];

async function seedNames(
  upsert: (name: string) => Promise<unknown>,
  names: string[],
) {
  for (const name of names) {
    await upsert(name);
  }
}

async function main() {
  for (const role of roles) {
    await prisma.peran.upsert({
      where: { kode: role.kode },
      update: { nama: role.nama },
      create: role,
    });
  }
  await seedNames(
    (nama) => prisma.kategori.upsert({ where: { nama }, update: {}, create: { nama } }),
    categoryNames,
  );
  await seedNames(
    (nama) => prisma.merek.upsert({ where: { nama }, update: {}, create: { nama } }),
    brandNames,
  );
  await seedNames(
    (nama) => prisma.lokasi.upsert({ where: { nama }, update: {}, create: { nama } }),
    locationNames,
  );
  await seedNames(
    (nama) => prisma.satuan.upsert({ where: { nama }, update: {}, create: { nama } }),
    unitNames,
  );

  const approverRole = await prisma.peran.findUniqueOrThrow({
    where: { kode: "APPROVER" },
  });
  const passwordHash = await hashPassword(approverPassword);
  const approver = await prisma.pengguna.upsert({
    where: { username: approverUsername },
    update: { nama: approverName, aktif: true },
    create: {
      nama: approverName,
      username: approverUsername,
      kataSandiHash: passwordHash,
    },
  });

  await prisma.penggunaPeran.upsert({
    where: {
      penggunaId_peranId: {
        penggunaId: approver.id,
        peranId: approverRole.id,
      },
    },
    update: {},
    create: {
      penggunaId: approver.id,
      peranId: approverRole.id,
    },
  });
}

main()
  .then(() => {
    console.log("Sprint 1 seed completed.");
  })
  .catch((error: unknown) => {
    console.error("Sprint 1 seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
