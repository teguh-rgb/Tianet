import ExcelJS from 'exceljs';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../src/app.js';
import { createSessionToken } from '../src/utils/session.js';

function withSession(userId = 'admin-1') {
  return { Cookie: `sesi=${createSessionToken(userId)}` };
}

async function buildExcelBuffer(rows) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Data Barang');
  rows.forEach((row) => sheet.addRow(row));
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

function parseBinary(res, callback) {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
}

function buildZipWithDeclaredUncompressedSize(size) {
  const filename = Buffer.from('xl/data.xml');
  const localHeader = Buffer.alloc(30 + filename.length + 1);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt32LE(0, 14);
  localHeader.writeUInt32LE(1, 18);
  localHeader.writeUInt32LE(1, 22);
  localHeader.writeUInt16LE(filename.length, 26);
  filename.copy(localHeader, 30);
  localHeader[30 + filename.length] = 0x78;

  const centralHeader = Buffer.alloc(46 + filename.length);
  centralHeader.writeUInt32LE(0x02014b50, 0);
  centralHeader.writeUInt16LE(20, 4);
  centralHeader.writeUInt16LE(20, 6);
  centralHeader.writeUInt32LE(0, 16);
  centralHeader.writeUInt32LE(1, 20);
  centralHeader.writeUInt32LE(size, 24);
  centralHeader.writeUInt16LE(filename.length, 28);
  centralHeader.writeUInt32LE(0, 42);
  filename.copy(centralHeader, 46);

  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(1, 8);
  endRecord.writeUInt16LE(1, 10);
  endRecord.writeUInt32LE(centralHeader.length, 12);
  endRecord.writeUInt32LE(localHeader.length, 16);

  return Buffer.concat([localHeader, centralHeader, endRecord]);
}

