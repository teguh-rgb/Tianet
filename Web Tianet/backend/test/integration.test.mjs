import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { PrismaPg } from '@prisma/adapter-pg';
import app from '../src/app.js';
import { PrismaClient } from '../src/generated/prisma/client.ts';
import { createSessionToken } from '../src/utils/session.js';
import { assertTestDatabase } from '../scripts/integration-db-safety.mjs';

const roles = [
  { id: 'role-approver', kode: 'APPROVER', nama: 'Approver' },
  { id: 'role-admin', kode: 'ADMIN', nama: 'Admin' },
  { id: 'role-kasir', kode: 'KASIR', nama: 'Kasir / Keuangan' },
  { id: 'role-teknisi', kode: 'TEKNISI', nama: 'Teknisi' },
];
const testUsers = [
  { id: 'user-approver', nama: 'Approver Uji', username: 'approver-uji', peranId: 'role-approver' },
  { id: 'user-admin', nama: 'Admin Uji', username: 'admin-uji', peranId: 'role-admin' },
  { id: 'user-kasir', nama: 'Kasir Uji', username: 'kasir-uji', peranId: 'role-kasir' },
  { id: 'user-teknisi', nama: 'Teknisi Uji', username: 'teknisi-uji', peranId: 'role-teknisi' },
];

let prisma;

function session(userId = 'user-approver') {
  return { Cookie: `sesi=${createSessionToken(userId)}` };
}

async function addApprover(id, username) {
  await prisma.pengguna.create({
    data: {
      id,
      nama: username,
      username,
      kataSandiHash: 'not-used-for-cookie-authentication',
    },
  });
  await prisma.penggunaPeran.create({
    data: { penggunaId: id, peranId: 'role-approver' },
  });
}

beforeAll(async () => {
  assertTestDatabase(process.env.DATABASE_URL);
  prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  app.locals.prisma = prisma;
  await prisma.$connect();
});

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "RiwayatStatusServis", "Servis", "PengajuanHapus", "PergerakanStok", "BarangKeluar", "BarangMasuk", "Barang", "Kategori", "Merek", "Lokasi", "Satuan", "Supplier", "Pelanggan", "PenggunaPeran", "LogAktivitas", "Peran", "Pengguna" RESTART IDENTITY CASCADE',
  );
  await prisma.peran.createMany({ data: roles });
  await prisma.pengguna.createMany({
    data: testUsers.map(({ peranId, ...user }) => ({
      ...user,
      kataSandiHash: 'not-used-for-cookie-authentication',
    })),
  });
  await prisma.penggunaPeran.createMany({
    data: testUsers.map(({ id, peranId }) => ({ penggunaId: id, peranId })),
  });
});

afterAll(async () => {
  if (prisma) await prisma.$disconnect();
});

describe('endpoint pengguna dan log dengan PostgreSQL nyata', () => {
  it('menolak username ganda dengan HTTP 409', async () => {
    const response = await request(app)
      .post('/api/pengguna')
      .set(session())
      .send({
        nama: 'Nama Duplikat',
        username: 'teknisi-uji',
        kataSandi: 'FirstPassword12!',
        peran: ['TEKNISI'],
      });

    expect(response.status).toBe(409);
    expect(response.body).toHaveProperty('pesan');
    expect(await prisma.pengguna.count({ where: { username: 'teknisi-uji' } })).toBe(1);
  });

  it('menjaga peran lama ketika salah satu kode peran baru tidak valid', async () => {
    const response = await request(app)
      .patch('/api/pengguna/user-teknisi')
      .set(session())
      .send({ peran: ['ADMIN', 'KODE_TIDAK_VALID'] });

    expect(response.status).toBe(400);
    const user = await prisma.pengguna.findUnique({
      where: { id: 'user-teknisi' },
      include: { peran: { include: { peran: true } } },
    });
    expect(user.peran.map(({ peran }) => peran.kode)).toEqual(['TEKNISI']);
    expect(await prisma.logAktivitas.count()).toBe(0);
  });

  it('menggulung balik perubahan bersama baris log dan tidak mencatat kredensial', async () => {
    const created = await request(app)
      .post('/api/pengguna')
      .set(session())
      .send({
        nama: 'Akun Baru',
        username: 'akun-baru',
        kataSandi: 'InitialPassword12!',
        peran: ['TEKNISI'],
      });
    expect(created.status).toBe(201);

    await prisma.$executeRawUnsafe(
      `ALTER TABLE "LogAktivitas" ADD CONSTRAINT "integration_reject_user_update_log" CHECK ("aksi" <> 'UBAH_PENGGUNA')`,
    );
    try {
      const failedUpdate = await request(app)
        .patch(`/api/pengguna/${created.body.pengguna.id}`)
        .set(session())
        .send({ nama: 'Perubahan Harus Batal' });

      expect(failedUpdate.status).toBe(500);
      const unchanged = await prisma.pengguna.findUnique({
        where: { id: created.body.pengguna.id },
      });
      expect(unchanged.nama).toBe('Akun Baru');
      expect(await prisma.logAktivitas.count()).toBe(1);
    } finally {
      await prisma.$executeRawUnsafe(
        'ALTER TABLE "LogAktivitas" DROP CONSTRAINT "integration_reject_user_update_log"',
      );
    }

    const persistedLogs = await prisma.logAktivitas.findMany();
    expect(JSON.stringify(persistedLogs)).not.toMatch(/kataSandi(Hash)?/i);
  });

  it('melindungi Approver aktif terakhir, tetapi mengizinkan perubahan bila ada dua', async () => {
    const deactivateLast = await request(app)
      .patch('/api/pengguna/user-approver')
      .set(session())
      .send({ aktif: false });
    expect(deactivateLast.status).toBe(409);

    const removeLastRole = await request(app)
      .patch('/api/pengguna/user-approver')
      .set(session())
      .send({ peran: ['ADMIN'] });
    expect(removeLastRole.status).toBe(409);
    expect(await prisma.pengguna.findUnique({ where: { id: 'user-approver' } }))
      .toMatchObject({ aktif: true });
    expect(await prisma.penggunaPeran.findMany({ where: { penggunaId: 'user-approver' } }))
      .toHaveLength(1);

    await addApprover('user-approver-2', 'approver-kedua');
    const allowed = await request(app)
      .patch('/api/pengguna/user-approver')
      .set(session())
      .send({ aktif: false });

    expect(allowed.status).toBe(200);
    expect(await prisma.pengguna.count({
      where: { aktif: true, peran: { some: { peran: { kode: 'APPROVER' } } } },
    })).toBe(1);
  });

  it('tetap menyisakan Approver saat dua perubahan terjadi bersamaan', async () => {
    await addApprover('user-approver-2', 'approver-kedua');

    const responses = await Promise.all([
      request(app)
        .patch('/api/pengguna/user-approver')
        .set(session('user-approver'))
        .send({ aktif: false }),
      request(app)
        .patch('/api/pengguna/user-approver-2')
        .set(session('user-approver-2'))
        .send({ aktif: false }),
    ]);

    expect(responses.map(({ status }) => status).every((status) => [200, 401, 409].includes(status)))
      .toBe(true);
    expect(await prisma.pengguna.count({
      where: { aktif: true, peran: { some: { peran: { kode: 'APPROVER' } } } },
    })).toBe(1);
  });

  it('memfilter log dan menghitung total berdasarkan pengguna, entitas, tanggal, dan halaman', async () => {
    await prisma.logAktivitas.createMany({
      data: [
        {
          id: 'log-pengguna-10',
          waktu: new Date('2026-12-10T12:00:00.000Z'),
          penggunaId: 'user-approver',
          aksi: 'UBAH',
          entitas: 'Pengguna',
          entitasId: 'user-teknisi',
        },
        {
          id: 'log-pengguna-11-awal',
          waktu: new Date('2026-12-11T10:00:00.000Z'),
          penggunaId: 'user-approver',
          aksi: 'UBAH',
          entitas: 'Pengguna',
          entitasId: 'user-admin',
        },
        {
          id: 'log-pengguna-11-akhir',
          waktu: new Date('2026-12-11T12:00:00.000Z'),
          penggunaId: 'user-approver',
          aksi: 'UBAH',
          entitas: 'Pengguna',
          entitasId: 'user-kasir',
        },
        {
          id: 'log-entitas-lain',
          waktu: new Date('2026-12-11T13:00:00.000Z'),
          penggunaId: 'user-approver',
          aksi: 'UBAH',
          entitas: 'Barang',
          entitasId: 'barang-uji',
        },
        {
          id: 'log-pengguna-lain',
          waktu: new Date('2026-12-11T14:00:00.000Z'),
          penggunaId: 'user-admin',
          aksi: 'UBAH',
          entitas: 'Pengguna',
          entitasId: 'user-kasir',
        },
      ],
    });

    const response = await request(app)
      .get('/api/log?penggunaId=user-approver&entitas=Pengguna&tanggalMulai=2026-12-10&tanggalAkhir=2026-12-11&page=2&limit=1')
      .set(session());

    expect(response.status).toBe(200);
    expect(response.body.log.map(({ id }) => id)).toEqual(['log-pengguna-11-awal']);
    expect(response.body.paginasi).toEqual({
      halaman: 2,
      batas: 1,
      total: 3,
      totalHalaman: 3,
    });
  });

  it('langsung menolak cookie lama setelah akun dinonaktifkan', async () => {
    const oldSession = session('user-teknisi');
    const before = await request(app).get('/api/auth/me').set(oldSession);
    expect(before.status).toBe(200);

    await prisma.pengguna.update({
      where: { id: 'user-teknisi' },
      data: { aktif: false },
    });
    const after = await request(app).get('/api/auth/me').set(oldSession);

    expect(after.status).toBe(401);
  });
});

