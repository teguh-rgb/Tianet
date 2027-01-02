import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../src/app.js';
import { createSessionToken } from '../src/utils/session.js';

function withSession(userId = 'admin-1') {
  return { Cookie: `sesi=${createSessionToken(userId)}` };
}

describe('pelanggan routes', () => {
  let prisma;
  let users;
  let customers;
  let logs;

  beforeEach(() => {
    process.env.JWT_SECRET = 'test-secret-that-is-long-enough-123456';
    process.env.COOKIE_SECURE = 'false';

    users = {
      'approver-1': {
        id: 'approver-1',
        nama: 'Approver',
        username: 'approver',
        aktif: true,
        peran: [{ peran: { kode: 'APPROVER' } }],
      },
      'admin-1': {
        id: 'admin-1',
        nama: 'Admin',
        username: 'admin',
        aktif: true,
        peran: [{ peran: { kode: 'ADMIN' } }],
      },
      'kasir-1': {
        id: 'kasir-1',
        nama: 'Kasir',
        username: 'kasir',
        aktif: true,
        peran: [{ peran: { kode: 'KASIR' } }],
      },
      'teknisi-1': {
        id: 'teknisi-1',
        nama: 'Teknisi',
        username: 'teknisi',
        aktif: true,
        peran: [{ peran: { kode: 'TEKNISI' } }],
      },
    };

    customers = [
      {
        id: 'plg-1',
        nama: 'Budi Santoso',
        noWa: '081234567890',
        alamat: 'Jl. Dago No. 12',
        aktif: true,
        dibuatPada: new Date('2026-12-28T01:00:00.000Z'),
        diubahPada: new Date('2026-12-28T01:00:00.000Z'),
      },
      {
        id: 'plg-2',
        nama: 'Siti Rahma',
        noWa: '081298765432',
        alamat: null,
        aktif: false,
        dibuatPada: new Date('2026-12-27T01:00:00.000Z'),
        diubahPada: new Date('2026-12-27T01:00:00.000Z'),
      },
    ];
    logs = [];

    function matchWhere(record, where = {}) {
      if (where.aktif !== undefined && record.aktif !== where.aktif) return false;
      if (where.OR) {
        const matched = where.OR.some((cond) => {
          const [[field, rule]] = Object.entries(cond);
          const value = record[field];
          if (value == null) return false;
          return String(value).toLowerCase().includes(rule.contains.toLowerCase());
        });
        if (!matched) return false;
      }
      return true;
    }

    prisma = {
      pengguna: {
        findUnique: vi.fn(async ({ where }) => users[where.id] || null),
      },
      pelanggan: {
        count: vi.fn(async ({ where } = {}) => customers.filter((c) => matchWhere(c, where)).length),
        findMany: vi.fn(async ({ where, skip = 0, take = 20, orderBy } = {}) => {
          let result = customers.filter((c) => matchWhere(c, where));
          if (Array.isArray(orderBy) && orderBy.length > 0) {
            const [[field, dir]] = Object.entries(orderBy[0]);
            result = [...result].sort((a, b) => {
              const av = a[field];
              const bv = b[field];
              const cmp = av instanceof Date && bv instanceof Date
                ? av.getTime() - bv.getTime()
                : String(av ?? '').localeCompare(String(bv ?? ''));
              return dir === 'asc' ? cmp : -cmp;
            });
          }
          return result.slice(skip, skip + take).map((c) => ({ ...c }));
        }),
        findUnique: vi.fn(async ({ where }) => {
          const found = customers.find((c) => c.id === where.id);
          return found ? { ...found } : null;
        }),
        findFirst: vi.fn(async ({ where }) => customers.find((c) => (
          (where.aktif === undefined || c.aktif === where.aktif)
          && (where.noWa === undefined || c.noWa === where.noWa)
          && (!where.id?.not || c.id !== where.id.not)
        )) || null),
        create: vi.fn(async ({ data }) => {
          const record = {
            id: `plg-${customers.length + 1}`,
            ...data,
            dibuatPada: new Date(),
            diubahPada: new Date(),
          };
          customers.push(record);
          return { ...record };
        }),
        update: vi.fn(async ({ where, data }) => {
          const target = customers.find((c) => c.id === where.id);
          Object.assign(target, data, { diubahPada: new Date() });
          return { ...target };
        }),
      },
      logAktivitas: {
        create: vi.fn(async ({ data }) => {
          const log = { id: `log-${logs.length + 1}`, waktu: new Date(), ...data };
          logs.push(log);
          return log;
        }),
        count: vi.fn(async ({ where }) => logs.filter((l) => (
          l.entitas === where.entitas && l.entitasId === where.entitasId
        )).length),
        findMany: vi.fn(async ({ where, skip = 0, take = 20 }) => logs
          .filter((l) => l.entitas === where.entitas && l.entitasId === where.entitasId)
          .slice()
          .reverse()
          .slice(skip, skip + take)),
      },
      $transaction: vi.fn(async (callback) => callback(prisma)),
    };

    app.locals.prisma = prisma;
  });

  it('rejects unauthenticated requests with 401', async () => {
    expect((await request(app).get('/api/pelanggan')).status).toBe(401);
    expect((await request(app).get('/api/pelanggan/plg-1')).status).toBe(401);
    expect((await request(app).post('/api/pelanggan').send({ nama: 'A', noWa: '08123456789' })).status).toBe(401);
    expect((await request(app).patch('/api/pelanggan/plg-1').send({ nama: 'B' })).status).toBe(401);
    expect((await request(app).delete('/api/pelanggan/plg-1')).status).toBe(401);
    expect((await request(app).get('/api/pelanggan/plg-1/log')).status).toBe(401);
  });

  it('enforces RBAC on pelanggan endpoints', async () => {
    for (const userId of ['approver-1', 'admin-1', 'kasir-1', 'teknisi-1']) {
      expect((await request(app).get('/api/pelanggan').set(withSession(userId))).status).toBe(200);
      expect((await request(app).get('/api/pelanggan/plg-1').set(withSession(userId))).status).toBe(200);
    }

    for (const userId of ['approver-1', 'teknisi-1']) {
      expect((await request(app)
        .post('/api/pelanggan')
        .set(withSession(userId))
        .send({ nama: 'Baru', noWa: '081122334455' })).status).toBe(403);
    }

    expect((await request(app)
      .patch('/api/pelanggan/plg-1')
      .set(withSession('teknisi-1'))
      .send({ nama: 'Ubah' })).status).toBe(403);

    expect((await request(app)
      .patch('/api/pelanggan/plg-1')
      .set(withSession('kasir-1'))
      .send({ aktif: false })).status).toBe(403);

    for (const userId of ['kasir-1', 'teknisi-1']) {
      expect((await request(app)
        .delete('/api/pelanggan/plg-1')
        .set(withSession(userId))).status).toBe(403);
    }

    for (const userId of ['admin-1', 'kasir-1', 'teknisi-1']) {
      expect((await request(app)
        .get('/api/pelanggan/plg-1/log')
        .set(withSession(userId))).status).toBe(403);
    }
    expect((await request(app).get('/api/pelanggan/plg-1/log').set(withSession('approver-1'))).status).toBe(200);
  });

  it('supports CRUD, noWa normalization, soft-delete, reactivation, and audit logs', async () => {
    const createRes = await request(app)
      .post('/api/pelanggan')
      .set(withSession('kasir-1'))
      .send({
        nama: '  Andi Wijaya  ',
        noWa: '+62 813-5555-6666',
        alamat: '   ',
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.pelanggan).toMatchObject({
      nama: 'Andi Wijaya',
      noWa: '081355556666',
      alamat: null,
      aktif: true,
      statusAktif: { kode: 'AKTIF', label: 'Aktif' },
    });
    const createdId = createRes.body.pelanggan.id;
    expect(logs[0]).toMatchObject({
      penggunaId: 'kasir-1',
      aksi: 'TAMBAH_PELANGGAN',
      entitas: 'Pelanggan',
      entitasId: createdId,
    });

    const dupActive = await request(app)
      .post('/api/pelanggan')
      .set(withSession('admin-1'))
      .send({ nama: 'Andi Duplikat', noWa: '6281355556666' });
    expect(dupActive.status).toBe(409);

    const allowSameAsInactive = await request(app)
      .post('/api/pelanggan')
      .set(withSession('admin-1'))
      .send({ nama: 'Siti Baru', noWa: '081298765432' });
    expect(allowSameAsInactive.status).toBe(201);

    const updateRes = await request(app)
      .patch(`/api/pelanggan/${createdId}`)
      .set(withSession('kasir-1'))
      .send({ nama: 'Andi Wijaya Jr', alamat: 'Jl. Riau 5' });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.pelanggan).toMatchObject({
      nama: 'Andi Wijaya Jr',
      alamat: 'Jl. Riau 5',
    });

    const deleteRes = await request(app)
      .delete(`/api/pelanggan/${createdId}`)
      .set(withSession('admin-1'));
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body.tindakanPelanggan).toBe('SOFT_DELETE');
    expect(deleteRes.body.pelanggan.aktif).toBe(false);
    expect(deleteRes.body.pelanggan.statusAktif).toEqual({ kode: 'NONAKTIF', label: 'Nonaktif' });

    const deleteAgain = await request(app)
      .delete(`/api/pelanggan/${createdId}`)
      .set(withSession('approver-1'));
    expect(deleteAgain.status).toBe(409);

    const reactivateConflict = await request(app)
      .patch('/api/pelanggan/plg-2')
      .set(withSession('approver-1'))
      .send({ aktif: true });
    expect(reactivateConflict.status).toBe(409);

    const reactivateRes = await request(app)
      .patch(`/api/pelanggan/${createdId}`)
      .set(withSession('approver-1'))
      .send({ aktif: true });
    expect(reactivateRes.status).toBe(200);
    expect(reactivateRes.body.pelanggan.aktif).toBe(true);

    const logRes = await request(app)
      .get(`/api/pelanggan/${createdId}/log`)
      .set(withSession('approver-1'));
    expect(logRes.status).toBe(200);
    expect(logRes.body.log.map((l) => l.aksi)).toEqual([
      'AKTIFKAN_PELANGGAN',
      'NONAKTIFKAN_PELANGGAN',
      'UBAH_PELANGGAN',
      'TAMBAH_PELANGGAN',
    ]);
  });

  it('filters, searches, sorts, paginates, and validates query/body strictly', async () => {
    const aktifOnly = await request(app).get('/api/pelanggan').set(withSession('admin-1'));
    expect(aktifOnly.status).toBe(200);
    expect(aktifOnly.body.pelanggan.map((c) => c.id)).toEqual(['plg-1']);

    const nonaktifOnly = await request(app)
      .get('/api/pelanggan?status=nonaktif')
      .set(withSession('admin-1'));
    expect(nonaktifOnly.body.pelanggan.map((c) => c.id)).toEqual(['plg-2']);

    const allPaged = await request(app)
      .get('/api/pelanggan?status=semua&sortBy=nama&sortOrder=asc&page=2&limit=1')
      .set(withSession('admin-1'));
    expect(allPaged.status).toBe(200);
    expect(allPaged.body.pelanggan.map((c) => c.nama)).toEqual(['Siti Rahma']);
    expect(allPaged.body.paginasi).toEqual({
      halaman: 2,
      batas: 1,
      total: 2,
      totalHalaman: 2,
    });

    expect((await request(app).get('/api/pelanggan?search=Dago').set(withSession('admin-1'))).body.pelanggan)
      .toHaveLength(1);
    expect((await request(app).get('/api/pelanggan?limit=101').set(withSession('admin-1'))).status).toBe(400);
    expect((await request(app).get('/api/pelanggan?status=aktif&aktif=false').set(withSession('admin-1'))).status).toBe(400);
    expect((await request(app).get('/api/pelanggan?sortBy=tidakAda').set(withSession('admin-1'))).status).toBe(400);
    expect((await request(app).get('/api/pelanggan/tidak-ada').set(withSession('admin-1'))).status).toBe(404);

    expect((await request(app)
      .post('/api/pelanggan')
      .set(withSession('admin-1'))
      .send({ nama: '   ', noWa: '08123456789' })).status).toBe(400);
    expect((await request(app)
      .post('/api/pelanggan')
      .set(withSession('admin-1'))
      .send({ nama: 'Invalid WA', noWa: 'abc12345' })).status).toBe(400);
    expect((await request(app)
      .post('/api/pelanggan')
      .set(withSession('admin-1'))
      .send({ nama: 'Extra', noWa: '08123456789', email: 'a@b.com' })).status).toBe(400);
    expect((await request(app)
      .patch('/api/pelanggan/plg-1')
      .set(withSession('admin-1'))
      .send({})).status).toBe(400);
  });
});