describe('barang routes', () => {
  let prisma;
  let users;
  let kategoriList;
  let merekList;
  let satuanList;
  let lokasiList;
  let barangList;
  let pengajuanList;
  let logs;
  let barangMasukCountMap;
  let pergerakanStokCountMap;

  function hydrateBarang(item) {
    if (!item) return null;
    return {
      ...item,
      kategori: kategoriList.find((k) => k.id === item.kategoriId) || null,
      merek: merekList.find((m) => m.id === item.merekId) || null,
      satuan: satuanList.find((s) => s.id === item.satuanId) || null,
      lokasi: lokasiList.find((l) => l.id === item.lokasiId) || null,
    };
  }

  function hydratePengajuan(p) {
    if (!p) return null;
    const pengaju = users.find((u) => u.id === p.pengajuId);
    const penyetuju = p.penyetujuId ? users.find((u) => u.id === p.penyetujuId) : null;
    return {
      ...p,
      pengaju: pengaju ? { id: pengaju.id, nama: pengaju.nama, username: pengaju.username } : null,
      penyetuju: penyetuju ? { id: penyetuju.id, nama: penyetuju.nama, username: penyetuju.username } : null,
    };
  }

  function matchStringFilter(actual, filter) {
    if (!filter) return true;
    if (typeof filter === 'string') return actual === filter;
    if (filter.equals !== undefined) {
      return filter.mode === 'insensitive'
        ? String(actual || '').toLowerCase() === String(filter.equals).toLowerCase()
        : actual === filter.equals;
    }
    if (filter.contains !== undefined) {
      return filter.mode === 'insensitive'
        ? String(actual || '').toLowerCase().includes(String(filter.contains).toLowerCase())
        : String(actual || '').includes(String(filter.contains));
    }
    return true;
  }

  function matchBarangWhere(item, where = {}) {
    if (!where) return true;
    if (where.AND) {
      if (!where.AND.every((clause) => matchBarangWhere(item, clause))) return false;
    }
    if (where.OR) {
      if (!where.OR.some((clause) => matchBarangWhere(item, clause))) return false;
    }
    if (where.id && !matchStringFilter(item.id, where.id)) return false;
    if (where.seri && !matchStringFilter(item.seri, where.seri)) return false;
    if (where.spesifikasi && !matchStringFilter(item.spesifikasi, where.spesifikasi)) return false;
    if (where.kategoriId && item.kategoriId !== where.kategoriId) return false;
    if (where.merekId && item.merekId !== where.merekId) return false;
    if (where.lokasiId && item.lokasiId !== where.lokasiId) return false;
    if (where.kondisi && item.kondisi !== where.kondisi) return false;
    if (where.status && !matchStringFilter(item.status, where.status)) return false;
    if (where.aktif !== undefined && item.aktif !== where.aktif) return false;
    if (where.kategori?.nama) {
      const kat = kategoriList.find((k) => k.id === item.kategoriId);
      if (!kat || !matchStringFilter(kat.nama, where.kategori.nama)) return false;
    }
    if (where.merek?.nama) {
      const mrk = merekList.find((m) => m.id === item.merekId);
      if (!mrk || !matchStringFilter(mrk.nama, where.merek.nama)) return false;
    }
    return true;
  }

  beforeEach(() => {
    process.env.JWT_SECRET = 'test-secret-that-is-long-enough-123456';
    process.env.COOKIE_SECURE = 'false';

    users = [
      { id: 'approver-1', nama: 'Approver', username: 'approver', aktif: true, peran: [{ peran: { kode: 'APPROVER' } }] },
      { id: 'admin-1', nama: 'Admin', username: 'admin', aktif: true, peran: [{ peran: { kode: 'ADMIN' } }] },
      {
        id: 'admin-approver-1',
        nama: 'Admin Approver',
        username: 'admin-approver',
        aktif: true,
        peran: [{ peran: { kode: 'ADMIN' } }, { peran: { kode: 'APPROVER' } }],
      },
      { id: 'kasir-1', nama: 'Kasir', username: 'kasir', aktif: true, peran: [{ peran: { kode: 'KASIR' } }] },
      { id: 'teknisi-1', nama: 'Teknisi', username: 'teknisi', aktif: true, peran: [{ peran: { kode: 'TEKNISI' } }] },
    ];

    kategoriList = [
      { id: 'kat-1', nama: 'Laptop', aktif: true },
      { id: 'kat-2', nama: 'Komponen', aktif: true },
      { id: 'kat-3', nama: 'Kategori Nonaktif', aktif: false },
    ];
    merekList = [
      { id: 'mrk-1', nama: 'ASUS', aktif: true },
      { id: 'mrk-2', nama: 'Lenovo', aktif: true },
      { id: 'mrk-3', nama: 'Merek Nonaktif', aktif: false },
    ];
    satuanList = [
      { id: 'sat-1', nama: 'unit', aktif: true },
      { id: 'sat-2', nama: 'meter', aktif: true },
      { id: 'sat-3', nama: 'Satuan Nonaktif', aktif: false },
    ];
    lokasiList = [
      { id: 'lok-1', nama: 'Gudang Utama', aktif: true },
      { id: 'lok-2', nama: 'Etalase', aktif: true },
      { id: 'lok-3', nama: 'Lokasi Nonaktif', aktif: false },
    ];

    barangList = [
      {
        id: 'brg-1',
        kategoriId: 'kat-1',
        merekId: 'mrk-1',
        satuanId: 'sat-1',
        lokasiId: 'lok-1',
        seri: 'ASUS VivoBook 14',
        kondisi: 'BARU',
        status: 'TERSEDIA',
        spesifikasi: 'i5 16GB 512GB',
        hargaModal: '7500000.00',
        hargaJual: '8900000.00',
        stok: '4.000',
        garansiBulan: 12,
        stokMinimum: '1.000',
        aktif: true,
        dibuatPada: new Date('2026-12-10T10:00:00.000Z'),
        diubahPada: new Date('2026-12-10T10:00:00.000Z'),
      },
      {
        id: 'brg-2',
        kategoriId: 'kat-2',
        merekId: 'mrk-2',
        satuanId: 'sat-1',
        lokasiId: 'lok-2',
        seri: 'RAM DDR4 8GB',
        kondisi: 'SECOND',
        status: 'TERSEDIA',
        spesifikasi: '3200MHz',
        hargaModal: '250000.00',
        hargaJual: '350000.00',
        stok: '0.000',
        garansiBulan: 1,
        stokMinimum: '2.000',
        aktif: false,
        dibuatPada: new Date('2026-12-11T10:00:00.000Z'),
        diubahPada: new Date('2026-12-11T10:00:00.000Z'),
      },
    ];

    pengajuanList = [];
    logs = [];
    barangMasukCountMap = new Map();
    pergerakanStokCountMap = new Map();

    prisma = {
      pengguna: {
        findUnique: vi.fn(async ({ where }) => users.find((u) => u.id === where.id) || null),
      },
      kategori: {
        findUnique: vi.fn(async ({ where }) => kategoriList.find((k) => k.id === where.id) || null),
        findMany: vi.fn(async ({ where } = {}) => (
          where?.aktif === true ? kategoriList.filter((item) => item.aktif) : kategoriList
        )),
      },
      merek: {
        findUnique: vi.fn(async ({ where }) => merekList.find((m) => m.id === where.id) || null),
        findMany: vi.fn(async ({ where } = {}) => (
          where?.aktif === true ? merekList.filter((item) => item.aktif) : merekList
        )),
      },
      satuan: {
        findUnique: vi.fn(async ({ where }) => satuanList.find((s) => s.id === where.id) || null),
        findMany: vi.fn(async ({ where } = {}) => (
          where?.aktif === true ? satuanList.filter((item) => item.aktif) : satuanList
        )),
      },
      lokasi: {
        findUnique: vi.fn(async ({ where }) => lokasiList.find((l) => l.id === where.id) || null),
        findMany: vi.fn(async ({ where } = {}) => (
          where?.aktif === true ? lokasiList.filter((item) => item.aktif) : lokasiList
        )),
      },
      barang: {
        count: vi.fn(async ({ where } = {}) => barangList.filter((b) => matchBarangWhere(b, where)).length),
        findMany: vi.fn(async ({ where, skip = 0, take = 20 } = {}) => barangList
          .filter((b) => matchBarangWhere(b, where))
          .slice()
          .reverse()
          .slice(skip, skip + take)
          .map(hydrateBarang)),
        findUnique: vi.fn(async ({ where }) => hydrateBarang(barangList.find((b) => b.id === where.id) || null)),
        create: vi.fn(async ({ data }) => {
          const record = {
            id: `brg-${barangList.length + 1}`,
            ...data,
            hargaModal: data.hargaModal == null ? null : String(data.hargaModal),
            hargaJual: String(data.hargaJual),
            stok: String(data.stok ?? 0),
            stokMinimum: data.stokMinimum == null ? null : String(data.stokMinimum),
            dibuatPada: new Date(),
            diubahPada: new Date(),
          };
          barangList.push(record);
          return hydrateBarang(record);
        }),
        update: vi.fn(async ({ where, data }) => {
          const index = barangList.findIndex((b) => b.id === where.id);
          if (index === -1) throw { code: 'P2025' };
          const updated = {
            ...barangList[index],
            ...data,
            ...(data.hargaModal !== undefined
              ? { hargaModal: data.hargaModal == null ? null : String(data.hargaModal) }
              : {}),
            ...(data.hargaJual !== undefined ? { hargaJual: String(data.hargaJual) } : {}),
            ...(data.stok !== undefined ? { stok: String(data.stok) } : {}),
            ...(data.stokMinimum !== undefined
              ? { stokMinimum: data.stokMinimum == null ? null : String(data.stokMinimum) }
              : {}),
            diubahPada: new Date(),
          };
          barangList[index] = updated;
          return hydrateBarang(updated);
        }),
        delete: vi.fn(async ({ where }) => {
          const index = barangList.findIndex((b) => b.id === where.id);
          if (index === -1) throw { code: 'P2025' };
          const [removed] = barangList.splice(index, 1);
          return removed;
        }),
      },
      barangMasuk: {
        count: vi.fn(async ({ where }) => barangMasukCountMap.get(where.barangId) || 0),
      },
      pergerakanStok: {
        count: vi.fn(async ({ where }) => pergerakanStokCountMap.get(where.barangId) || 0),
      },
      pengajuanHapus: {
        findFirst: vi.fn(async ({ where }) => pengajuanList.find((p) => (
          p.entitas === where.entitas
          && p.entitasId === where.entitasId
          && p.status === where.status
        )) || null),
        findUnique: vi.fn(async ({ where }) => pengajuanList.find((p) => p.id === where.id) || null),
        create: vi.fn(async ({ data }) => {
          const record = {
            id: `pengajuan-${pengajuanList.length + 1}`,
            penyetujuId: null,
            waktu: new Date(),
            dibuatPada: new Date(),
            diubahPada: new Date(),
            ...data,
          };
          pengajuanList.push(record);
          return hydratePengajuan(record);
        }),
        update: vi.fn(async ({ where, data }) => {
          const target = pengajuanList.find((p) => p.id === where.id);
          Object.assign(target, data, { diubahPada: new Date() });
          return hydratePengajuan(target);
        }),
        count: vi.fn(async ({ where } = {}) => pengajuanList.filter((p) => (
          (!where.entitas || p.entitas === where.entitas)
          && (!where.status || p.status === where.status)
          && (!where.entitasId || p.entitasId === where.entitasId)
        )).length),
        findMany: vi.fn(async ({ where, skip = 0, take = 20 } = {}) => pengajuanList
          .filter((p) => (
            (!where.entitas || p.entitas === where.entitas)
            && (!where.status || p.status === where.status)
            && (!where.entitasId || p.entitasId === where.entitasId)
          ))
          .slice()
          .reverse()
          .slice(skip, skip + take)
          .map(hydratePengajuan)),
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
          .slice(skip, skip + take)
          .map((l) => ({
            ...l,
            pengguna: { id: l.penggunaId, nama: 'Aktor Uji' },
          }))),
      },
      $transaction: vi.fn(async (callback) => callback(prisma)),
    };

    app.locals.prisma = prisma;
  });

  it('provides active master records for barang form dropdowns', async () => {
    const endpoints = [
      ['/api/kategori', 'kategori', 'kategori', ['kat-1', 'kat-2']],
      ['/api/merek', 'merek', 'merek', ['mrk-1', 'mrk-2']],
      ['/api/satuan', 'satuan', 'satuan', ['sat-1', 'sat-2']],
      ['/api/lokasi', 'lokasi', 'lokasi', ['lok-1', 'lok-2']],
    ];

    for (const [path, responseKey, modelName, expectedIds] of endpoints) {
      const result = await request(app)
        .get(path)
        .set(withSession('admin-1'));

      expect(result.status).toBe(200);
      expect(result.body[responseKey].map((item) => item.id)).toEqual(expectedIds);
      expect(prisma[modelName].findMany).toHaveBeenCalledWith({
        where: { aktif: true },
        orderBy: { nama: 'asc' },
        select: { id: true, nama: true },
      });
    }

    const denied = await request(app)
      .get('/api/kategori')
      .set(withSession('kasir-1'));
    expect(denied.status).toBe(403);

    const approverDenied = await request(app)
      .get('/api/kategori')
      .set(withSession('approver-1'));
    expect(approverDenied.status).toBe(403);
  });

  it('supports status metadata, compatible filters, sorting, pagination, and cost-price protection', async () => {
    const filtered = await request(app)
      .get('/api/barang?search=VivoBook&kategori=Laptop&aktif=true&page=1&limit=10')
      .set(withSession('admin-1'));

    expect(filtered.status).toBe(200);
    expect(filtered.body.barang).toHaveLength(1);
    expect(filtered.body.barang[0].id).toBe('brg-1');
    expect(filtered.body.barang[0].hargaModal).toBe('7500000.00');
    expect(filtered.body.barang[0].statusAktif).toEqual({ kode: 'AKTIF', label: 'Aktif' });
    expect(filtered.body.paginasi).toEqual({
      halaman: 1,
      batas: 10,
      total: 1,
      totalHalaman: 1,
    });

    const techList = await request(app)
      .get('/api/barang')
      .set(withSession('teknisi-1'));
    expect(techList.status).toBe(200);
    expect(techList.body.barang.map((item) => item.id)).toEqual(['brg-1']);
    expect(techList.body.barang[0]).not.toHaveProperty('hargaModal');
    expect(techList.body.barang[0].statusAktif).toEqual({ kode: 'AKTIF', label: 'Aktif' });
    expect(techList.body.paginasi).toMatchObject({ halaman: 1, batas: 20 });
    expect(prisma.barang.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      orderBy: [{ dibuatPada: 'desc' }, { id: 'desc' }],
    }));

    const inactiveList = await request(app)
      .get('/api/barang?aktif=false')
      .set(withSession('admin-1'));
    expect(inactiveList.status).toBe(200);
    expect(inactiveList.body.barang.map((item) => item.id)).toEqual(['brg-2']);
    expect(inactiveList.body.barang[0].statusAktif).toEqual({ kode: 'NONAKTIF', label: 'Nonaktif' });

    const activeStatus = await request(app)
      .get('/api/barang?status=aktif')
      .set(withSession('admin-1'));
    expect(activeStatus.body.barang.map((item) => item.id)).toEqual(['brg-1']);

    const inactiveStatus = await request(app)
      .get('/api/barang?status=nonaktif')
      .set(withSession('admin-1'));
    expect(inactiveStatus.body.barang.map((item) => item.id)).toEqual(['brg-2']);

    const allStatuses = await request(app)
      .get('/api/barang?status=semua&statusBarang=TERSEDIA')
      .set(withSession('admin-1'));
    expect(allStatuses.body.barang).toHaveLength(2);
    expect(allStatuses.body.barang.map((item) => item.statusAktif.kode).sort())
      .toEqual(['AKTIF', 'NONAKTIF']);

    const legacyBusinessStatus = await request(app)
      .get('/api/barang?status=TERSEDIA&aktif=true')
      .set(withSession('admin-1'));
    expect(legacyBusinessStatus.body.barang.map((item) => item.id)).toEqual(['brg-1']);

    const invalidStatus = await request(app)
      .get('/api/barang?status=tidak-valid')
      .set(withSession('admin-1'));
    expect(invalidStatus.status).toBe(400);

    const techDetail = await request(app)
      .get('/api/barang/brg-1')
      .set(withSession('teknisi-1'));
    expect(techDetail.status).toBe(200);
    expect(techDetail.body.barang).not.toHaveProperty('hargaModal');

    const notFound = await request(app)
      .get('/api/barang/tidak-ada')
      .set(withSession('kasir-1'));
    expect(notFound.status).toBe(404);

    const invalidPage = await request(app)
      .get('/api/barang?page=999999999999999999999')
      .set(withSession('admin-1'));
    expect(invalidPage.status).toBe(400);

    for (const query of [
      'limit=101',
      'page=9007199254740991&limit=2',
      'sortBy=tidakAda',
      'sortOrder=sideways',
      'sortBy=hargaModal',
      'sortBy=hargaBeli',
      'hargaModal=7500000',
    ]) {
      const invalidQuery = await request(app)
        .get(`/api/barang?${query}`)
        .set(withSession('teknisi-1'));
      expect(invalidQuery.status, query).toBe(400);
    }

    const explicitSort = await request(app)
      .get('/api/barang?status=semua&sortBy=seri&sortOrder=asc&limit=100')
      .set(withSession('kasir-1'));
    expect(explicitSort.status).toBe(200);
    expect(explicitSort.body.paginasi.batas).toBe(100);
    expect(prisma.barang.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      orderBy: [{ seri: 'asc' }, { id: 'desc' }],
      take: 100,
    }));

    const unauthenticated = await request(app).get('/api/barang');
    expect(unauthenticated.status).toBe(401);

    for (const [method, path] of [
      ['get', '/api/kategori'],
      ['get', '/api/barang/impor/template'],
      ['post', '/api/barang'],
      ['put', '/api/barang/brg-1'],
      ['patch', '/api/barang/brg-1'],
      ['post', '/api/barang/impor'],
      ['post', '/api/barang/brg-1/pengajuan-hapus'],
      ['get', '/api/barang/pengajuan-hapus'],
      ['patch', '/api/barang/pengajuan-hapus/pengajuan-1'],
      ['get', '/api/barang/brg-1/log'],
    ]) {
      const response = await request(app)[method](path);
      expect(response.status, `${method.toUpperCase()} ${path}`).toBe(401);
    }
  });

  it('creates and updates barang with audit logs and enforces write RBAC', async () => {
    for (const userId of ['approver-1', 'kasir-1', 'teknisi-1']) {
      const deniedCreate = await request(app)
        .post('/api/barang')
        .set(withSession(userId))
        .send({
          kategoriId: 'kat-1',
          merekId: 'mrk-1',
          satuanId: 'sat-1',
          lokasiId: 'lok-1',
          seri: 'Ditolak',
          kondisi: 'BARU',
          hargaJual: 100000,
        });
      expect(deniedCreate.status).toBe(403);

      const deniedUpdate = await request(app)
        .put('/api/barang/brg-1')
        .set(withSession(userId))
        .send({ status: 'PROMO' });
      expect(deniedUpdate.status).toBe(403);
    }

    const duplicateCreate = await request(app)
      .post('/api/barang')
      .set(withSession('admin-1'))
      .send({
        kategoriId: 'kat-1',
        merekId: 'mrk-1',
        satuanId: 'sat-1',
        lokasiId: 'lok-1',
        seri: '  asus   vivobook 14 ',
        kondisi: 'BARU',
        hargaJual: 8900000,
      });
    expect(duplicateCreate.status).toBe(409);
    expect(duplicateCreate.body.pesan).toContain('Barang aktif');

    const created = await request(app)
      .post('/api/barang')
      .set(withSession('admin-1'))
      .send({
        kategoriId: 'kat-1',
        merekId: 'mrk-1',
        satuanId: 'sat-1',
        lokasiId: 'lok-1',
        seri: 'ASUS ROG Strix',
        kondisi: 'BARU',
        spesifikasi: 'Ryzen 7',
        hargaModal: 15000000,
        hargaJual: 17500000,
        stok: 2.5,
        garansiBulan: 24,
        stokMinimum: 1,
      });

    expect(created.status).toBe(201);
    const createdId = created.body.barang.id;
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      penggunaId: 'admin-1',
      aksi: 'TAMBAH_BARANG',
      entitas: 'Barang',
      entitasId: createdId,
      dataSesudah: expect.objectContaining({
        seri: 'ASUS ROG Strix',
        hargaJual: '17500000',
        stok: '2.5',
      }),
    });

    const updated = await request(app)
      .put(`/api/barang/${createdId}`)
      .set(withSession('admin-1'))
      .send({
        hargaJual: 18000000,
        status: 'PROMO',
      });

    expect(updated.status).toBe(200);
    expect(updated.body.barang.statusAktif).toEqual({ kode: 'AKTIF', label: 'Aktif' });
    expect(logs).toHaveLength(2);
    expect(logs[1]).toMatchObject({
      penggunaId: 'admin-1',
      aksi: 'UBAH_BARANG',
      entitas: 'Barang',
      entitasId: createdId,
      dataSebelum: expect.objectContaining({ hargaJual: '17500000', status: 'TERSEDIA' }),
      dataSesudah: expect.objectContaining({ hargaJual: '18000000', status: 'PROMO' }),
    });

    const adminLogDenied = await request(app)
      .get(`/api/barang/${createdId}/log`)
      .set(withSession('admin-1'));
    expect(adminLogDenied.status).toBe(403);

    const approverLogs = await request(app)
      .get(`/api/barang/${createdId}/log`)
      .set(withSession('approver-1'));
    expect(approverLogs.status).toBe(200);
    expect(approverLogs.body.log).toHaveLength(2);
    expect(approverLogs.body.log.map((l) => l.aksi)).toEqual(['UBAH_BARANG', 'TAMBAH_BARANG']);
  });

  it('rejects duplicate updates but allows an item to retain its own normalized identity', async () => {
    const duplicateUpdate = await request(app)
      .put('/api/barang/brg-2')
      .set(withSession('admin-1'))
      .send({
        kategoriId: 'kat-1',
        merekId: 'mrk-1',
        seri: '  ASUS   VivoBook 14 ',
      });
    expect(duplicateUpdate.status).toBe(409);

    const ownIdentity = await request(app)
      .patch('/api/barang/brg-1')
      .set(withSession('admin-1'))
      .send({ seri: '  asus   vivobook 14 ' });
    expect(ownIdentity.status).toBe(200);
    expect(ownIdentity.body.barang.seri).toBe('asus   vivobook 14');

    const inactiveDuplicate = await request(app)
      .post('/api/barang')
      .set(withSession('admin-1'))
      .send({
        kategoriId: 'kat-2',
        merekId: 'mrk-2',
        satuanId: 'sat-1',
        lokasiId: 'lok-2',
        seri: ' ram   ddr4 8gb ',
        kondisi: 'SECOND',
        hargaJual: 350000,
      });
    expect(inactiveDuplicate.status).toBe(201);
  });

  it('rejects direct active-state changes and values exceeding database numeric precision', async () => {
    const inactiveCreate = await request(app)
      .post('/api/barang')
      .set(withSession('admin-1'))
      .send({
        kategoriId: 'kat-1',
        merekId: 'mrk-1',
        satuanId: 'sat-1',
        lokasiId: 'lok-1',
        seri: 'Nonaktif tanpa approval',
        kondisi: 'BARU',
        hargaJual: 100,
        aktif: false,
      });
    expect(inactiveCreate.status).toBe(400);

    const directDeactivate = await request(app)
      .put('/api/barang/brg-1')
      .set(withSession('admin-1'))
      .send({ aktif: false });
    expect(directDeactivate.status).toBe(400);
    expect(barangList.find((item) => item.id === 'brg-1').aktif).toBe(true);

    const invalidMoney = await request(app)
      .post('/api/barang')
      .set(withSession('admin-1'))
      .send({
        kategoriId: 'kat-1',
        merekId: 'mrk-1',
        satuanId: 'sat-1',
        lokasiId: 'lok-1',
        seri: 'Harga presisi salah',
        kondisi: 'BARU',
        hargaJual: 100.001,
      });
    expect(invalidMoney.status).toBe(400);

    const invalidStock = await request(app)
      .put('/api/barang/brg-1')
      .set(withSession('admin-1'))
      .send({ stok: 1.0001 });
    expect(invalidStock.status).toBe(400);
  });

  it('downloads Excel import template and imports valid rows while reporting group titles and invalid rows', async () => {
    const templateResponse = await request(app)
      .get('/api/barang/impor/template')
      .set(withSession('admin-1'))
      .buffer(true)
      .parse(parseBinary);
    expect(templateResponse.status).toBe(200);
    expect(templateResponse.headers['content-type']).toContain('spreadsheetml.sheet');

    const parsedWorkbook = new ExcelJS.Workbook();
    await parsedWorkbook.xlsx.load(templateResponse.body);
    expect(parsedWorkbook.worksheets.map((sheet) => sheet.name)).toEqual([
      'Data Barang',
      'Panduan & Contoh',
    ]);
    expect(parsedWorkbook.getWorksheet('Data Barang').rowCount).toBe(1);
    expect(parsedWorkbook.getWorksheet('Data Barang').getRow(1).values.slice(1, 5)).toEqual([
      'Kategori',
      'Merek',
      'Seri',
      'Kondisi',
    ]);
    const guideSheet = parsedWorkbook.getWorksheet('Panduan & Contoh');
    expect(guideSheet.getCell('A2').value).toContain('sesuaikan nama master');
    expect(guideSheet.rowCount).toBe(7);
    expect(guideSheet.getRow(5).getCell(3).value).toBe('Archer C6');
    expect(guideSheet.getRow(6).getCell(3).value).toBe('Kabel LAN CAT6 10 m');
    expect(guideSheet.getRow(7).getCell(3).value).toBe('TL-SG1008D');

    const uploadBuffer = await buildExcelBuffer([
      ['Kategori', 'Merek', 'Seri', 'Kondisi', 'Satuan', 'Lokasi', 'Status', 'Spesifikasi', 'Harga Modal', 'Harga Jual', 'Stok', 'Garansi (Bulan)', 'Stok Minimum'],
      ['== KELOMPOK LAPTOP =='],
      ['Laptop', 'ASUS', 'ASUS ZenBook 14', 'BARU', 'unit', 'Gudang Utama', 'TERSEDIA', 'OLED 16GB', 12000000, 14500000, 3, 24, 1],
      ['KategoriTidakAda', 'ASUS', 'Barang Invalid', 'SALAH_KONDISI', 'unit', 'Gudang Utama', '', '', -10, -5, 1, 1.5, 0],
    ]);

    const importResponse = await request(app)
      .post('/api/barang/impor')
      .set(withSession('admin-1'))
      .attach('file', uploadBuffer, 'stok.xlsx');

    expect(importResponse.status).toBe(200);
    expect(importResponse.body.ringkasan).toEqual({
      totalBarisDiproses: 2,
      berhasil: 1,
      gagal: 1,
      judulKelompok: 1,
    });
    expect(importResponse.body.barangBerhasil).toHaveLength(1);
    expect(importResponse.body.barangBerhasil[0].seri).toBe('ASUS ZenBook 14');
    expect(importResponse.body.barangBerhasil[0].statusAktif)
      .toEqual({ kode: 'AKTIF', label: 'Aktif' });
    expect(importResponse.body.barisJudulKelompok).toEqual([
      { baris: 2, judul: '== KELOMPOK LAPTOP ==' },
    ]);
    expect(importResponse.body.barisGagal).toHaveLength(1);
    expect(importResponse.body.barisGagal[0].baris).toBe(4);
    expect(importResponse.body.barisGagal[0].alasan).toContain('Kategori');
    expect(importResponse.body.barisGagal[0].alasan).toContain('Kondisi');
    expect(importResponse.body.barisGagal[0].alasan).toContain('Harga Jual');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(logs).toHaveLength(1);
    expect(logs[0].aksi).toBe('IMPOR_BARANG');

    const csvResponse = await request(app)
      .post('/api/barang/impor')
      .set(withSession('admin-1'))
      .attach('file', Buffer.from('kolom,nilai'), 'stok.csv');
    expect(csvResponse.status).toBe(400);
    expect(csvResponse.body).toEqual({ pesan: 'Format file harus .xlsx.' });

    const mimeMismatch = await request(app)
      .post('/api/barang/impor')
      .set(withSession('admin-1'))
      .attach('file', uploadBuffer, {
        filename: 'stok.xlsx',
        contentType: 'text/csv',
      });
    expect(mimeMismatch.status).toBe(400);
    expect(mimeMismatch.body).toEqual({ pesan: 'Tipe file harus Excel (.xlsx).' });

    const approverDenied = await request(app)
      .get('/api/barang/impor/template')
      .set(withSession('approver-1'));
    expect(approverDenied.status).toBe(403);

    const deniedImport = await request(app)
      .post('/api/barang/impor')
      .set(withSession('approver-1'))
      .attach('file', uploadBuffer, 'stok.xlsx');
    expect(deniedImport.status).toBe(403);
  });

  it('uses centralized header aliases and selects the named data sheet before the fallback sheet', async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet('Panduan & Contoh').addRows([
      ['Kategori', 'Merek', 'Seri', 'Kondisi', 'Satuan', 'Lokasi', 'Harga Jual'],
      ['Laptop', 'ASUS', 'Baris Panduan Tidak Diimpor', 'BARU', 'unit', 'Gudang Utama', 1],
    ]);
    workbook.addWorksheet('Data Barang').addRows([
      ['Kategori', 'Merek', 'Nama Barang', 'Kondisi', 'Satuan', 'Lokasi Simpan', 'HargaModal', 'HargaJual', 'Garansi'],
      ['Komponen', 'Lenovo', 'Kabel USB-C 1 m', 'BARU', 'unit', 'Etalase', 50000, 85000, 6],
    ]);
    const response = await request(app)
      .post('/api/barang/impor')
      .set(withSession('admin-1'))
      .attach('file', Buffer.from(await workbook.xlsx.writeBuffer()), 'alias.xlsx');

    expect(response.status).toBe(200);
    expect(response.body.ringkasan).toMatchObject({ berhasil: 1, gagal: 0 });
    expect(response.body.barangBerhasil[0]).toMatchObject({
      seri: 'Kabel USB-C 1 m',
      hargaJual: '85000',
    });

    const fallbackWorkbook = new ExcelJS.Workbook();
    fallbackWorkbook.addWorksheet('Sheet1').addRows([
      ['Kategori', 'Merek', 'Seri/Nama', 'Kondisi', 'Satuan', 'Lokasi', 'Harga Jual'],
      ['Komponen', 'Lenovo', 'Adaptor USB-C 65W', 'BARU', 'unit', 'Etalase', 250000],
    ]);
    const fallbackResponse = await request(app)
      .post('/api/barang/impor')
      .set(withSession('admin-1'))
      .attach('file', Buffer.from(await fallbackWorkbook.xlsx.writeBuffer()), 'fallback.xlsx');

    expect(fallbackResponse.status).toBe(200);
    expect(fallbackResponse.body.barangBerhasil[0].seri).toBe('Adaptor USB-C 65W');
  });

  it('reports database and workbook duplicate identities as row errors while importing valid rows', async () => {
    const response = await request(app)
      .post('/api/barang/impor')
      .set(withSession('admin-1'))
      .attach('file', await buildExcelBuffer([
        ['Kategori', 'Merek', 'Seri', 'Kondisi', 'Satuan', 'Lokasi', 'Harga Jual'],
        ['Laptop', 'ASUS', ' asus   vivobook 14 ', 'BARU', 'unit', 'Gudang Utama', 100],
        ['Komponen', 'Lenovo', 'Kabel USB-C 2 m', 'BARU', 'unit', 'Etalase', 200],
        ['Komponen', 'Lenovo', ' kabel   usb-c 2 m ', 'BARU', 'unit', 'Etalase', 250],
      ]), 'duplikat.xlsx');

    expect(response.status).toBe(200);
    expect(response.body.ringkasan).toEqual({
      totalBarisDiproses: 3,
      berhasil: 1,
      gagal: 2,
      judulKelompok: 0,
    });
    expect(response.body.barisGagal.map((row) => row.baris)).toEqual([2, 4]);
    expect(response.body.barisGagal.every((row) => row.alasan.includes('Barang aktif'))).toBe(true);
    expect(response.body.barangBerhasil.map((row) => row.seri)).toEqual(['Kabel USB-C 2 m']);
    expect(barangList.filter((item) => item.aktif)).toHaveLength(2);
  });

  it('rejects missing or duplicate required Excel headers and reports numeric errors per row', async () => {
    const missingHeader = await request(app)
      .post('/api/barang/impor')
      .set(withSession('admin-1'))
      .attach('file', await buildExcelBuffer([
        ['Kategori', 'Seri', 'Harga Jual'],
        ['Laptop', 'Laptop Uji', 100],
      ]), 'header-tidak-lengkap.xlsx');
    expect(missingHeader.status).toBe(400);
    expect(missingHeader.body.pesan).toContain('header');

    const duplicateHeader = await request(app)
      .post('/api/barang/impor')
      .set(withSession('admin-1'))
      .attach('file', await buildExcelBuffer([
        ['Kategori', 'Merek', 'Seri', 'Nama Barang', 'Kondisi', 'Satuan', 'Lokasi', 'Harga Jual'],
        ['Laptop', 'ASUS', 'Laptop Uji', 'Nama Kedua', 'BARU', 'unit', 'Gudang Utama', 100],
      ]), 'header-duplikat.xlsx');
    expect(duplicateHeader.status).toBe(400);

    const invalidNumeric = await request(app)
      .post('/api/barang/impor')
      .set(withSession('admin-1'))
      .attach('file', await buildExcelBuffer([
        ['Kategori', 'Merek', 'Seri', 'Kondisi', 'Satuan', 'Lokasi', 'Harga Modal', 'Harga Jual', 'Stok', 'Garansi (Bulan)', 'Stok Minimum'],
        ['Laptop', 'ASUS', 'Harga skala salah', 'BARU', 'unit', 'Gudang Utama', 10.001, 100, 1, 0, 0],
        ['Laptop', 'ASUS', 'Stok presisi salah', 'BARU', 'unit', 'Gudang Utama', 10, 100, 1.0001, 0, 0],
        ['Laptop', 'ASUS', 'Garansi melampaui Int32', 'BARU', 'unit', 'Gudang Utama', 10, 100, 1, 2147483648, 0],
      ]), 'angka-invalid.xlsx');
    expect(invalidNumeric.status).toBe(200);
    expect(invalidNumeric.body.ringkasan).toMatchObject({
      totalBarisDiproses: 3,
      berhasil: 0,
      gagal: 3,
    });
    expect(invalidNumeric.body.barisGagal.map((row) => row.alasan).join(' '))
      .toContain('presisi maksimum');
    expect(invalidNumeric.body.barisGagal.map((row) => row.alasan).join(' '))
      .toContain('batas maksimum sistem');
  });

  it('rejects imports with more than 5,000 data rows or an oversized upload', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Data Barang');
    sheet.addRow([
      'Kategori', 'Merek', 'Seri', 'Kondisi', 'Satuan', 'Lokasi', 'Harga Jual',
    ]);
    for (let row = 0; row < 5001; row += 1) {
      sheet.addRow(['baris tambahan']);
    }
    const tooManyRows = await request(app)
      .post('/api/barang/impor')
      .set(withSession('admin-1'))
      .attach('file', Buffer.from(await workbook.xlsx.writeBuffer()), 'banyak-baris.xlsx');
    expect(tooManyRows.status).toBe(400);
    expect(tooManyRows.body.pesan).toContain('5000');

    const tooLarge = await request(app)
      .post('/api/barang/impor')
      .set(withSession('admin-1'))
      .attach('file', Buffer.alloc((5 * 1024 * 1024) + 1), 'besar.xlsx');
    expect(tooLarge.status).toBe(400);
    expect(tooLarge.body).toEqual({ pesan: 'Ukuran file Excel maksimal 5 MB.' });

    const zipBomb = await request(app)
      .post('/api/barang/impor')
      .set(withSession('admin-1'))
      .attach('file', buildZipWithDeclaredUncompressedSize((64 * 1024 * 1024) + 1), 'zip-besar.xlsx');
    expect(zipBomb.status).toBe(400);
    expect(zipBomb.body).toEqual({ pesan: 'Isi file Excel hasil ekstrak maksimal 64 MB.' });
  });

  it('enforces pengajuan hapus workflow, Approver-only decision RBAC, and Restrict soft-delete fallback', async () => {
    const missingReason = await request(app)
      .post('/api/barang/brg-1/pengajuan-hapus')
      .set(withSession('admin-1'))
      .send({ alasan: '   ' });
    expect(missingReason.status).toBe(400);

    const submitted = await request(app)
      .post('/api/barang/brg-1/pengajuan-hapus')
      .set(withSession('admin-1'))
      .send({ alasan: 'Barang duplikat input' });
    expect(submitted.status).toBe(201);
    const pengajuanId = submitted.body.pengajuan.id;

    const duplicateSubmit = await request(app)
      .post('/api/barang/brg-1/pengajuan-hapus')
      .set(withSession('admin-1'))
      .send({ alasan: 'Pengajuan ulang' });
    expect(duplicateSubmit.status).toBe(409);

    const kasirListDenied = await request(app)
      .get('/api/barang/pengajuan-hapus')
      .set(withSession('kasir-1'));
    expect(kasirListDenied.status).toBe(403);

    const adminList = await request(app)
      .get('/api/barang/pengajuan-hapus?status=MENUNGGU')
      .set(withSession('admin-1'));
    expect(adminList.status).toBe(200);
    expect(adminList.body.pengajuan).toHaveLength(1);

    for (const userId of ['admin-1', 'kasir-1', 'teknisi-1']) {
      const deniedReview = await request(app)
        .patch(`/api/barang/pengajuan-hapus/${pengajuanId}`)
        .set(withSession(userId))
        .send({ status: 'DISETUJUI' });
      expect(deniedReview.status).toBe(403);
    }

    const approverCannotSubmitOwnApprovalRequest = await request(app)
      .post('/api/barang/brg-1/pengajuan-hapus')
      .set(withSession('approver-1'))
      .send({ alasan: 'Pengajuan oleh Approver' });
    expect(approverCannotSubmitOwnApprovalRequest.status).toBe(403);

    // Simulasikan relasi Restrict (BarangMasuk ada) -> harus soft delete (aktif = false)
    barangMasukCountMap.set('brg-1', 2);

    const approvedSoft = await request(app)
      .patch(`/api/barang/pengajuan-hapus/${pengajuanId}`)
      .set(withSession('approver-1'))
      .send({ status: 'DISETUJUI' });
    expect(approvedSoft.status).toBe(200);
    expect(approvedSoft.body.tindakanBarang).toBe('SOFT_DELETE');
    expect(approvedSoft.body.barang.aktif).toBe(false);
    expect(approvedSoft.body.barang.statusAktif)
      .toEqual({ kode: 'NONAKTIF', label: 'Nonaktif' });
    expect(barangList.find((b) => b.id === 'brg-1').aktif).toBe(false);

    const approveAgain = await request(app)
      .patch(`/api/barang/pengajuan-hapus/${pengajuanId}`)
      .set(withSession('approver-1'))
      .send({ status: 'DISETUJUI' });
    expect(approveAgain.status).toBe(409);

    // Barang baru tanpa relasi -> harus hard delete
    const createdClean = await request(app)
      .post('/api/barang')
      .set(withSession('admin-1'))
      .send({
        kategoriId: 'kat-1',
        merekId: 'mrk-1',
        satuanId: 'sat-1',
        lokasiId: 'lok-1',
        seri: 'Barang Bersih',
        kondisi: 'BARU',
        hargaJual: 500000,
      });
    const cleanId = createdClean.body.barang.id;

    const reqClean = await request(app)
      .post(`/api/barang/${cleanId}/pengajuan-hapus`)
      .set(withSession('admin-1'))
      .send({ alasan: 'Salah input' });

    const approvedHard = await request(app)
      .patch(`/api/barang/pengajuan-hapus/${reqClean.body.pengajuan.id}`)
      .set(withSession('approver-1'))
      .send({ status: 'DISETUJUI' });
    expect(approvedHard.status).toBe(200);
    expect(approvedHard.body.tindakanBarang).toBe('HARD_DELETE');
    expect(barangList.find((b) => b.id === cleanId)).toBeUndefined();

    // Setelah hard delete, log tetap tersimpan untuk Approver
    const cleanLogs = await request(app)
      .get(`/api/barang/${cleanId}/log`)
      .set(withSession('approver-1'));
    expect(cleanLogs.status).toBe(200);
    expect(cleanLogs.body.log.map((l) => l.aksi)).toEqual([
      'HAPUS_BARANG',
      'PENGAJUAN_HAPUS_BARANG',
      'TAMBAH_BARANG',
    ]);
  });

  it('blocks self-approval while allowing a different Approver to process the request', async () => {
    const submitted = await request(app)
      .post('/api/barang/brg-1/pengajuan-hapus')
      .set(withSession('admin-approver-1'))
      .send({ alasan: 'Pengajuan oleh pengguna dengan dua peran' });
    expect(submitted.status).toBe(201);

    for (const status of ['DISETUJUI', 'DITOLAK']) {
      const selfReview = await request(app)
        .patch(`/api/barang/pengajuan-hapus/${submitted.body.pengajuan.id}`)
        .set(withSession('admin-approver-1'))
        .send({ status });
      expect(selfReview.status).toBe(403);
      expect(selfReview.body.pesan).toContain('sendiri');
    }
    expect(pengajuanList[0].status).toBe('MENUNGGU');

    const otherReviewer = await request(app)
      .patch(`/api/barang/pengajuan-hapus/${submitted.body.pengajuan.id}`)
      .set(withSession('approver-1'))
      .send({ status: 'DITOLAK' });
    expect(otherReviewer.status).toBe(200);
  });

  it('allows Approver to reject pengajuan hapus without modifying barang', async () => {
    const reqDelete = await request(app)
      .post('/api/barang/brg-1/pengajuan-hapus')
      .set(withSession('admin-1'))
      .send({ alasan: 'Ingin dihapus' });

    const rejected = await request(app)
      .patch(`/api/barang/pengajuan-hapus/${reqDelete.body.pengajuan.id}`)
      .set(withSession('approver-1'))
      .send({ status: 'DITOLAK', catatan: 'Stok masih tersedia' });

    expect(rejected.status).toBe(200);
    expect(rejected.body.pengajuan.status).toBe('DITOLAK');
    expect(rejected.body.pengajuan.penyetujuId).toBe('approver-1');
    expect(barangList.find((b) => b.id === 'brg-1').aktif).toBe(true);
    expect(logs.map((l) => l.aksi)).toEqual([
      'PENGAJUAN_HAPUS_BARANG',
      'TOLAK_HAPUS_BARANG',
    ]);

    const processRejectedAgain = await request(app)
      .patch(`/api/barang/pengajuan-hapus/${reqDelete.body.pengajuan.id}`)
      .set(withSession('approver-1'))
      .send({ status: 'DISETUJUI' });
    expect(processRejectedAgain.status).toBe(409);
  });
});
