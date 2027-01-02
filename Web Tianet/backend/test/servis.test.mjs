import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../src/app.js';
import { createSessionToken } from '../src/utils/session.js';

function withSession(userId = 'admin-1') {
  return { Cookie: `sesi=${createSessionToken(userId)}` };
}

describe('servis routes', () => {
  let prisma;
  let users;
  let customers;
  let services;
  let statusHistories;
  let logs;
  let failOnceOnCreate;

  beforeEach(() => {
    process.env.JWT_SECRET = 'test-secret-that-is-long-enough-123456';
    process.env.COOKIE_SECURE = 'false';

    users = {
      'approver-1': {
        id: 'approver-1',
        nama: 'Approver Uji',
        username: 'approver',
        aktif: true,
        peran: [{ peran: { kode: 'APPROVER' } }],
      },
      'admin-1': {
        id: 'admin-1',
        nama: 'Admin Uji',
        username: 'admin',
        aktif: true,
        peran: [{ peran: { kode: 'ADMIN' } }],
      },
      'kasir-1': {
        id: 'kasir-1',
        nama: 'Kasir Uji',
        username: 'kasir',
        aktif: true,
        peran: [{ peran: { kode: 'KASIR' } }],
      },
      'teknisi-1': {
        id: 'teknisi-1',
        nama: 'Teknisi Uji',
        username: 'teknisi',
        aktif: true,
        peran: [{ peran: { kode: 'TEKNISI' } }],
      },
    };

    customers = [
      {
        id: 'plg-aktif',
        nama: 'Budi Santoso',
        noWa: '081234567890',
        alamat: 'Jl. Braga No. 1',
        aktif: true,
      },
      {
        id: 'plg-nonaktif',
        nama: 'Pelanggan Lama',
        noWa: '081200001111',
        alamat: null,
        aktif: false,
      },
    ];

    services = [];
    statusHistories = [];
    logs = [];
    failOnceOnCreate = false;

    function hydrateServis(item) {
      const pelanggan = customers.find((c) => c.id === item.pelangganId) || null;
      const diterimaOleh = users[item.diterimaOlehId]
        ? {
          id: users[item.diterimaOlehId].id,
          nama: users[item.diterimaOlehId].nama,
          username: users[item.diterimaOlehId].username,
        }
        : null;
      const riwayatStatus = statusHistories
        .filter((h) => h.servisId === item.id)
        .map((h) => ({
          id: h.id,
          status: h.status,
          waktu: h.waktu,
          pengguna: users[h.penggunaId]
            ? {
              id: users[h.penggunaId].id,
              nama: users[h.penggunaId].nama,
              username: users[h.penggunaId].username,
            }
            : null,
        }));
      return { ...item, pelanggan, diterimaOleh, teknisi: null, riwayatStatus };
    }

    prisma = {
      pengguna: {
        findUnique: vi.fn(async ({ where }) => users[where.id] || null),
      },
      pelanggan: {
        findUnique: vi.fn(async ({ where }) => {
          const found = customers.find((c) => c.id === where.id);
          return found ? { ...found } : null;
        }),
      },
      servis: {
        count: vi.fn(async ({ where } = {}) => services.filter((s) => (
          (!where?.status || s.status === where.status)
          && (!where?.pelangganId || s.pelangganId === where.pelangganId)
        )).length),
        findMany: vi.fn(async ({ where, skip = 0, take = 20 } = {}) => services
          .filter((s) => (
            (!where?.status || s.status === where.status)
            && (!where?.pelangganId || s.pelangganId === where.pelangganId)
          ))
          .slice()
          .reverse()
          .slice(skip, skip + take)
          .map(hydrateServis)),
        findFirst: vi.fn(async ({ where }) => {
          const prefix = where?.idUnit?.startsWith || '';
          const matches = services
            .filter((s) => s.idUnit.startsWith(prefix))
            .sort((a, b) => b.idUnit.localeCompare(a.idUnit));
          return matches[0] ? { idUnit: matches[0].idUnit } : null;
        }),
        findUnique: vi.fn(async ({ where }) => {
          const found = services.find((s) => s.id === where.id);
          return found ? hydrateServis(found) : null;
        }),
        create: vi.fn(async ({ data }) => {
          if (failOnceOnCreate) {
            failOnceOnCreate = false;
            const err = new Error('Unique constraint failed');
            err.code = 'P2002';
            err.meta = { target: ['idUnit'] };
            throw err;
          }
          const record = {
            id: `srv-${services.length + 1}`,
            noFaktur: null,
            teknisiId: null,
            diagnosis: null,
            hargaDeal: null,
            ...data,
            dibuatPada: new Date(),
            diubahPada: new Date(),
          };
          services.push(record);
          return hydrateServis(record);
        }),
      },
      riwayatStatusServis: {
        create: vi.fn(async ({ data }) => {
          const row = { id: `rws-${statusHistories.length + 1}`, ...data };
          statusHistories.push(row);
          return row;
        }),
      },
      logAktivitas: {
        create: vi.fn(async ({ data }) => {
          const row = { id: `log-${logs.length + 1}`, waktu: new Date(), ...data };
          logs.push(row);
          return row;
        }),
        count: vi.fn(async ({ where }) => logs.filter((l) => (
          l.entitas === where.entitas && l.entitasId === where.entitasId
        )).length),
        findMany: vi.fn(async ({ where }) => logs.filter((l) => (
          l.entitas === where.entitas && l.entitasId === where.entitasId
        ))),
      },
      $transaction: vi.fn(async (callback) => callback(prisma)),
    };

    app.locals.prisma = prisma;
  });

  it('rejects unauthenticated requests with 401', async () => {
    expect((await request(app).get('/api/servis')).status).toBe(401);
    expect((await request(app).post('/api/servis').send({})).status).toBe(401);
    expect((await request(app).get('/api/servis/srv-1')).status).toBe(401);
    expect((await request(app).get('/api/servis/srv-1/tanda-terima')).status).toBe(401);
    expect((await request(app).get('/api/servis/srv-1/log')).status).toBe(401);
  });

  it('enforces RBAC: create ADMIN only, read all roles, log APPROVER only', async () => {
    for (const userId of ['approver-1', 'kasir-1', 'teknisi-1']) {
      const res = await request(app)
        .post('/api/servis')
        .set(withSession(userId))
        .send({
          pelangganId: 'plg-aktif',
          jenisUnit: 'Laptop',
          merekModel: 'Lenovo ThinkPad',
          keluhan: 'Tidak bisa nyala',
        });
      expect(res.status, `create ${userId}`).toBe(403);
    }

    for (const userId of ['approver-1', 'admin-1', 'kasir-1', 'teknisi-1']) {
      expect((await request(app).get('/api/servis').set(withSession(userId))).status).toBe(200);
    }

    for (const userId of ['admin-1', 'kasir-1', 'teknisi-1']) {
      expect((await request(app).get('/api/servis/srv-1/log').set(withSession(userId))).status).toBe(403);
    }
  });

  it('creates service intake with sequential unique idUnit, receipt payload, history, and audit log', async () => {
    const first = await request(app)
      .post('/api/servis')
      .set(withSession('admin-1'))
      .send({
        pelangganId: 'plg-aktif',
        jenisUnit: 'Laptop',
        merekModel: 'ASUS ROG G14',
        spesifikasi: 'Ryzen 7 / 16GB / 512GB',
        kelengkapan: 'Charger original, tas',
        keluhan: 'Mati total setelah kena air',
        hargaAwal: 250000.5,
        tanggalMasuk: '2027-01-02',
      });

    expect(first.status).toBe(201);
    expect(first.body.servis.idUnit).toBe('SRV-20270102-0001');
    expect(first.body.servis.status).toBe('DITERIMA');
    expect(first.body.servis.biayaAdmin).toBe(0);
    expect(first.body.tandaTerima).toMatchObject({
      nomorTandaTerima: 'TT-SRV-20270102-0001',
      idUnit: 'SRV-20270102-0001',
      servisId: first.body.servis.id,
      statusAwal: 'DITERIMA',
      statusSaatIni: 'DITERIMA',
      keluhanAwal: 'Mati total setelah kena air',
      kelengkapan: 'Charger original, tas',
      pelanggan: {
        id: 'plg-aktif',
        nama: 'Budi Santoso',
        noWa: '081234567890',
        alamat: 'Jl. Braga No. 1',
      },
      unit: {
        jenisUnit: 'Laptop',
        merekModel: 'ASUS ROG G14',
        spesifikasi: 'Ryzen 7 / 16GB / 512GB',
      },
      petugasPenerima: {
        id: 'admin-1',
        nama: 'Admin Uji',
        username: 'admin',
      },
    });
    expect(first.body.tandaTerima.teksWa).toContain('SRV-20270102-0001');
    expect(statusHistories).toHaveLength(1);
    expect(statusHistories[0]).toMatchObject({
      servisId: first.body.servis.id,
      penggunaId: 'admin-1',
      status: 'DITERIMA',
    });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      penggunaId: 'admin-1',
      aksi: 'TERIMA_SERVIS',
      entitas: 'Servis',
      entitasId: first.body.servis.id,
    });

    const second = await request(app)
      .post('/api/servis')
      .set(withSession('admin-1'))
      .send({
        pelangganId: 'plg-aktif',
        jenisUnit: 'PC',
        merekModel: 'Rakitan i5',
        keluhan: 'Blue screen',
        tanggalMasuk: '2027-01-02',
      });
    expect(second.status).toBe(201);
    expect(second.body.servis.idUnit).toBe('SRV-20270102-0002');

    const receiptRes = await request(app)
      .get(`/api/servis/${first.body.servis.id}/tanda-terima`)
      .set(withSession('kasir-1'));
    expect(receiptRes.status).toBe(200);
    expect(receiptRes.body.tandaTerima.nomorTandaTerima).toBe('TT-SRV-20270102-0001');

    const detailRes = await request(app)
      .get(`/api/servis/${first.body.servis.id}`)
      .set(withSession('teknisi-1'));
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.servis.riwayatStatus).toHaveLength(1);

    const logRes = await request(app)
      .get(`/api/servis/${first.body.servis.id}/log`)
      .set(withSession('approver-1'));
    expect(logRes.status).toBe(200);
    expect(logRes.body.log).toHaveLength(1);
  });

  it('retries safely on transient idUnit conflict', async () => {
    failOnceOnCreate = true;
    const res = await request(app)
      .post('/api/servis')
      .set(withSession('admin-1'))
      .send({
        pelangganId: 'plg-aktif',
        jenisUnit: 'Printer',
        merekModel: 'Epson L3110',
        keluhan: 'Tinta tidak keluar',
        tanggalMasuk: '2027-01-02',
      });
    expect(res.status).toBe(201);
    expect(res.body.servis.idUnit).toBe('SRV-20270102-0001');
  });

  it('rejects missing/inactive pelanggan, invalid inputs, and future dates (WIB)', async () => {
    const missingPlg = await request(app)
      .post('/api/servis')
      .set(withSession('admin-1'))
      .send({
        pelangganId: 'tidak-ada',
        jenisUnit: 'Laptop',
        merekModel: 'HP',
        keluhan: 'Keyboard rusak',
      });
    expect(missingPlg.status).toBe(404);

    const inactivePlg = await request(app)
      .post('/api/servis')
      .set(withSession('admin-1'))
      .send({
        pelangganId: 'plg-nonaktif',
        jenisUnit: 'Laptop',
        merekModel: 'HP',
        keluhan: 'Keyboard rusak',
      });
    expect(inactivePlg.status).toBe(409);

    const unknownField = await request(app)
      .post('/api/servis')
      .set(withSession('admin-1'))
      .send({
        pelangganId: 'plg-aktif',
        jenisUnit: 'Laptop',
        merekModel: 'HP',
        keluhan: 'Keyboard rusak',
        idUnit: 'MANUAL-123',
      });
    expect(unknownField.status).toBe(400);

    const invalidMoney = await request(app)
      .post('/api/servis')
      .set(withSession('admin-1'))
      .send({
        pelangganId: 'plg-aktif',
        jenisUnit: 'Laptop',
        merekModel: 'HP',
        keluhan: 'Keyboard rusak',
        hargaAwal: 1000.123,
      });
    expect(invalidMoney.status).toBe(400);

    const todayWib = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const tomorrow = new Date(`${todayWib}T00:00:00.000Z`);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);

    const futureDate = await request(app)
      .post('/api/servis')
      .set(withSession('admin-1'))
      .send({
        pelangganId: 'plg-aktif',
        jenisUnit: 'Laptop',
        merekModel: 'HP',
        keluhan: 'Keyboard rusak',
        tanggalMasuk: tomorrow.toISOString().slice(0, 10),
      });
    expect(futureDate.status).toBe(400);

    expect((await request(app).get('/api/servis/tidak-ada').set(withSession('admin-1'))).status).toBe(404);
    expect((await request(app).get('/api/servis/tidak-ada/tanda-terima').set(withSession('admin-1'))).status).toBe(404);
    expect((await request(app).get('/api/servis?tanggalMulai=2027-01-05&tanggalSelesai=2027-01-01').set(withSession('admin-1'))).status).toBe(400);
  });
});
