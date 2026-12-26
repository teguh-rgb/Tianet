import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../src/app.js';
import { createSessionToken } from '../src/utils/session.js';

function withSession(userId = 'admin-1') {
  return { Cookie: `sesi=${createSessionToken(userId)}` };
}

describe('stok routes', () => {
  let prisma;
  let users;
  let supplier;
  let barang;
  let movements;
  let incoming;
  let outgoing;
  let pendingDeletions;
  let logs;

  beforeEach(async () => {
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
      'admin-teknisi-1': {
        id: 'admin-teknisi-1',
        nama: 'Admin Teknisi',
        aktif: true,
        peran: [
          { peran: { kode: 'ADMIN' } },
          { peran: { kode: 'TEKNISI' } },
        ],
      },
      'approver-teknisi-1': {
        id: 'approver-teknisi-1',
        nama: 'Approver Teknisi',
        aktif: true,
        peran: [
          { peran: { kode: 'APPROVER' } },
          { peran: { kode: 'TEKNISI' } },
        ],
      },
    };
    supplier = { id: 'supplier-1', nama: 'Supplier Uji' };
    barang = {
      id: 'barang-1',
      seri: 'LAP-001',
      aktif: true,
      stok: 5,
      hargaModal: 100,
    };
    movements = [];
    incoming = [];
    outgoing = [];
    pendingDeletions = [];
    logs = [];

    prisma = {
      pengguna: {
        findUnique: vi.fn(async ({ where }) => users[where.id] || null),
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
        updateMany: vi.fn(async ({ where, data }) => {
          if (where.id !== barang.id) return { count: 0 };
          if (where.aktif !== undefined && barang.aktif !== where.aktif) {
            return { count: 0 };
          }
          if (where.stok?.gte !== undefined && Number(barang.stok) < where.stok.gte) {
            return { count: 0 };
          }
          if (data.stok?.increment !== undefined) {
            barang.stok = Number((barang.stok + data.stok.increment).toFixed(3));
          }
          if (data.stok?.decrement !== undefined) {
            barang.stok = Number((barang.stok - data.stok.decrement).toFixed(3));
          }
          if (data.hargaModal !== undefined) {
            barang.hargaModal = data.hargaModal;
          }
          return { count: 1 };
        }),
        update: vi.fn(async ({ data }) => {
          if (data.stok?.increment !== undefined) {
            barang.stok = Number((barang.stok + data.stok.increment).toFixed(3));
          }
          if (data.stok?.decrement !== undefined) {
            barang.stok = Number((barang.stok - data.stok.decrement).toFixed(3));
          }
          if (data.hargaModal !== undefined) {
            barang.hargaModal = data.hargaModal;
          }
          return { ...barang };
        }),
      },
      barangMasuk: {
        findFirst: vi.fn(async ({ where }) => {
          const matches = incoming
            .filter((item) => item.barangId === where.barangId)
            .sort((a, b) => new Date(b.tanggal) - new Date(a.tanggal));
          return matches[0] ? { tanggal: new Date(matches[0].tanggal) } : null;
        }),
        create: vi.fn(async ({ data }) => {
          const duplicate = incoming.find((item) => (
            item.supplierId === data.supplierId
            && item.noFakturSupplier === data.noFakturSupplier
          ));
          if (duplicate) {
            const error = new Error('Unique constraint failed');
            error.code = 'P2002';
            throw error;
          }
          const record = { id: `masuk-${incoming.length + 1}`, ...data };
          incoming.push(record);
          return record;
        }),
      },
      barangKeluar: {
        create: vi.fn(async ({ data }) => {
          const record = {
            id: `keluar-${outgoing.length + 1}`,
            ...data,
            barang: { id: barang.id, seri: barang.seri },
            dicatatOleh: { id: data.dicatatOlehId, nama: users[data.dicatatOlehId]?.nama || 'Admin' },
          };
          outgoing.push(record);
          return record;
        }),
      },
      pengajuanHapus: {
        findFirst: vi.fn(async ({ where }) => pendingDeletions.find((item) => (
          item.entitas === where.entitas
          && item.entitasId === where.entitasId
          && item.status === where.status
        )) || null),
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

  it('rejects unauthenticated requests with 401', async () => {
    const masuk = await request(app).post('/api/stok/barang-masuk').send({});
    const keluar = await request(app).post('/api/stok/barang-keluar').send({});
    const riwayat = await request(app).get('/api/stok/pergerakan');

    expect(masuk.status).toBe(401);
    expect(keluar.status).toBe(401);
    expect(riwayat.status).toBe(401);
  });

  it('enforces role-based access control on stock endpoints', async () => {
    for (const userId of ['approver-1', 'kasir-1', 'teknisi-1']) {
      const masuk = await request(app)
        .post('/api/stok/barang-masuk')
        .set(withSession(userId))
        .send({
          supplierId: 'supplier-1',
          barangId: 'barang-1',
          tanggal: '2026-12-12',
          noFakturSupplier: 'F-2026-403',
          jumlah: 1,
          hargaModal: 100,
        });
      expect(masuk.status, `barang-masuk ${userId}`).toBe(403);

      const keluar = await request(app)
        .post('/api/stok/barang-keluar')
        .set(withSession(userId))
        .send({
          barangId: 'barang-1',
          tanggal: '2026-12-12',
          jumlah: 1,
          alasan: 'RUSAK',
        });
      expect(keluar.status, `barang-keluar ${userId}`).toBe(403);
    }

    for (const userId of ['kasir-1', 'teknisi-1']) {
      const riwayat = await request(app)
        .get('/api/stok/pergerakan')
        .set(withSession(userId));
      expect(riwayat.status, `pergerakan ${userId}`).toBe(403);
    }

    const riwayatApprover = await request(app)
      .get('/api/stok/pergerakan')
      .set(withSession('approver-1'));
    expect(riwayatApprover.status).toBe(200);
  });

  it('adds inbound stock atomically and records an audit movement', async () => {
    const response = await request(app)
      .post('/api/stok/barang-masuk')
      .set(withSession('admin-1'))
      .send({
        supplierId: 'supplier-1',
        barangId: 'barang-1',
        tanggal: '2026-12-12',
        noFakturSupplier: 'F-2026-001',
        jumlah: 3.125,
        hargaModal: 125.5,
      });

    expect(response.status).toBe(201);
    expect(incoming).toHaveLength(1);
    expect(barang.stok).toBe(8.125);
    expect(barang.hargaModal).toBe(125.5);
    expect(movements[0]).toMatchObject({
      barangId: 'barang-1',
      penggunaId: 'admin-1',
      jumlah: 3.125,
      alasan: 'BARANG_MASUK',
      referensiTipe: 'BARANG_MASUK',
      referensiId: 'masuk-1',
    });
    expect(logs).toHaveLength(1);
  });

  it('subtracts outgoing stock and rejects insufficient stock with remaining stock message', async () => {
    const outgoingRes = await request(app)
      .post('/api/stok/barang-keluar')
      .set(withSession('admin-1'))
      .send({
        barangId: 'barang-1',
        tanggal: '2026-12-12',
        jumlah: 2,
        alasan: 'DIPAKAI_INTERNAL',
        keterangan: '  Kebutuhan internal toko  ',
      });

    expect(outgoingRes.status).toBe(201);
    expect(barang.stok).toBe(3);
    expect(outgoing).toHaveLength(1);
    expect(outgoing[0]).toMatchObject({
      barangId: 'barang-1',
      dicatatOlehId: 'admin-1',
      jumlah: 2,
      alasan: 'DIPAKAI_INTERNAL',
      keterangan: 'Kebutuhan internal toko',
    });
    expect(outgoingRes.body.barangKeluar.id).toBe(outgoing[0].id);
    expect(movements[0].jumlah).toBe(-2);
    expect(movements[0].referensiTipe).toBe('BARANG_KELUAR');
    expect(movements[0].referensiId).toBe(outgoing[0].id);

    const warrantyRes = await request(app)
      .post('/api/stok/barang-keluar')
      .set(withSession('admin-1'))
      .send({
        barangId: 'barang-1',
        tanggal: '2026-12-12',
        jumlah: 1,
        alasan: 'GARANSI',
        keterangan: '   ',
      });
    expect(warrantyRes.status).toBe(201);
    expect(outgoing[1]).toMatchObject({
      alasan: 'GARANSI',
      keterangan: null,
    });
    expect(movements[1].referensiId).toBe(outgoing[1].id);
    expect(barang.stok).toBe(2);

    const insufficient = await request(app)
      .post('/api/stok/barang-keluar')
      .set(withSession('admin-1'))
      .send({
        barangId: 'barang-1',
        tanggal: '2026-12-12',
        jumlah: 99,
        alasan: 'RUSAK',
      });

    expect(insufficient.status).toBe(409);
    expect(insufficient.body.pesan).toContain('Sisa stok: 2');
    expect(barang.stok).toBe(2);
  });

  it('rejects duplicate invoice per supplier and future dates (WIB)', async () => {
    const first = await request(app)
      .post('/api/stok/barang-masuk')
      .set(withSession('admin-1'))
      .send({
        supplierId: 'supplier-1',
        barangId: 'barang-1',
        tanggal: '2026-12-12',
        noFakturSupplier: 'F-DUP-001',
        jumlah: 1,
        hargaModal: 100,
      });
    expect(first.status).toBe(201);

    const duplicate = await request(app)
      .post('/api/stok/barang-masuk')
      .set(withSession('admin-1'))
      .send({
        supplierId: 'supplier-1',
        barangId: 'barang-1',
        tanggal: '2026-12-13',
        noFakturSupplier: 'F-DUP-001',
        jumlah: 1,
        hargaModal: 120,
      });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.pesan).toContain('faktur');

    const todayWib = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const tomorrowDate = new Date(`${todayWib}T00:00:00.000Z`);
    tomorrowDate.setUTCDate(tomorrowDate.getUTCDate() + 1);
    const tomorrowWib = tomorrowDate.toISOString().slice(0, 10);

    const future = await request(app)
      .post('/api/stok/barang-masuk')
      .set(withSession('admin-1'))
      .send({
        supplierId: 'supplier-1',
        barangId: 'barang-1',
        tanggal: tomorrowWib,
        noFakturSupplier: 'F-FUTURE-001',
        jumlah: 1,
        hargaModal: 120,
      });
    expect(future.status).toBe(400);
    expect(future.body.pesan).toContain('WIB');
  });

  it('does not overwrite hargaModal when incoming invoice date is older than latest', async () => {
    const newer = await request(app)
      .post('/api/stok/barang-masuk')
      .set(withSession('admin-1'))
      .send({
        supplierId: 'supplier-1',
        barangId: 'barang-1',
        tanggal: '2026-12-20',
        noFakturSupplier: 'F-NEW-001',
        jumlah: 2,
        hargaModal: 200,
      });
    expect(newer.status).toBe(201);
    expect(barang.hargaModal).toBe(200);
    expect(barang.stok).toBe(7);

    const older = await request(app)
      .post('/api/stok/barang-masuk')
      .set(withSession('admin-1'))
      .send({
        supplierId: 'supplier-1',
        barangId: 'barang-1',
        tanggal: '2026-12-10',
        noFakturSupplier: 'F-OLD-001',
        jumlah: 3,
        hargaModal: 110,
      });
    expect(older.status).toBe(201);
    expect(barang.stok).toBe(10);
    expect(barang.hargaModal).toBe(200);
    expect(incoming[1].hargaModal).toBe(110);
  });

  it('rejects stock transactions when item has a pending deletion request', async () => {
    pendingDeletions.push({
      id: 'pengajuan-1',
      entitas: 'Barang',
      entitasId: 'barang-1',
      status: 'MENUNGGU',
    });

    const masuk = await request(app)
      .post('/api/stok/barang-masuk')
      .set(withSession('admin-1'))
      .send({
        supplierId: 'supplier-1',
        barangId: 'barang-1',
        tanggal: '2026-12-12',
        noFakturSupplier: 'F-PENDING',
        jumlah: 1,
        hargaModal: 100,
      });
    expect(masuk.status).toBe(409);
    expect(masuk.body.pesan).toContain('pengajuan hapus');

    const keluar = await request(app)
      .post('/api/stok/barang-keluar')
      .set(withSession('admin-1'))
      .send({
        barangId: 'barang-1',
        tanggal: '2026-12-12',
        jumlah: 1,
        alasan: 'RUSAK',
      });
    expect(keluar.status).toBe(409);
    expect(keluar.body.pesan).toContain('pengajuan hapus');
    expect(incoming).toHaveLength(0);
    expect(outgoing).toHaveLength(0);
    expect(movements).toHaveLength(0);
  });

  it('rejects inactive items for inbound and outbound stock transactions', async () => {
    barang.aktif = false;

    const masuk = await request(app)
      .post('/api/stok/barang-masuk')
      .set(withSession('admin-1'))
      .send({
        supplierId: 'supplier-1',
        barangId: 'barang-1',
        tanggal: '2026-12-12',
        noFakturSupplier: 'F-NONAKTIF',
        jumlah: 2,
        hargaModal: 100,
      });
    expect(masuk.status).toBe(409);
    expect(masuk.body.pesan).toContain('dinonaktifkan');

    const keluar = await request(app)
      .post('/api/stok/barang-keluar')
      .set(withSession('admin-1'))
      .send({
        barangId: 'barang-1',
        tanggal: '2026-12-12',
        jumlah: 1,
        alasan: 'RUSAK',
      });
    expect(keluar.status).toBe(409);
    expect(keluar.body.pesan).toContain('dinonaktifkan');
    expect(incoming).toHaveLength(0);
    expect(movements).toHaveLength(0);
    expect(logs).toHaveLength(0);
  });

  it('rejects invalid outgoing reasons, invalid quantities, and more than 3 decimal places', async () => {
    const invalidReason = await request(app)
      .post('/api/stok/barang-keluar')
      .set(withSession('admin-1'))
      .send({
        barangId: 'barang-1',
        tanggal: '2026-12-12',
        jumlah: 1,
        alasan: 'PENJUALAN',
      });
    expect(invalidReason.status).toBe(400);

    for (const jumlah of [0, -1, 1.2345, 0.0001, 1e9]) {
      const invalidMasuk = await request(app)
        .post('/api/stok/barang-masuk')
        .set(withSession('admin-1'))
        .send({
          supplierId: 'supplier-1',
          barangId: 'barang-1',
          tanggal: '2026-12-12',
          noFakturSupplier: 'F-DEC',
          jumlah,
          hargaModal: 100,
        });
      expect(invalidMasuk.status, `masuk jumlah=${jumlah}`).toBe(400);

      const invalidKeluar = await request(app)
        .post('/api/stok/barang-keluar')
        .set(withSession('admin-1'))
        .send({
          barangId: 'barang-1',
          tanggal: '2026-12-12',
          jumlah,
          alasan: 'RUSAK',
        });
      expect(invalidKeluar.status, `keluar jumlah=${jumlah}`).toBe(400);
    }

    const invalidHargaModal = await request(app)
      .post('/api/stok/barang-masuk')
      .set(withSession('admin-1'))
      .send({
        supplierId: 'supplier-1',
        barangId: 'barang-1',
        tanggal: '2026-12-12',
        noFakturSupplier: 'F-HARGA',
        jumlah: 1,
        hargaModal: 100.123,
      });
    expect(invalidHargaModal.status).toBe(400);
  });

  it('hides hargaModal for multi-role users holding TEKNISI on stock responses', async () => {
    movements.push({
      id: 'movement-m1',
      tanggal: new Date('2026-12-11T12:00:00.000Z'),
      barangId: 'barang-1',
      penggunaId: 'admin-1',
      jumlah: 2,
      alasan: 'BARANG_MASUK',
      referensiTipe: 'BARANG_MASUK',
      referensiId: 'masuk-1',
      barang: { id: 'barang-1', seri: 'LAP-001', stok: 5, hargaModal: 100 },
      pengguna: { id: 'admin-1', nama: 'Admin' },
    });

    const historyRes = await request(app)
      .get('/api/stok/pergerakan')
      .set(withSession('approver-teknisi-1'));
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.pergerakan[0].barang).not.toHaveProperty('hargaModal');
    expect(historyRes.body.pergerakanStok[0].barang).not.toHaveProperty('hargaModal');

    const masukRes = await request(app)
      .post('/api/stok/barang-masuk')
      .set(withSession('admin-teknisi-1'))
      .send({
        supplierId: 'supplier-1',
        barangId: 'barang-1',
        tanggal: '2026-12-12',
        noFakturSupplier: 'F-TECH-001',
        jumlah: 1,
        hargaModal: 150,
      });
    expect(masukRes.status).toBe(201);
    expect(masukRes.body.barang).not.toHaveProperty('hargaModal');
    expect(masukRes.body.barangMasuk).not.toHaveProperty('hargaModal');
  });

  it('lists movement history with pagination', async () => {
    movements.push(
      {
        id: 'movement-a',
        tanggal: new Date('2026-12-10T12:00:00.000Z'),
        barangId: 'barang-1',
        penggunaId: 'admin-1',
        jumlah: 3,
        alasan: 'BARANG_MASUK',
        referensiTipe: 'BARANG_MASUK',
        referensiId: 'masuk-a',
      },
      {
        id: 'movement-b',
        tanggal: new Date('2026-12-11T12:00:00.000Z'),
        barangId: 'barang-1',
        penggunaId: 'admin-1',
        jumlah: -2,
        alasan: 'RUSAK',
        referensiTipe: 'BARANG_KELUAR',
        referensiId: 'barang-1',
      },
    );

    const response = await request(app)
      .get('/api/stok/pergerakan?barangId=barang-1&tanggalMulai=2026-12-10&tanggalSelesai=2026-12-11&page=1&limit=1')
      .set(withSession('admin-1'));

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
