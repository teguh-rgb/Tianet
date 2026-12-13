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
const demoAccountsEnabled =
  process.env.SEED_DEMO_ACCOUNTS !== "false"
  && process.env.NODE_ENV !== "production";
const demoPassword = process.env.SEED_DEMO_PASSWORD || "Tianet123!";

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

  if (demoAccountsEnabled) {
    const demoAccounts = [
      {
        nama: "Admin Uji",
        username: process.env.SEED_ADMIN_USERNAME || "admin",
        password: process.env.SEED_ADMIN_PASSWORD || demoPassword,
        kode: "ADMIN",
      },
      {
        nama: "Kasir Uji",
        username: process.env.SEED_KASIR_USERNAME || "kasir",
        password: process.env.SEED_KASIR_PASSWORD || demoPassword,
        kode: "KASIR",
      },
      {
        nama: "Teknisi Uji",
        username: process.env.SEED_TEKNISI_USERNAME || "teknisi",
        password: process.env.SEED_TEKNISI_PASSWORD || demoPassword,
        kode: "TEKNISI",
      },
    ];

    for (const account of demoAccounts) {
      const role = await prisma.peran.findUniqueOrThrow({
        where: { kode: account.kode },
      });
      const passwordHash = await hashPassword(account.password);
      const user = await prisma.pengguna.upsert({
        where: { username: account.username },
        update: {
          nama: account.nama,
          aktif: true,
          kataSandiHash: passwordHash,
        },
        create: {
          nama: account.nama,
          username: account.username,
          aktif: true,
          kataSandiHash: passwordHash,
        },
      });
      await prisma.penggunaPeran.upsert({
        where: {
          penggunaId_peranId: {
            penggunaId: user.id,
            peranId: role.id,
          },
        },
        update: {},
        create: {
          penggunaId: user.id,
          peranId: role.id,
        },
      });
    }
  }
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