describe('endpoint data barang dan pengajuan hapus dengan PostgreSQL nyata', () => {
  beforeEach(async () => {
    await prisma.kategori.createMany({
      data: [
        { id: 'kat-laptop', nama: 'Laptop', aktif: true },
        { id: 'kat-komponen', nama: 'Komponen', aktif: true },
      ],
    });
    await prisma.merek.createMany({
      data: [
        { id: 'mrk-asus', nama: 'ASUS', aktif: true },
        { id: 'mrk-lenovo', nama: 'Lenovo', aktif: true },
      ],
    });
    await prisma.satuan.createMany({
      data: [
        { id: 'sat-unit', nama: 'unit', aktif: true },
        { id: 'sat-meter', nama: 'meter', aktif: true },
      ],
    });
    await prisma.lokasi.createMany({
      data: [
        { id: 'lok-gudang', nama: 'Gudang Utama', aktif: true },
        { id: 'lok-etalase', nama: 'Etalase', aktif: true },
      ],
    });
    await prisma.supplier.create({
      data: { id: 'sup-utama', nama: 'Supplier Utama', kontak: '08123456789' },
    });
  });

  it('menyimpan CRUD barang dengan presisi Decimal, filter pencarian, dan log perubahan', async () => {
    const createRes = await request(app)
      .post('/api/barang')
      .set(session('user-admin'))
      .send({
        kategoriId: 'kat-laptop',
        merekId: 'mrk-asus',
        satuanId: 'sat-unit',
        lokasiId: 'lok-gudang',
        seri: 'ASUS VivoBook Pro 14',
        kondisi: 'BARU',
        spesifikasi: 'OLED 16GB',
        hargaModal: 10500000.5,
        hargaJual: 12999000.75,
        stok: 3.25,
        garansiBulan: 24,
        stokMinimum: 1.5,
      });

    expect(createRes.status).toBe(201);
    const barangId = createRes.body.barang.id;
    expect(createRes.body.barang.stok).toBe('3.25');
    expect(createRes.body.barang.statusAktif).toEqual({ kode: 'AKTIF', label: 'Aktif' });

    const updateRes = await request(app)
      .put(`/api/barang/${barangId}`)
      .set(session('user-admin'))
      .send({ hargaJual: 13250000, status: 'PROMO' });
    expect(updateRes.status).toBe(200);

    const searchRes = await request(app)
      .get('/api/barang?search=VivoBook&kategori=Laptop&aktif=true')
      .set(session('user-teknisi'));
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.barang).toHaveLength(1);
    expect(searchRes.body.barang[0]).not.toHaveProperty('hargaModal');
    expect(searchRes.body.barang[0].statusAktif).toEqual({ kode: 'AKTIF', label: 'Aktif' });

    const logRes = await request(app)
      .get(`/api/barang/${barangId}/log`)
      .set(session('user-approver'));
    expect(logRes.status).toBe(200);
    expect(logRes.body.log.map((l) => l.aksi)).toEqual(['UBAH_BARANG', 'TAMBAH_BARANG']);
    expect(logRes.body.log[0].dataSebelum.hargaJual).toBe('12999000.75');
    expect(logRes.body.log[0].dataSesudah.hargaJual).toBe('13250000');
  });

  it('menolak duplikat create/update tanpa menolak identitas record itu sendiri', async () => {
    const first = await prisma.barang.create({
      data: {
        kategoriId: 'kat-laptop',
        merekId: 'mrk-asus',
        satuanId: 'sat-unit',
        lokasiId: 'lok-gudang',
        seri: 'Router TP-Link AX10',
        kondisi: 'BARU',
        status: 'TERSEDIA',
        hargaJual: 500000,
      },
    });
    const second = await prisma.barang.create({
      data: {
        kategoriId: 'kat-komponen',
        merekId: 'mrk-lenovo',
        satuanId: 'sat-unit',
        lokasiId: 'lok-gudang',
        seri: 'Kabel LAN 5 m',
        kondisi: 'BARU',
        status: 'TERSEDIA',
        hargaJual: 30000,
      },
    });

    const duplicateCreate = await request(app)
      .post('/api/barang')
      .set(session('user-admin'))
      .send({
        kategoriId: first.kategoriId,
        merekId: first.merekId,
        satuanId: 'sat-unit',
        lokasiId: 'lok-gudang',
        seri: '  router   tp-link ax10 ',
        kondisi: 'BARU',
        hargaJual: 550000,
      });
    expect(duplicateCreate.status).toBe(409);
    expect(duplicateCreate.body.pesan).toContain('Barang aktif');

    const duplicateUpdate = await request(app)
      .put(`/api/barang/${second.id}`)
      .set(session('user-admin'))
      .send({
        kategoriId: first.kategoriId,
        merekId: first.merekId,
        seri: 'ROUTER TP-LINK AX10',
      });
    expect(duplicateUpdate.status).toBe(409);

    const sameIdentityUpdate = await request(app)
      .patch(`/api/barang/${first.id}`)
      .set(session('user-admin'))
      .send({ seri: ' router   TP-Link AX10 ' });
    expect(sameIdentityUpdate.status).toBe(200);
  });

  it('menyediakan metadata status, filter aktif kompatibel, sort allowlist, dan paginasi terbatas', async () => {
    await prisma.barang.createMany({
      data: [
        {
          id: 'barang-router-aktif',
          kategoriId: 'kat-laptop',
          merekId: 'mrk-asus',
          satuanId: 'sat-unit',
          lokasiId: 'lok-gudang',
          seri: 'Router AC1200',
          kondisi: 'BARU',
          status: 'TERSEDIA',
          hargaJual: 599000,
          stok: 5,
          aktif: true,
        },
        {
          id: 'barang-switch-nonaktif',
          kategoriId: 'kat-komponen',
          merekId: 'mrk-lenovo',
          satuanId: 'sat-unit',
          lokasiId: 'lok-etalase',
          seri: 'Switch 8-Port',
          kondisi: 'SECOND',
          status: 'PROMO',
          hargaJual: 319000,
          stok: 0,
          aktif: false,
        },
      ],
    });

    const aktif = await request(app)
      .get('/api/barang?status=aktif')
      .set(session('user-kasir'));
    expect(aktif.status).toBe(200);
    expect(aktif.body.barang.map((barang) => barang.id)).toEqual(['barang-router-aktif']);
    expect(aktif.body.barang[0].statusAktif).toEqual({ kode: 'AKTIF', label: 'Aktif' });

    const nonaktif = await request(app)
      .get('/api/barang?status=nonaktif')
      .set(session('user-teknisi'));
    expect(nonaktif.status).toBe(200);
    expect(nonaktif.body.barang[0].statusAktif).toEqual({ kode: 'NONAKTIF', label: 'Nonaktif' });
    expect(nonaktif.body.barang[0]).not.toHaveProperty('hargaModal');

    const semua = await request(app)
      .get('/api/barang?status=semua&sortBy=seri&sortOrder=asc&limit=100')
      .set(session('user-admin'));
    expect(semua.status).toBe(200);
    expect(semua.body.barang.map((barang) => barang.seri))
      .toEqual(['Router AC1200', 'Switch 8-Port']);
    expect(semua.body.paginasi.batas).toBe(100);

    const businessStatus = await request(app)
      .get('/api/barang?status=semua&statusBarang=TERSEDIA')
      .set(session('user-admin'));
    expect(businessStatus.body.barang.map((barang) => barang.id))
      .toEqual(['barang-router-aktif']);

    const legacyAktif = await request(app)
      .get('/api/barang?aktif=false')
      .set(session('user-admin'));
    expect(legacyAktif.body.barang.map((barang) => barang.id)).toEqual(['barang-switch-nonaktif']);

    const legacyBusinessStatus = await request(app)
      .get('/api/barang?status=TERSEDIA&aktif=true')
      .set(session('user-admin'));
    expect(legacyBusinessStatus.body.barang.map((barang) => barang.id))
      .toEqual(['barang-router-aktif']);

    for (const query of [
      'status=tidak-valid',
      'sortBy=hargaModal',
      'sortBy=hargaBeli',
      'hargaModal=1000',
      'sortOrder=sideways',
      'limit=101',
    ]) {
      const invalid = await request(app)
        .get(`/api/barang?${query}`)
        .set(session('user-kasir'));
      expect(invalid.status, query).toBe(400);
    }

    const detail = await request(app)
      .get('/api/barang/barang-router-aktif')
      .set(session('user-teknisi'));
    expect(detail.body.barang.statusAktif).toEqual({ kode: 'AKTIF', label: 'Aktif' });
  });

  it('mengimpor baris valid dalam transaksi dan melaporkan baris gagal serta judul kelompok', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Data Barang');
    sheet.addRows([
      ['Kategori', 'Merek', 'Seri', 'Kondisi', 'Satuan', 'Lokasi', 'Status', 'Spesifikasi', 'Harga Modal', 'Harga Jual', 'Stok', 'Garansi (Bulan)', 'Stok Minimum'],
      ['LAPTOP'],
      ['Laptop', 'Lenovo', 'ThinkPad X1 Carbon', 'SECOND', 'unit', 'Etalase', 'TERSEDIA', 'i7 16GB', 7000000, 9500000, 2, 3, 1],
      ['TidakAda', 'Lenovo', 'Barang Bermasalah', 'BARU', 'unit', 'Etalase', '', '', 1000, 2000, 1, 0, 0],
    ]);
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

    const importRes = await request(app)
      .post('/api/barang/impor')
      .set(session('user-admin'))
      .attach('file', buffer, 'impor.xlsx');

    expect(importRes.status).toBe(200);
    expect(importRes.body.ringkasan).toEqual({
      totalBarisDiproses: 2,
      berhasil: 1,
      gagal: 1,
      judulKelompok: 1,
    });
    expect(importRes.body.barisJudulKelompok).toEqual([{ baris: 2, judul: 'LAPTOP' }]);
    expect(importRes.body.barisGagal).toHaveLength(1);
    expect(importRes.body.barangBerhasil[0].statusAktif)
      .toEqual({ kode: 'AKTIF', label: 'Aktif' });
    expect(await prisma.barang.count()).toBe(1);
  });

  it('melaporkan duplikat database dan file sebagai error per baris sambil mengimpor baris lain', async () => {
    await prisma.barang.create({
      data: {
        id: 'barang-router-existing',
        kategoriId: 'kat-laptop',
        merekId: 'mrk-asus',
        satuanId: 'sat-unit',
        lokasiId: 'lok-gudang',
        seri: 'Router Wi-Fi AC1200',
        kondisi: 'BARU',
        status: 'TERSEDIA',
        hargaJual: 599000,
        stok: 4,
        aktif: true,
      },
    });

    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet('Data Barang').addRows([
      ['Kategori', 'Merek', 'Seri', 'Kondisi', 'Satuan', 'Lokasi', 'Harga Jual'],
      ['Laptop', 'ASUS', ' router   wi-fi ac1200 ', 'BARU', 'unit', 'Gudang Utama', 600000],
      ['Komponen', 'Lenovo', 'Kabel LAN CAT6 10 m', 'BARU', 'meter', 'Etalase', 69000],
      ['Komponen', 'Lenovo', ' KABEL LAN CAT6 10 M ', 'BARU', 'meter', 'Etalase', 70000],
    ]);

    const response = await request(app)
      .post('/api/barang/impor')
      .set(session('user-admin'))
      .attach('file', Buffer.from(await workbook.xlsx.writeBuffer()), 'duplikat.xlsx');

    expect(response.status).toBe(200);
    expect(response.body.ringkasan).toEqual({
      totalBarisDiproses: 3,
      berhasil: 1,
      gagal: 2,
      judulKelompok: 0,
    });
    expect(response.body.barisGagal.map((row) => row.baris)).toEqual([2, 4]);
    expect(response.body.barisGagal.every((row) => row.alasan.includes('Barang aktif'))).toBe(true);
    expect(await prisma.barang.count({ where: { aktif: true } })).toBe(2);
  });

  it('menjalankan pengajuan hapus dengan batas RBAC Approver dan soft delete saat terbentur Restrict', async () => {
    const b1 = await prisma.barang.create({
      data: {
        kategoriId: 'kat-komponen',
        merekId: 'mrk-asus',
        satuanId: 'sat-unit',
        lokasiId: 'lok-gudang',
        seri: 'SSD NVMe 1TB',
        kondisi: 'BARU',
        status: 'TERSEDIA',
        hargaModal: 900000,
        hargaJual: 1200000,
        stok: 5,
      },
    });
    await prisma.barangMasuk.create({
      data: {
        supplierId: 'sup-utama',
        barangId: b1.id,
        dicatatOlehId: 'user-admin',
        tanggal: new Date('2026-12-15T00:00:00.000Z'),
        noFakturSupplier: 'INV-001',
        jumlah: 5,
        hargaModal: 900000,
      },
    });

    const reqRes = await request(app)
      .post(`/api/barang/${b1.id}/pengajuan-hapus`)
      .set(session('user-admin'))
      .send({ alasan: 'Produk dihentikan supplier' });
    expect(reqRes.status).toBe(201);
    const pengajuanId = reqRes.body.pengajuan.id;

    const adminApprove = await request(app)
      .patch(`/api/barang/pengajuan-hapus/${pengajuanId}`)
      .set(session('user-admin'))
      .send({ status: 'DISETUJUI' });
    expect(adminApprove.status).toBe(403);

    const approverApprove = await request(app)
      .patch(`/api/barang/pengajuan-hapus/${pengajuanId}`)
      .set(session('user-approver'))
      .send({ status: 'DISETUJUI' });
    expect(approverApprove.status).toBe(200);
    expect(approverApprove.body.tindakanBarang).toBe('SOFT_DELETE');
    expect(approverApprove.body.barang.aktif).toBe(false);

    const dbBarang = await prisma.barang.findUnique({ where: { id: b1.id } });
    expect(dbBarang.aktif).toBe(false);

    const logsRes = await request(app)
      .get(`/api/barang/${b1.id}/log`)
      .set(session('user-approver'));
    expect(logsRes.status).toBe(200);
    expect(logsRes.body.log.map((l) => l.aksi)).toEqual([
      'NONAKTIFKAN_BARANG',
      'PENGAJUAN_HAPUS_BARANG',
    ]);
  });

  it('menolak self-approval sekalipun pengguna memegang role ADMIN dan APPROVER', async () => {
    await prisma.penggunaPeran.create({
      data: { penggunaId: 'user-admin', peranId: 'role-approver' },
    });
    const barang = await prisma.barang.create({
      data: {
        id: 'barang-self-approval',
        kategoriId: 'kat-komponen',
        merekId: 'mrk-asus',
        satuanId: 'sat-unit',
        lokasiId: 'lok-gudang',
        seri: 'Switch untuk self approval',
        kondisi: 'BARU',
        status: 'TERSEDIA',
        hargaJual: 250000,
        stok: 1,
      },
    });

    const submitted = await request(app)
      .post(`/api/barang/${barang.id}/pengajuan-hapus`)
      .set(session('user-admin'))
      .send({ alasan: 'Uji pemisahan tugas' });
    expect(submitted.status).toBe(201);

    for (const status of ['DISETUJUI', 'DITOLAK']) {
      const selfReview = await request(app)
        .patch(`/api/barang/pengajuan-hapus/${submitted.body.pengajuan.id}`)
        .set(session('user-admin'))
        .send({ status });
      expect(selfReview.status).toBe(403);
      expect(selfReview.body.pesan).toContain('sendiri');
    }
    expect(await prisma.pengajuanHapus.findUnique({
      where: { id: submitted.body.pengajuan.id },
    })).toMatchObject({ status: 'MENUNGGU', penyetujuId: null });
  });

  it('mencegah pengajuan hapus ganda dan double-process saat request datang bersamaan', async () => {
    const barang = await prisma.barang.create({
      data: {
        kategoriId: 'kat-komponen',
        merekId: 'mrk-asus',
        satuanId: 'sat-unit',
        lokasiId: 'lok-gudang',
        seri: 'RAM DDR5 16GB',
        kondisi: 'BARU',
        status: 'TERSEDIA',
        hargaJual: 750000,
        stok: 2,
      },
    });

    const pengajuanResults = await Promise.all([
      request(app)
        .post(`/api/barang/${barang.id}/pengajuan-hapus`)
        .set(session('user-admin'))
        .send({ alasan: 'Barang tidak lagi dijual' }),
      request(app)
        .post(`/api/barang/${barang.id}/pengajuan-hapus`)
        .set(session('user-admin'))
        .send({ alasan: 'Barang tidak lagi dijual' }),
    ]);

    expect(pengajuanResults.map((result) => result.status).sort()).toEqual([201, 409]);
    const pengajuanId = pengajuanResults.find((result) => result.status === 201).body.pengajuan.id;

    const reviewResults = await Promise.all([
      request(app)
        .patch(`/api/barang/pengajuan-hapus/${pengajuanId}`)
        .set(session('user-approver'))
        .send({ status: 'DISETUJUI' }),
      request(app)
        .patch(`/api/barang/pengajuan-hapus/${pengajuanId}`)
        .set(session('user-approver'))
        .send({ status: 'DITOLAK' }),
    ]);

    expect(reviewResults.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(await prisma.pengajuanHapus.count({
      where: { entitasId: barang.id, status: 'MENUNGGU' },
    })).toBe(0);
    expect(await prisma.logAktivitas.count({
      where: { entitas: 'Barang', entitasId: barang.id },
    })).toBe(2);
  });
});

