import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../src/app.js';
import { createSessionToken } from '../src/utils/session.js';

function withSession(userId = 'approver-1') {
  return { Cookie: `sesi=${createSessionToken(userId)}` };
}

describe('stok routes', () => {
  let prisma;
  let supplier;
  let barang;
  let movements;
  let incoming;
  let logs;

  beforeEach(async () => {
    process.env.JWT_SECRET = 'test-secret-that-is-long-enough-123456';
    process.env.COOKIE_SECURE = 'false';

    supplier = { id: 'supplier-1', nama: 'Supplier Uji' };
    barang = {
      id: 'barang-1',
      seri: 'LAP-001',
      stok: 5,
      hargaModal: 100,
    };
    movements = [];
    incoming = [];
    logs = [];

    prisma = {
      pengguna: {
        findUnique: vi.fn(async ({ where }) => (
          where.id === 'approver-1'
            ? {
              id: 'approver-1',
              nama: 'Approver',
              aktif: true,
              peran: [{ peran: { kode: 'APPROVER' } }],
            }
            : null
        )),
      },
      supplier: {
        findUnique: vi.fn(async ({ where }) => (
          where.id === supplier.id ? supplier : null
        )),
      },
      barang: {
        findUnique: vi.fn(async ({ where }) => (
          where.id === barang.id ? { ...barang } : null
        )),
        update: vi.fn(async ({ data }) => {
          if (data.stok?.increment !== undefined) {
            barang.stok += data.stok.increment;
          }
          if (data.stok?.decrement !== undefined) {
            barang.stok -= data.stok.decrement;
          }
          if (data.hargaModal !== undefined) {
            barang.hargaModal = data.hargaModal;
          }
          return { ...barang };
        }),
      },
      barangMasuk: {
        create: vi.fn(async ({ data }) => {
          const record = { id: `masuk-${incoming.length + 1}`, ...data };
          incoming.push(record);
          return record;
        }),
      },
      pergerakanStok: {
        create: vi.fn(async ({ data }) => {
          const record = {
            id: `movement-${movements.length + 1}`,
            waktu: new Date(),
            ...data,
          };
          movements.push(record);
          return record;
        }),
        count: vi.fn(async () => movements.length),
        findMany: vi.fn(async ({ skip, take }) => movements
          .slice()
          .reverse()
          .slice(skip, skip + take)),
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

  it('adds inbound stock atomically and records an audit movement', async () => {
    const response = await request(app)
      .post('/api/stok/barang-masuk')
      .set(withSession())
      .send({
        supplierId: 'supplier-1',
        barangId: 'barang-1',
        tanggal: '2026-12-12',
        noFakturSupplier: 'F-2026-001',
        jumlah: 3,
        hargaModal: 125,
      });

    expect(response.status).toBe(201);
    expect(incoming).toHaveLength(1);
    expect(barang.stok).toBe(8);
    expect(barang.hargaModal).toBe(125);
    expect(movements[0]).toMatchObject({
      barangId: 'barang-1',
      penggunaId: 'approver-1',
      jumlah: 3,
      alasan: 'BARANG_MASUK',
      referensiTipe: 'BARANG_MASUK',
      referensiId: 'masuk-1',
    });
    expect(logs).toHaveLength(1);
  });

  it('subtracts outgoing stock and rejects insufficient stock', async () => {
    const outgoing = await request(app)
      .post('/api/stok/barang-keluar')
      .set(withSession())
      .send({
        barangId: 'barang-1',
        tanggal: '2026-12-12',
        jumlah: 2,
        alasan: 'DIPAKAI_INTERNAL',
      });

    expect(outgoing.status).toBe(201);
    expect(barang.stok).toBe(3);
    expect(movements[0].jumlah).toBe(-2);

    const insufficient = await request(app)
      .post('/api/stok/barang-keluar')
      .set(withSession())
      .send({
        barangId: 'barang-1',
        tanggal: '2026-12-12',
        jumlah: 99,
        alasan: 'RUSAK',
      });

    expect(insufficient.status).toBe(409);
    expect(barang.stok).toBe(3);
  });

  it('rejects invalid outgoing reasons and invalid quantities', async () => {
    const invalidReason = await request(app)
      .post('/api/stok/barang-keluar')
      .set(withSession())
      .send({
        barangId: 'barang-1',
        tanggal: '2026-12-12',
        jumlah: 1,
        alasan: 'PENJUALAN',
      });
    expect(invalidReason.status).toBe(400);

    const invalidQuantity = await request(app)
      .post('/api/stok/barang-keluar')
      .set(withSession())
      .send({
        barangId: 'barang-1',
        tanggal: '2026-12-12',
        jumlah: 0,
        alasan: 'RUSAK',
      });
    expect(invalidQuantity.status).toBe(400);
  });

  it('lists movement history with pagination', async () => {
    movements.push(
      {
        id: 'movement-a',
        tanggal: new Date('2026-12-10T12:00:00.000Z'),
        barangId: 'barang-1',
        penggunaId: 'approver-1',
        jumlah: 3,
        alasan: 'BARANG_MASUK',
        referensiTipe: 'BARANG_MASUK',
        referensiId: 'masuk-a',
      },
      {
        id: 'movement-b',
        tanggal: new Date('2026-12-11T12:00:00.000Z'),
        barangId: 'barang-1',
        penggunaId: 'approver-1',
        jumlah: -2,
        alasan: 'RUSAK',
        referensiTipe: 'BARANG_KELUAR',
        referensiId: 'barang-1',
      },
    );

    const response = await request(app)
      .get('/api/stok/pergerakan?barangId=barang-1&tanggalMulai=2026-12-10&tanggalSelesai=2026-12-11&page=1&limit=1')
      .set(withSession());

    expect(response.status).toBe(200);
    expect(response.body.pergerakanStok).toHaveLength(1);
    expect(response.body.pergerakanStok[0].id).toBe('movement-b');
    expect(response.body.paginasi).toEqual({
      halaman: 1,
      batas: 1,
      total: 2,
      totalHalaman: 2,
    });
  });
});
