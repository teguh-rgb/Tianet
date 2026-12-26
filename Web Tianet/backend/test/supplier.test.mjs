import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../src/app.js';
import { createSessionToken } from '../src/utils/session.js';

function withSession(userId = 'admin-1') {
  return { Cookie: `sesi=${createSessionToken(userId)}` };
}

describe('supplier routes', () => {
  let prisma;
  let users;
  let suppliers;
  let logs;

  beforeEach(() => {
    process.env.JWT_SECRET = 'test-secret-that-is-long-enough-123456';
    process.env.COOKIE_SECURE = 'false';

    users = {
      'admin-1': {
        id: 'admin-1',
        nama: 'Admin',
        aktif: true,
        peran: [{ peran: { kode: 'ADMIN' } }],
      },
      'approver-1': {
        id: 'approver-1',
        nama: 'Approver',
        aktif: true,
        peran: [{ peran: { kode: 'APPROVER' } }],
      },
      'kasir-1': {
        id: 'kasir-1',
        nama: 'Kasir',
        aktif: true,
        peran: [{ peran: { kode: 'KASIR' } }],
      },
      'teknisi-1': {
        id: 'teknisi-1',
        nama: 'Teknisi',
        aktif: true,
        peran: [{ peran: { kode: 'TEKNISI' } }],
      },
    };

    suppliers = [
      {
        id: 'sup-1',
        nama: 'PT Sumber Komponen',
        kontak: '081234567890',
        dibuatPada: new Date('2026-12-01T00:00:00.000Z'),
        diubahPada: new Date('2026-12-01T00:00:00.000Z'),
      },
    ];
    logs = [];

    prisma = {
      pengguna: {
        findUnique: vi.fn(async ({ where }) => users[where.id] || null),
      },
      supplier: {
        findMany: vi.fn(async ({ where } = {}) => {
          if (!where?.OR) return [...suppliers].sort((a, b) => a.nama.localeCompare(b.nama));
          const q = where.OR[0].nama.contains.toLowerCase();
          return suppliers.filter((s) => (
            s.nama.toLowerCase().includes(q) || s.kontak.toLowerCase().includes(q)
          ));
        }),
        findUnique: vi.fn(async ({ where }) => {
          const found = suppliers.find((s) => s.id === where.id);
          return found ? { ...found } : null;
        }),
        findFirst: vi.fn(async ({ where }) => suppliers.find((s) => (
          (!where.id?.not || s.id !== where.id.not)
          && s.nama.toLowerCase() === where.nama.equals.toLowerCase()
        )) || null),
        create: vi.fn(async ({ data }) => {
          const record = {
            id: `sup-${suppliers.length + 1}`,
            ...data,
            dibuatPada: new Date(),
            diubahPada: new Date(),
          };
          suppliers.push(record);
          return record;
        }),
        update: vi.fn(async ({ where, data }) => {
          const target = suppliers.find((s) => s.id === where.id);
          Object.assign(target, data, { diubahPada: new Date() });
          return { ...target };
        }),
      },
      logAktivitas: {
        create: vi.fn(async ({ data }) => {
          logs.push({ id: `log-${logs.length + 1}`, ...data });
          return logs[logs.length - 1];
        }),
      },
      $transaction: vi.fn(async (callback) => callback(prisma)),
    };

    app.locals.prisma = prisma;
  });

  it('rejects unauthenticated requests with 401', async () => {
    expect((await request(app).get('/api/supplier')).status).toBe(401);
    expect((await request(app).get('/api/supplier/sup-1')).status).toBe(401);
    expect((await request(app).post('/api/supplier').send({ nama: 'A', kontak: '' })).status).toBe(401);
    expect((await request(app).patch('/api/supplier/sup-1').send({ nama: 'B' })).status).toBe(401);
  });

  it('enforces RBAC: read ADMIN/APPROVER, write ADMIN only', async () => {
    for (const userId of ['kasir-1', 'teknisi-1']) {
      expect((await request(app).get('/api/supplier').set(withSession(userId))).status).toBe(403);
      expect((await request(app).get('/api/supplier/sup-1').set(withSession(userId))).status).toBe(403);
    }

    expect((await request(app).get('/api/supplier').set(withSession('approver-1'))).status).toBe(200);
    expect((await request(app).get('/api/supplier/sup-1').set(withSession('approver-1'))).status).toBe(200);

    for (const userId of ['approver-1', 'kasir-1', 'teknisi-1']) {
      expect((await request(app)
        .post('/api/supplier')
        .set(withSession(userId))
        .send({ nama: 'Baru', kontak: '0811' })).status).toBe(403);
      expect((await request(app)
        .patch('/api/supplier/sup-1')
        .set(withSession(userId))
        .send({ kontak: '0811' })).status).toBe(403);
    }
  });

  it('lists, searches, gets detail, creates, and updates supplier with audit logs', async () => {
    const listRes = await request(app).get('/api/supplier?search=Sumber').set(withSession('admin-1'));
    expect(listRes.status).toBe(200);
    expect(listRes.body.supplier).toHaveLength(1);

    const detailRes = await request(app).get('/api/supplier/sup-1').set(withSession('admin-1'));
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.supplier.nama).toBe('PT Sumber Komponen');

    const missingRes = await request(app).get('/api/supplier/tidak-ada').set(withSession('admin-1'));
    expect(missingRes.status).toBe(404);

    const createRes = await request(app)
      .post('/api/supplier')
      .set(withSession('admin-1'))
      .send({ nama: 'CV Jaya Abadi', kontak: '' });
    expect(createRes.status).toBe(201);
    expect(createRes.body.supplier).toMatchObject({ nama: 'CV Jaya Abadi', kontak: '' });
    expect(logs[0]).toMatchObject({
      penggunaId: 'admin-1',
      aksi: 'TAMBAH_SUPPLIER',
      entitas: 'Supplier',
      entitasId: createRes.body.supplier.id,
    });

    const updateRes = await request(app)
      .patch(`/api/supplier/${createRes.body.supplier.id}`)
      .set(withSession('admin-1'))
      .send({ nama: 'CV Jaya Abadi Baru', kontak: '082200001111' });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.supplier).toMatchObject({
      nama: 'CV Jaya Abadi Baru',
      kontak: '082200001111',
    });
    expect(logs[1]).toMatchObject({
      penggunaId: 'admin-1',
      aksi: 'UBAH_SUPPLIER',
      entitas: 'Supplier',
      entitasId: createRes.body.supplier.id,
      dataSebelum: { nama: 'CV Jaya Abadi', kontak: '' },
      dataSesudah: { nama: 'CV Jaya Abadi Baru', kontak: '082200001111' },
    });
  });

  it('validates payloads and rejects duplicate names case-insensitively', async () => {
    const emptyName = await request(app)
      .post('/api/supplier')
      .set(withSession('admin-1'))
      .send({ nama: '   ', kontak: '0812' });
    expect(emptyName.status).toBe(400);

    const extraField = await request(app)
      .post('/api/supplier')
      .set(withSession('admin-1'))
      .send({ nama: 'PT Baru', kontak: '', alamat: 'Jl. A' });
    expect(extraField.status).toBe(400);

    const emptyUpdate = await request(app)
      .patch('/api/supplier/sup-1')
      .set(withSession('admin-1'))
      .send({});
    expect(emptyUpdate.status).toBe(400);

    const duplicateCreate = await request(app)
      .post('/api/supplier')
      .set(withSession('admin-1'))
      .send({ nama: 'pt sumber komponen', kontak: '0899' });
    expect(duplicateCreate.status).toBe(409);

    const missingUpdate = await request(app)
      .patch('/api/supplier/tidak-ada')
      .set(withSession('admin-1'))
      .send({ kontak: '0899' });
    expect(missingUpdate.status).toBe(404);
  });
});