describe('endpoint stok dan supplier dengan PostgreSQL nyata', () => {
  let barangAktif;
  let barangNonaktif;

  beforeEach(async () => {
    await prisma.kategori.create({ data: { id: 'kat-stok', nama: 'Komponen Stok', aktif: true } });
    await prisma.merek.create({ data: { id: 'mrk-stok', nama: 'Merek Stok', aktif: true } });
    await prisma.satuan.create({ data: { id: 'sat-meter', nama: 'meter', aktif: true } });
    await prisma.lokasi.create({ data: { id: 'lok-gudang', nama: 'Gudang Utama', aktif: true } });
    await prisma.supplier.create({
      data: { id: 'sup-stok', nama: 'PT Supplier Stok', kontak: '08123456789' },
    });
    barangAktif = await prisma.barang.create({
      data: {
        id: 'barang-stok-aktif',
        kategoriId: 'kat-stok',
        merekId: 'mrk-stok',
        satuanId: 'sat-meter',
        lokasiId: 'lok-gudang',
        seri: 'Kabel LAN Cat 6',
        kondisi: 'BARU',
        status: 'TERSEDIA',
        hargaModal: 5000,
        hargaJual: 8000,
        stok: 4,
        aktif: true,
      },
    });
    barangNonaktif = await prisma.barang.create({
      data: {
        id: 'barang-stok-nonaktif',
        kategoriId: 'kat-stok',
        merekId: 'mrk-stok',
        satuanId: 'sat-meter',
        lokasiId: 'lok-gudang',
        seri: 'Kabel Lama Nonaktif',
        kondisi: 'SECOND',
        status: 'NONAKTIF',
        hargaModal: 3000,
        hargaJual: 5000,
        stok: 10,
        aktif: false,
      },
    });
  });

  it('menegakkan 401 dan 403 pada endpoint stok dan supplier', async () => {
    expect((await request(app).post('/api/stok/barang-masuk').send({})).status).toBe(401);
    expect((await request(app).post('/api/stok/barang-keluar').send({})).status).toBe(401);
    expect((await request(app).get('/api/stok/pergerakan')).status).toBe(401);
    expect((await request(app).get('/api/supplier')).status).toBe(401);

    expect((await request(app)
      .post('/api/stok/barang-masuk')
      .set(session('user-approver'))
      .send({
        supplierId: 'sup-stok',
        barangId: barangAktif.id,
        tanggal: '2026-12-20',
        noFakturSupplier: 'INV-403',
        jumlah: 1,
        hargaModal: 5000,
      })).status).toBe(403);

    expect((await request(app)
      .post('/api/stok/barang-keluar')
      .set(session('user-kasir'))
      .send({
        barangId: barangAktif.id,
        tanggal: '2026-12-20',
        jumlah: 1,
        alasan: 'RUSAK',
      })).status).toBe(403);

    expect((await request(app)
      .get('/api/stok/pergerakan')
      .set(session('user-teknisi'))).status).toBe(403);

    expect((await request(app)
      .get('/api/stok/pergerakan')
      .set(session('user-approver'))).status).toBe(200);

    expect((await request(app)
      .post('/api/supplier')
      .set(session('user-approver'))
      .send({ nama: 'Supplier Ditolak', kontak: '0811' })).status).toBe(403);
  });

  it('mencatat barang masuk/keluar desimal 3 digit secara atomik dan menolak barang nonaktif serta >3 desimal', async () => {
    const masukRes = await request(app)
      .post('/api/stok/barang-masuk')
      .set(session('user-admin'))
      .send({
        supplierId: 'sup-stok',
        barangId: barangAktif.id,
        tanggal: '2026-12-20',
        noFakturSupplier: 'INV-2026-001',
        jumlah: 1.234,
        hargaModal: 5500.25,
      });
    expect(masukRes.status).toBe(201);
    expect(masukRes.body.barang.stok).toBe('5.234');
    expect(masukRes.body.barang.hargaModal).toBe('5500.25');

    const keluarRes = await request(app)
      .post('/api/stok/barang-keluar')
      .set(session('user-admin'))
      .send({
        barangId: barangAktif.id,
        tanggal: '2026-12-21',
        jumlah: 0.234,
        alasan: 'DIPAKAI_INTERNAL',
        keterangan: 'Kebutuhan crimping kabel lab',
      });
    expect(keluarRes.status).toBe(201);
    expect(keluarRes.body.barang.stok).toBe('5');
    expect(keluarRes.body.barangKeluar).toMatchObject({
      barangId: barangAktif.id,
      alasan: 'DIPAKAI_INTERNAL',
      keterangan: 'Kebutuhan crimping kabel lab',
    });
    expect(keluarRes.body.pergerakanStok.referensiTipe).toBe('BARANG_KELUAR');
    expect(keluarRes.body.pergerakanStok.referensiId).toBe(keluarRes.body.barangKeluar.id);

    const dbKeluar = await prisma.barangKeluar.findUnique({
      where: { id: keluarRes.body.barangKeluar.id },
    });
    expect(dbKeluar).not.toBeNull();
    expect(dbKeluar.keterangan).toBe('Kebutuhan crimping kabel lab');

    const tooManyDecimals = await request(app)
      .post('/api/stok/barang-keluar')
      .set(session('user-admin'))
      .send({
        barangId: barangAktif.id,
        tanggal: '2026-12-21',
        jumlah: 0.1234,
        alasan: 'RUSAK',
      });
    expect(tooManyDecimals.status).toBe(400);

    const inactiveMasuk = await request(app)
      .post('/api/stok/barang-masuk')
      .set(session('user-admin'))
      .send({
        supplierId: 'sup-stok',
        barangId: barangNonaktif.id,
        tanggal: '2026-12-21',
        noFakturSupplier: 'INV-NONAKTIF',
        jumlah: 1,
        hargaModal: 3000,
      });
    expect(inactiveMasuk.status).toBe(409);

    const inactiveKeluar = await request(app)
      .post('/api/stok/barang-keluar')
      .set(session('user-admin'))
      .send({
        barangId: barangNonaktif.id,
        tanggal: '2026-12-21',
        jumlah: 1,
        alasan: 'RUSAK',
      });
    expect(inactiveKeluar.status).toBe(409);

    const insufficient = await request(app)
      .post('/api/stok/barang-keluar')
      .set(session('user-admin'))
      .send({
        barangId: barangAktif.id,
        tanggal: '2026-12-21',
        jumlah: 5.001,
        alasan: 'RUSAK',
      });
    expect(insufficient.status).toBe(409);
    expect(insufficient.body.pesan).toContain('Sisa stok: 5');

    const dbBarang = await prisma.barang.findUnique({ where: { id: barangAktif.id } });
    expect(String(dbBarang.stok)).toBe('5');
  });

  it('mencegah stok minus saat dua request barang keluar datang bersamaan', async () => {
    const results = await Promise.all([
      request(app)
        .post('/api/stok/barang-keluar')
        .set(session('user-admin'))
        .send({
          barangId: barangAktif.id,
          tanggal: '2026-12-22',
          jumlah: 3,
          alasan: 'DIPAKAI_INTERNAL',
        }),
      request(app)
        .post('/api/stok/barang-keluar')
        .set(session('user-admin'))
        .send({
          barangId: barangAktif.id,
          tanggal: '2026-12-22',
          jumlah: 3,
          alasan: 'RUSAK',
        }),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);

    const dbBarang = await prisma.barang.findUnique({ where: { id: barangAktif.id } });
    expect(String(dbBarang.stok)).toBe('1');
    expect(await prisma.pergerakanStok.count({ where: { barangId: barangAktif.id } })).toBe(1);
    expect(await prisma.logAktivitas.count({
      where: { entitas: 'Barang', entitasId: barangAktif.id, aksi: 'BARANG_KELUAR' },
    })).toBe(1);
  });

  it('menggulung balik stok barang masuk jika pencatatan log aktivitas gagal', async () => {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "LogAktivitas" ADD CONSTRAINT "integration_reject_barang_masuk_log" CHECK ("aksi" <> 'BARANG_MASUK')`,
    );
    try {
      const failed = await request(app)
        .post('/api/stok/barang-masuk')
        .set(session('user-admin'))
        .send({
          supplierId: 'sup-stok',
          barangId: barangAktif.id,
          tanggal: '2026-12-22',
          noFakturSupplier: 'INV-ROLLBACK',
          jumlah: 5,
          hargaModal: 9999,
        });
      expect(failed.status).toBe(500);

      const dbBarang = await prisma.barang.findUnique({ where: { id: barangAktif.id } });
      expect(String(dbBarang.stok)).toBe('4');
      expect(String(dbBarang.hargaModal)).toBe('5000');
      expect(await prisma.barangMasuk.count()).toBe(0);
      expect(await prisma.pergerakanStok.count()).toBe(0);
    } finally {
      await prisma.$executeRawUnsafe(
        'ALTER TABLE "LogAktivitas" DROP CONSTRAINT "integration_reject_barang_masuk_log"',
      );
    }
  });

  it('menjalankan CRUD supplier dengan validasi duplikat bersamaan dan log aktivitas', async () => {
    const createResults = await Promise.all([
      request(app)
        .post('/api/supplier')
        .set(session('user-admin'))
        .send({ nama: 'CV Mitra Baru', kontak: '081200001111' }),
      request(app)
        .post('/api/supplier')
        .set(session('user-admin'))
        .send({ nama: 'cv mitra baru', kontak: '081299998888' }),
    ]);

    expect(createResults.map((r) => r.status).sort()).toEqual([201, 409]);
    const createdSupplier = createResults.find((r) => r.status === 201).body.supplier;

    const listRes = await request(app)
      .get('/api/supplier?search=mitra')
      .set(session('user-approver'));
    expect(listRes.status).toBe(200);
    expect(listRes.body.supplier.map((s) => s.id)).toEqual([createdSupplier.id]);

    const detailRes = await request(app)
      .get(`/api/supplier/${createdSupplier.id}`)
      .set(session('user-admin'));
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.supplier.nama).toBe('CV Mitra Baru');

    const updateRes = await request(app)
      .patch(`/api/supplier/${createdSupplier.id}`)
      .set(session('user-admin'))
      .send({ nama: 'CV Mitra Sejahtera', kontak: '' });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.supplier).toMatchObject({
      nama: 'CV Mitra Sejahtera',
      kontak: '',
    });

    const duplicateUpdate = await request(app)
      .patch(`/api/supplier/${createdSupplier.id}`)
      .set(session('user-admin'))
      .send({ nama: 'pt supplier stok' });
    expect(duplicateUpdate.status).toBe(409);

    const logs = await prisma.logAktivitas.findMany({
      where: { entitas: 'Supplier', entitasId: createdSupplier.id },
      orderBy: { waktu: 'asc' },
    });
    expect(logs.map((l) => l.aksi)).toEqual(['TAMBAH_SUPPLIER', 'UBAH_SUPPLIER']);
  });

  it('menerima alasan GARANSI, menolak faktur duplikat per supplier, dan menolak tanggal masa depan WIB', async () => {
    await prisma.supplier.create({
      data: { id: 'sup-stok-2', nama: 'PT Supplier Kedua', kontak: '0899' },
    });

    const garansiRes = await request(app)
      .post('/api/stok/barang-keluar')
      .set(session('user-admin'))
      .send({
        barangId: barangAktif.id,
        tanggal: '2026-12-22',
        jumlah: 1,
        alasan: 'GARANSI',
        keterangan: 'Penggantian unit rusak garansi',
      });
    expect(garansiRes.status).toBe(201);
    expect(garansiRes.body.barangKeluar.alasan).toBe('GARANSI');
    expect(garansiRes.body.pergerakanStok.referensiId).toBe(garansiRes.body.barangKeluar.id);

    const firstInvoice = await request(app)
      .post('/api/stok/barang-masuk')
      .set(session('user-admin'))
      .send({
        supplierId: 'sup-stok',
        barangId: barangAktif.id,
        tanggal: '2026-12-20',
        noFakturSupplier: 'INV-UNIK-001',
        jumlah: 2,
        hargaModal: 6000,
      });
    expect(firstInvoice.status).toBe(201);

    const duplicateSameSupplier = await request(app)
      .post('/api/stok/barang-masuk')
      .set(session('user-admin'))
      .send({
        supplierId: 'sup-stok',
        barangId: barangAktif.id,
        tanggal: '2026-12-21',
        noFakturSupplier: 'INV-UNIK-001',
        jumlah: 1,
        hargaModal: 6500,
      });
    expect(duplicateSameSupplier.status).toBe(409);

    const sameNumberOtherSupplier = await request(app)
      .post('/api/stok/barang-masuk')
      .set(session('user-admin'))
      .send({
        supplierId: 'sup-stok-2',
        barangId: barangAktif.id,
        tanggal: '2026-12-21',
        noFakturSupplier: 'INV-UNIK-001',
        jumlah: 1,
        hargaModal: 7000,
      });
    expect(sameNumberOtherSupplier.status).toBe(201);

    const todayWib = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const tomorrow = new Date(`${todayWib}T00:00:00.000Z`);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);

    const futureRes = await request(app)
      .post('/api/stok/barang-masuk')
      .set(session('user-admin'))
      .send({
        supplierId: 'sup-stok',
        barangId: barangAktif.id,
        tanggal: tomorrow.toISOString().slice(0, 10),
        noFakturSupplier: 'INV-FUTURE',
        jumlah: 1,
        hargaModal: 6500,
      });
    expect(futureRes.status).toBe(400);
  });

  it('menjaga hargaModal terbaru saat faktur bertanggal lama masuk', async () => {
    const newer = await request(app)
      .post('/api/stok/barang-masuk')
      .set(session('user-admin'))
      .send({
        supplierId: 'sup-stok',
        barangId: barangAktif.id,
        tanggal: '2026-12-20',
        noFakturSupplier: 'INV-BARU',
        jumlah: 2,
        hargaModal: 9000,
      });
    expect(newer.status).toBe(201);
    expect(newer.body.barang.hargaModal).toBe('9000');

    const older = await request(app)
      .post('/api/stok/barang-masuk')
      .set(session('user-admin'))
      .send({
        supplierId: 'sup-stok',
        barangId: barangAktif.id,
        tanggal: '2026-12-10',
        noFakturSupplier: 'INV-LAMA',
        jumlah: 3,
        hargaModal: 4000,
      });
    expect(older.status).toBe(201);
    expect(older.body.barang.stok).toBe('9');
    expect(older.body.barang.hargaModal).toBe('9000');
    expect(older.body.barangMasuk.hargaModal).toBe('4000');
  });

  it('memblokir transaksi stok untuk barang dengan pengajuan hapus MENUNGGU dan menyembunyikan hargaModal multi-role TEKNISI', async () => {
    await prisma.penggunaPeran.create({
      data: { penggunaId: 'user-admin', peranId: 'role-teknisi' },
    });

    const masukMultiRole = await request(app)
      .post('/api/stok/barang-masuk')
      .set(session('user-admin'))
      .send({
        supplierId: 'sup-stok',
        barangId: barangAktif.id,
        tanggal: '2026-12-20',
        noFakturSupplier: 'INV-MULTI-ROLE',
        jumlah: 1,
        hargaModal: 7500,
      });
    expect(masukMultiRole.status).toBe(201);
    expect(masukMultiRole.body.barang).not.toHaveProperty('hargaModal');
    expect(masukMultiRole.body.barangMasuk).not.toHaveProperty('hargaModal');

    await prisma.pengajuanHapus.create({
      data: {
        pengajuId: 'user-admin',
        entitas: 'Barang',
        entitasId: barangAktif.id,
        dataDihapus: { id: barangAktif.id, seri: barangAktif.seri },
        alasan: 'Akan dihapus',
        status: 'MENUNGGU',
      },
    });

    const blockedMasuk = await request(app)
      .post('/api/stok/barang-masuk')
      .set(session('user-admin'))
      .send({
        supplierId: 'sup-stok',
        barangId: barangAktif.id,
        tanggal: '2026-12-21',
        noFakturSupplier: 'INV-BLOCKED',
        jumlah: 1,
        hargaModal: 8000,
      });
    expect(blockedMasuk.status).toBe(409);

    const blockedKeluar = await request(app)
      .post('/api/stok/barang-keluar')
      .set(session('user-admin'))
      .send({
        barangId: barangAktif.id,
        tanggal: '2026-12-21',
        jumlah: 1,
        alasan: 'RUSAK',
      });
    expect(blockedKeluar.status).toBe(409);
  });
});

describe('endpoint pelanggan dan penerimaan unit servis dengan PostgreSQL nyata', () => {
  it('menjalankan CRUD pelanggan, normalisasi & duplikat noWa bersamaan, soft-delete, dan log aktivitas', async () => {
    const createResults = await Promise.all([
      request(app)
        .post('/api/pelanggan')
        .set(session('user-kasir'))
        .send({ nama: 'Budi Santoso', noWa: '+62 812-3456-7890', alamat: 'Jl. Dago 1' }),
      request(app)
        .post('/api/pelanggan')
        .set(session('user-admin'))
        .send({ nama: 'Budi Duplikat', noWa: '081234567890', alamat: 'Jl. Dago 2' }),
    ]);

    expect(createResults.map((r) => r.status).sort()).toEqual([201, 409]);
    const pelanggan = createResults.find((r) => r.status === 201).body.pelanggan;
    expect(pelanggan.noWa).toBe('081234567890');
    expect(pelanggan.aktif).toBe(true);

    const listRes = await request(app)
      .get('/api/pelanggan?search=Dago&page=1&limit=10')
      .set(session('user-teknisi'));
    expect(listRes.status).toBe(200);
    expect(listRes.body.pelanggan.map((p) => p.id)).toEqual([pelanggan.id]);

    const updateRes = await request(app)
      .patch(`/api/pelanggan/${pelanggan.id}`)
      .set(session('user-kasir'))
      .send({ nama: 'Budi Santoso Updated', alamat: '' });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.pelanggan).toMatchObject({
      nama: 'Budi Santoso Updated',
      alamat: null,
    });

    const kasirDelete = await request(app)
      .delete(`/api/pelanggan/${pelanggan.id}`)
      .set(session('user-kasir'));
    expect(kasirDelete.status).toBe(403);

    const softDeleteRes = await request(app)
      .delete(`/api/pelanggan/${pelanggan.id}`)
      .set(session('user-admin'));
    expect(softDeleteRes.status).toBe(200);
    expect(softDeleteRes.body.tindakanPelanggan).toBe('SOFT_DELETE');
    expect(softDeleteRes.body.pelanggan.aktif).toBe(false);

    const dbPelanggan = await prisma.pelanggan.findUnique({ where: { id: pelanggan.id } });
    expect(dbPelanggan).not.toBeNull();
    expect(dbPelanggan.aktif).toBe(false);

    const logRes = await request(app)
      .get(`/api/pelanggan/${pelanggan.id}/log`)
      .set(session('user-approver'));
    expect(logRes.status).toBe(200);
    expect(logRes.body.log.map((l) => l.aksi)).toEqual([
      'NONAKTIFKAN_PELANGGAN',
      'UBAH_PELANGGAN',
      'TAMBAH_PELANGGAN',
    ]);
  });

  it('mencatat penerimaan servis konkuren dengan ID unit unik berurutan, tanda terima, Restrict, dan log aktivitas', async () => {
    const pelanggan = await prisma.pelanggan.create({
      data: {
        nama: 'Rani Kusuma',
        noWa: '081377778888',
        alamat: 'Jl. Setiabudi 45',
        aktif: true,
      },
    });
    const nonaktif = await prisma.pelanggan.create({
      data: {
        nama: 'Akun Nonaktif',
        noWa: '081300009999',
        aktif: false,
      },
    });

    const rejectInactive = await request(app)
      .post('/api/servis')
      .set(session('user-admin'))
      .send({
        pelangganId: nonaktif.id,
        jenisUnit: 'Laptop',
        merekModel: 'Acer Swift',
        keluhan: 'Baterai drop',
        tanggalMasuk: '2027-01-02',
      });
    expect(rejectInactive.status).toBe(409);

    const concurrent = await Promise.all([
      request(app)
        .post('/api/servis')
        .set(session('user-admin'))
        .send({
          pelangganId: pelanggan.id,
          jenisUnit: 'Laptop',
          merekModel: 'ASUS Zenbook 14',
          spesifikasi: 'i7 16GB 1TB',
          kelengkapan: 'Charger',
          keluhan: 'Tidak bisa charging',
          hargaAwal: 350000.25,
          biayaAdmin: 25000,
          tanggalMasuk: '2027-01-02',
        }),
      request(app)
        .post('/api/servis')
        .set(session('user-admin'))
        .send({
          pelangganId: pelanggan.id,
          jenisUnit: 'PC',
          merekModel: 'Rakitan Ryzen 5',
          kelengkapan: 'Kabel power',
          keluhan: 'No display',
          tanggalMasuk: '2027-01-02',
        }),
    ]);

    expect(concurrent.map((r) => r.status)).toEqual([201, 201]);
    const idUnits = concurrent.map((r) => r.body.servis.idUnit).sort();
    expect(idUnits).toEqual(['SRV-20270102-0001', 'SRV-20270102-0002']);

    const first = concurrent.find((r) => r.body.servis.jenisUnit === 'Laptop').body;
    expect(first.servis.hargaAwal).toBe('350000.25');
    expect(first.servis.biayaAdmin).toBe('25000');
    expect(first.tandaTerima).toMatchObject({
      nomorTandaTerima: `TT-${first.servis.idUnit}`,
      idUnit: first.servis.idUnit,
      statusAwal: 'DITERIMA',
      keluhanAwal: 'Tidak bisa charging',
      kelengkapan: 'Charger',
      pelanggan: { id: pelanggan.id, nama: 'Rani Kusuma', noWa: '081377778888' },
      petugasPenerima: { id: 'user-admin', nama: 'Admin Uji' },
    });

    const receiptRes = await request(app)
      .get(`/api/servis/${first.servis.id}/tanda-terima`)
      .set(session('user-kasir'));
    expect(receiptRes.status).toBe(200);
    expect(receiptRes.body.tandaTerima.nomorTandaTerima).toBe(`TT-${first.servis.idUnit}`);

    const listRes = await request(app)
      .get(`/api/servis?search=${first.servis.idUnit}&status=DITERIMA`)
      .set(session('user-teknisi'));
    expect(listRes.status).toBe(200);
    expect(listRes.body.servis).toHaveLength(1);

    const logRes = await request(app)
      .get(`/api/servis/${first.servis.id}/log`)
      .set(session('user-approver'));
    expect(logRes.status).toBe(200);
    expect(logRes.body.log.map((l) => l.aksi)).toEqual(['TERIMA_SERVIS']);

    expect(await prisma.riwayatStatusServis.count({ where: { servisId: first.servis.id } })).toBe(1);

    // Pastikan constraint Restrict tetap menolak hard delete pelanggan yang sudah memiliki servis.
    await expect(prisma.pelanggan.delete({ where: { id: pelanggan.id } })).rejects.toThrow();

    // Soft-delete pelanggan tetap berhasil dan riwayat servis tetap utuh.
    const softDel = await request(app)
      .delete(`/api/pelanggan/${pelanggan.id}`)
      .set(session('user-admin'));
    expect(softDel.status).toBe(200);
    expect(await prisma.servis.count({ where: { pelangganId: pelanggan.id } })).toBe(2);
  });

  it('menggulung balik penerimaan servis dan riwayat status jika log aktivitas gagal', async () => {
    const pelanggan = await prisma.pelanggan.create({
      data: { nama: 'Pelanggan Rollback', noWa: '081455556666', aktif: true },
    });

    await prisma.$executeRawUnsafe(
      `ALTER TABLE "LogAktivitas" ADD CONSTRAINT "integration_reject_terima_servis_log" CHECK ("aksi" <> 'TERIMA_SERVIS')`,
    );
    try {
      const failed = await request(app)
        .post('/api/servis')
        .set(session('user-admin'))
        .send({
          pelangganId: pelanggan.id,
          jenisUnit: 'Laptop',
          merekModel: 'Dell XPS',
          keluhan: 'Layar mati',
          tanggalMasuk: '2027-01-02',
        });
      expect(failed.status).toBe(500);
      expect(await prisma.servis.count()).toBe(0);
      expect(await prisma.riwayatStatusServis.count()).toBe(0);
    } finally {
      await prisma.$executeRawUnsafe(
        'ALTER TABLE "LogAktivitas" DROP CONSTRAINT "integration_reject_terima_servis_log"',
      );
    }
  });
});
