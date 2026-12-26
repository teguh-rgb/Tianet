const { z } = require('zod');
const {
  ALLOW_SELF_APPROVAL,
  BARANG_SORT_BY_ALLOWLIST,
  BARANG_SORT_ORDER_ALLOWLIST,
  BARANG_STATUS_FILTERS,
  DEFAULT_BARANG_SORT_BY,
  DEFAULT_BARANG_SORT_ORDER,
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
  DUPLICATE_BARANG_MESSAGE,
  LEGACY_BARANG_STATUS_FILTERS,
  MAX_LIMIT,
  normalizeBarangIdentity,
  statusMetadataFor,
} = require('../config/barang-policy');
const { HttpError } = require('../utils/http-error');
const { tulisLog } = require('../utils/log');
const { isValidNonNegativeDecimal } = require('../utils/decimal-validation');
const {
  KONDISI_VALUES,
  buildBarangTemplateWorkbook,
  parseBarangImportWorkbook,
} = require('../services/barang-impor.service');

const barangInclude = {
  kategori: { select: { id: true, nama: true } },
  merek: { select: { id: true, nama: true } },
  satuan: { select: { id: true, nama: true } },
  lokasi: { select: { id: true, nama: true } },
};

const positiveSafeIntegerQuery = z.string()
  .regex(/^[1-9]\d*$/)
  .refine((value) => Number.isSafeInteger(Number(value)));
const hargaSchema = z.number().refine((value) => isValidNonNegativeDecimal(value, 14, 2));
const stokSchema = z.number().refine((value) => isValidNonNegativeDecimal(value, 14, 3));
const garansiSchema = z.number().int().min(0).max(2147483647);
const barangStatusFilterValues = [
  ...BARANG_STATUS_FILTERS,
  ...LEGACY_BARANG_STATUS_FILTERS,
];

const listBarangQuerySchema = z.object({
  page: positiveSafeIntegerQuery.optional(),
  limit: positiveSafeIntegerQuery.optional(),
  sortBy: z.enum(BARANG_SORT_BY_ALLOWLIST).optional(),
  sortOrder: z.enum(BARANG_SORT_ORDER_ALLOWLIST).optional(),
  search: z.string().trim().min(1).optional(),
  kategoriId: z.string().trim().min(1).optional(),
  kategori: z.string().trim().min(1).optional(),
  merekId: z.string().trim().min(1).optional(),
  lokasiId: z.string().trim().min(1).optional(),
  kondisi: z.enum(KONDISI_VALUES).optional(),
  status: z.string().trim().min(1).max(64)
    .refine((value) => barangStatusFilterValues.some(
      (allowed) => allowed.toLowerCase() === value.toLowerCase(),
    ))
    .optional(),
  statusBarang: z.string().trim().min(1).max(64).optional(),
  aktif: z.enum(['true', 'false']).optional(),
}).strict().refine((query) => {
  if (!query.status || !query.aktif) return true;
  const status = query.status.toLowerCase();
  if (!BARANG_STATUS_FILTERS.includes(status)) return true;
  return status !== 'semua' && ((status === 'aktif') === (query.aktif === 'true'));
}).refine((query) => (
  !query.statusBarang
  || !query.status
  || BARANG_STATUS_FILTERS.includes(query.status.toLowerCase())
));

const createBarangSchema = z.object({
  kategoriId: z.string().trim().min(1),
  merekId: z.string().trim().min(1),
  satuanId: z.string().trim().min(1),
  lokasiId: z.string().trim().min(1),
  seri: z.string().trim().min(1).max(191),
  kondisi: z.enum(KONDISI_VALUES),
  status: z.string().trim().min(1).max(64).optional(),
  spesifikasi: z.string().trim().max(2000).nullable().optional(),
  hargaModal: hargaSchema.nullable().optional(),
  hargaJual: hargaSchema,
  stok: stokSchema.optional(),
  garansiBulan: garansiSchema.nullable().optional(),
  stokMinimum: stokSchema.nullable().optional(),
}).strict();

const updateBarangSchema = z.object({
  kategoriId: z.string().trim().min(1).optional(),
  merekId: z.string().trim().min(1).optional(),
  satuanId: z.string().trim().min(1).optional(),
  lokasiId: z.string().trim().min(1).optional(),
  seri: z.string().trim().min(1).max(191).optional(),
  kondisi: z.enum(KONDISI_VALUES).optional(),
  status: z.string().trim().min(1).max(64).optional(),
  spesifikasi: z.string().trim().max(2000).nullable().optional(),
  hargaModal: hargaSchema.nullable().optional(),
  hargaJual: hargaSchema.optional(),
  stok: stokSchema.optional(),
  garansiBulan: garansiSchema.nullable().optional(),
  stokMinimum: stokSchema.nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

const paginationQuerySchema = z.object({
  page: positiveSafeIntegerQuery.optional(),
  limit: positiveSafeIntegerQuery.optional(),
}).strict();

const createPengajuanHapusSchema = z.object({
  alasan: z.string().trim().min(1).max(500),
}).strict();

const listPengajuanQuerySchema = z.object({
  status: z.enum(['MENUNGGU', 'DISETUJUI', 'DITOLAK']).optional(),
  barangId: z.string().trim().min(1).optional(),
  page: positiveSafeIntegerQuery.optional(),
  limit: positiveSafeIntegerQuery.optional(),
}).strict();

const reviewPengajuanSchema = z.object({
  status: z.enum(['DISETUJUI', 'DITOLAK']),
  catatan: z.string().trim().min(1).max(500).optional(),
}).strict();

function snapshotBarang(barang) {
  if (!barang) return undefined;
  return {
    id: barang.id,
    kategoriId: barang.kategoriId,
    merekId: barang.merekId,
    satuanId: barang.satuanId,
    lokasiId: barang.lokasiId,
    seri: barang.seri,
    kondisi: barang.kondisi,
    status: barang.status,
    spesifikasi: barang.spesifikasi ?? null,
    hargaModal: barang.hargaModal == null ? null : String(barang.hargaModal),
    hargaJual: String(barang.hargaJual),
    stok: String(barang.stok),
    garansiBulan: barang.garansiBulan ?? null,
    stokMinimum: barang.stokMinimum == null ? null : String(barang.stokMinimum),
    aktif: barang.aktif,
  };
}

function parsePagination(query) {
  const page = Number(query.page || DEFAULT_PAGE);
  const limit = Number(query.limit || DEFAULT_LIMIT);
  if (limit > MAX_LIMIT) {
    throw new HttpError(400, `Batas data per halaman maksimal ${MAX_LIMIT}.`);
  }
  if (!Number.isSafeInteger((page - 1) * limit)) {
    throw new HttpError(400, 'Kombinasi halaman dan batas data tidak valid.');
  }
  return { page, limit };
}

function barangDenganStatus(barang) {
  if (!barang) return barang;
  return {
    ...barang,
    statusAktif: statusMetadataFor(barang.aktif),
  };
}

async function findDuplicateActiveBarang(tx, candidate, excludeId) {
  const activeBarang = await tx.barang.findMany({
    where: { aktif: true },
    select: {
      id: true,
      seri: true,
      merekId: true,
      kategoriId: true,
    },
  });
  const identity = normalizeBarangIdentity(candidate);
  return activeBarang.find((item) => (
    item.id !== excludeId && normalizeBarangIdentity(item) === identity
  ));
}

function buildPaginationMeta(page, limit, total) {
  return {
    halaman: page,
    batas: limit,
    total,
    totalHalaman: Math.ceil(total / limit),
  };
}

function mapDatabaseError(error) {
  if (error instanceof HttpError) throw error;
  if (error && error.code === 'P2003') {
    throw new HttpError(400, 'Referensi kategori, merek, satuan, atau lokasi tidak valid.');
  }
  if (error && error.code === 'P2025') {
    throw new HttpError(404, 'Data tidak ditemukan.');
  }
  if (error && error.code === 'P2034') {
    throw new HttpError(409, 'Data barang berubah bersamaan. Silakan coba lagi.');
  }
  throw error;
}

async function validateMasterReferences(tx, refs) {
  const checks = [
    ['kategoriId', tx.kategori, 'Kategori'],
    ['merekId', tx.merek, 'Merek'],
    ['satuanId', tx.satuan, 'Satuan'],
    ['lokasiId', tx.lokasi, 'Lokasi'],
  ];

  for (const [field, delegate, label] of checks) {
    const id = refs[field];
    if (id === undefined) continue;
    const record = await delegate.findUnique({
      where: { id },
      select: { id: true, aktif: true },
    });
    if (!record || !record.aktif) {
      throw new HttpError(400, `${label} tidak ditemukan atau tidak aktif.`);
    }
  }
}

async function tryDeleteOrSoftDeleteBarang(tx, barangId) {
  const [masukCount, gerakCount] = await Promise.all([
    tx.barangMasuk.count({ where: { barangId } }),
    tx.pergerakanStok.count({ where: { barangId } }),
  ]);

  if (masukCount > 0 || gerakCount > 0) {
    const updated = await tx.barang.update({
      where: { id: barangId },
      data: { aktif: false },
      include: barangInclude,
    });
    return { tindakanBarang: 'SOFT_DELETE', barang: updated };
  }

  const useSavepoint = typeof tx.$executeRawUnsafe === 'function';
  if (useSavepoint) {
    await tx.$executeRawUnsafe('SAVEPOINT before_delete_barang');
  }

  try {
    await tx.barang.delete({ where: { id: barangId } });
    if (useSavepoint) {
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT before_delete_barang');
    }
    return { tindakanBarang: 'HARD_DELETE', barang: null };
  } catch (error) {
    if (error && error.code === 'P2003') {
      if (useSavepoint) {
        await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT before_delete_barang');
      }
      const updated = await tx.barang.update({
        where: { id: barangId },
        data: { aktif: false },
        include: barangInclude,
      });
      return { tindakanBarang: 'SOFT_DELETE', barang: updated };
    }
    throw error;
  }
}

async function listBarang(request, response) {
  const parsed = listBarangQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Filter atau paginasi barang tidak valid.' });
  }

  const { page, limit } = parsePagination(parsed.data);
  const andFilters = [];

  if (parsed.data.search) {
    const search = parsed.data.search;
    andFilters.push({
      OR: [
        { id: { contains: search, mode: 'insensitive' } },
        { seri: { contains: search, mode: 'insensitive' } },
        { spesifikasi: { contains: search, mode: 'insensitive' } },
        { kategori: { nama: { contains: search, mode: 'insensitive' } } },
        { merek: { nama: { contains: search, mode: 'insensitive' } } },
      ],
    });
  }

  if (parsed.data.kategori) {
    andFilters.push({
      OR: [
        { kategoriId: parsed.data.kategori },
        { kategori: { nama: { equals: parsed.data.kategori, mode: 'insensitive' } } },
      ],
    });
  }

  const normalizedStatus = parsed.data.status?.toLowerCase();
  const statusIsActiveFilter = normalizedStatus
    ? BARANG_STATUS_FILTERS.includes(normalizedStatus)
    : false;
  const activeFilter = statusIsActiveFilter
    ? {
      aktif: normalizedStatus === 'semua'
        ? undefined
        : normalizedStatus === 'aktif',
    }
    : {
      aktif: parsed.data.aktif === undefined
        ? true
        : parsed.data.aktif === 'true',
    };
  const where = {
    ...(andFilters.length > 0 ? { AND: andFilters } : {}),
    ...(parsed.data.kategoriId ? { kategoriId: parsed.data.kategoriId } : {}),
    ...(parsed.data.merekId ? { merekId: parsed.data.merekId } : {}),
    ...(parsed.data.lokasiId ? { lokasiId: parsed.data.lokasiId } : {}),
    ...(parsed.data.kondisi ? { kondisi: parsed.data.kondisi } : {}),
    ...((statusIsActiveFilter ? parsed.data.statusBarang : parsed.data.status)
      ? {
        status: {
          equals: statusIsActiveFilter ? parsed.data.statusBarang : parsed.data.status,
          mode: 'insensitive',
        },
      }
      : {}),
    ...(activeFilter.aktif === undefined ? {} : { aktif: activeFilter.aktif }),
  };
  const sortBy = parsed.data.sortBy || DEFAULT_BARANG_SORT_BY;
  const sortOrder = parsed.data.sortOrder || DEFAULT_BARANG_SORT_ORDER;
  const orderBy = sortBy === 'id'
    ? [{ id: sortOrder }]
    : [{ [sortBy]: sortOrder }, { id: 'desc' }];

  const prisma = request.app.locals.prisma;
  const [total, barang] = await Promise.all([
    prisma.barang.count({ where }),
    prisma.barang.findMany({
      where,
      orderBy,
      skip: (page - 1) * limit,
      take: limit,
      include: barangInclude,
    }),
  ]);

  return response.status(200).json({
    barang: barang.map(barangDenganStatus),
    paginasi: buildPaginationMeta(page, limit, total),
  });
}

async function getBarangById(request, response) {
  const prisma = request.app.locals.prisma;
  const barang = await prisma.barang.findUnique({
    where: { id: request.params.id },
    include: barangInclude,
  });

  if (!barang) {
    return response.status(404).json({ pesan: 'Barang tidak ditemukan.' });
  }

  return response.status(200).json({ barang: barangDenganStatus(barang) });
}

async function createBarang(request, response) {
  const parsed = createBarangSchema.safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Data barang tidak valid.' });
  }

  const prisma = request.app.locals.prisma;
  try {
    const created = await prisma.$transaction(async (tx) => {
      await validateMasterReferences(tx, parsed.data);
      if (await findDuplicateActiveBarang(tx, parsed.data)) {
        throw new HttpError(409, DUPLICATE_BARANG_MESSAGE);
      }

      const barang = await tx.barang.create({
        data: {
          kategoriId: parsed.data.kategoriId,
          merekId: parsed.data.merekId,
          satuanId: parsed.data.satuanId,
          lokasiId: parsed.data.lokasiId,
          seri: parsed.data.seri,
          kondisi: parsed.data.kondisi,
          status: parsed.data.status || 'TERSEDIA',
          spesifikasi: parsed.data.spesifikasi ?? null,
          hargaModal: parsed.data.hargaModal ?? null,
          hargaJual: parsed.data.hargaJual,
          stok: parsed.data.stok ?? 0,
          garansiBulan: parsed.data.garansiBulan ?? null,
          stokMinimum: parsed.data.stokMinimum ?? null,
          aktif: true,
        },
        include: barangInclude,
      });

      await tulisLog(
        tx,
        request.user,
        'TAMBAH_BARANG',
        'Barang',
        barang.id,
        undefined,
        snapshotBarang(barang),
      );

      return barang;
    }, { isolationLevel: 'Serializable' });

    return response.status(201).json({ barang: barangDenganStatus(created) });
  } catch (error) {
    return mapDatabaseError(error);
  }
}

async function updateBarang(request, response) {
  const parsed = updateBarangSchema.safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Data perubahan barang tidak valid.' });
  }

  const prisma = request.app.locals.prisma;
  try {
    const updated = await prisma.$transaction(async (tx) => {
      const before = await tx.barang.findUnique({
        where: { id: request.params.id },
        include: barangInclude,
      });
      if (!before) {
        throw new HttpError(404, 'Barang tidak ditemukan.');
      }

      await validateMasterReferences(tx, parsed.data);
      const duplicateCandidate = {
        seri: parsed.data.seri === undefined ? before.seri : parsed.data.seri,
        merekId: parsed.data.merekId === undefined ? before.merekId : parsed.data.merekId,
        kategoriId: parsed.data.kategoriId === undefined ? before.kategoriId : parsed.data.kategoriId,
      };
      if (await findDuplicateActiveBarang(tx, duplicateCandidate, before.id)) {
        throw new HttpError(409, DUPLICATE_BARANG_MESSAGE);
      }

      const barang = await tx.barang.update({
        where: { id: before.id },
        data: {
          ...(parsed.data.kategoriId === undefined ? {} : { kategoriId: parsed.data.kategoriId }),
          ...(parsed.data.merekId === undefined ? {} : { merekId: parsed.data.merekId }),
          ...(parsed.data.satuanId === undefined ? {} : { satuanId: parsed.data.satuanId }),
          ...(parsed.data.lokasiId === undefined ? {} : { lokasiId: parsed.data.lokasiId }),
          ...(parsed.data.seri === undefined ? {} : { seri: parsed.data.seri }),
          ...(parsed.data.kondisi === undefined ? {} : { kondisi: parsed.data.kondisi }),
          ...(parsed.data.status === undefined ? {} : { status: parsed.data.status }),
          ...(parsed.data.spesifikasi === undefined ? {} : { spesifikasi: parsed.data.spesifikasi }),
          ...(parsed.data.hargaModal === undefined ? {} : { hargaModal: parsed.data.hargaModal }),
          ...(parsed.data.hargaJual === undefined ? {} : { hargaJual: parsed.data.hargaJual }),
          ...(parsed.data.stok === undefined ? {} : { stok: parsed.data.stok }),
          ...(parsed.data.garansiBulan === undefined ? {} : { garansiBulan: parsed.data.garansiBulan }),
          ...(parsed.data.stokMinimum === undefined ? {} : { stokMinimum: parsed.data.stokMinimum }),
        },
        include: barangInclude,
      });

      await tulisLog(
        tx,
        request.user,
        'UBAH_BARANG',
        'Barang',
        before.id,
        snapshotBarang(before),
        snapshotBarang(barang),
      );

      return barang;
    }, { isolationLevel: 'Serializable' });

    return response.status(200).json({ barang: barangDenganStatus(updated) });
  } catch (error) {
    return mapDatabaseError(error);
  }
}

async function listBarangLogs(request, response) {
  const parsed = paginationQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Paginasi log tidak valid.' });
  }

  const { page, limit } = parsePagination(parsed.data);
  const prisma = request.app.locals.prisma;
  const where = {
    entitas: 'Barang',
    entitasId: request.params.id,
  };

  const [barang, total, logs] = await Promise.all([
    prisma.barang.findUnique({ where: { id: request.params.id }, select: { id: true } }),
    prisma.logAktivitas.count({ where }),
    prisma.logAktivitas.findMany({
      where,
      orderBy: [{ waktu: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        waktu: true,
        penggunaId: true,
        aksi: true,
        entitas: true,
        entitasId: true,
        dataSebelum: true,
        dataSesudah: true,
        pengguna: { select: { id: true, nama: true } },
      },
    }),
  ]);

  if (!barang && total === 0) {
    return response.status(404).json({ pesan: 'Barang tidak ditemukan.' });
  }

  return response.status(200).json({
    log: logs,
    paginasi: buildPaginationMeta(page, limit, total),
  });
}

async function downloadImportTemplate(request, response) {
  const buffer = await buildBarangTemplateWorkbook();
  response.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  response.setHeader(
    'Content-Disposition',
    'attachment; filename="template-impor-barang.xlsx"',
  );
  return response.status(200).send(Buffer.from(buffer));
}

async function importBarang(request, response) {
  if (!request.file || !request.file.buffer) {
    return response.status(400).json({ pesan: 'File Excel (.xlsx) wajib diunggah.' });
  }

  const prisma = request.app.locals.prisma;
  const [kategori, merek, satuan, lokasi, barangAktif] = await Promise.all([
    prisma.kategori.findMany({ select: { id: true, nama: true, aktif: true } }),
    prisma.merek.findMany({ select: { id: true, nama: true, aktif: true } }),
    prisma.satuan.findMany({ select: { id: true, nama: true, aktif: true } }),
    prisma.lokasi.findMany({ select: { id: true, nama: true, aktif: true } }),
    prisma.barang.findMany({
      where: { aktif: true },
      select: { id: true, seri: true, merekId: true, kategoriId: true },
    }),
  ]);

  const { validRows, barisGagal, barisJudulKelompok } = await parseBarangImportWorkbook(
    request.file.buffer,
    { kategori, merek, satuan, lokasi, barangAktif },
  );
  const totalBarisDiproses = validRows.length + barisGagal.length;

  let barangBerhasil = [];
  if (validRows.length > 0) {
    barangBerhasil = await prisma.$transaction(async (tx) => {
      const createdItems = [];
      const activeBarang = await tx.barang.findMany({
        where: { aktif: true },
        select: { id: true, seri: true, merekId: true, kategoriId: true },
      });
      const identities = new Set(activeBarang.map((barang) => normalizeBarangIdentity(barang)));
      for (const row of validRows) {
        const identity = normalizeBarangIdentity(row.data);
        if (identities.has(identity)) {
          barisGagal.push({
            baris: row.baris,
            seri: row.data.seri,
            alasan: DUPLICATE_BARANG_MESSAGE,
          });
          continue;
        }

        const barang = await tx.barang.create({
          data: row.data,
          include: barangInclude,
        });
        await tulisLog(
          tx,
          request.user,
          'IMPOR_BARANG',
          'Barang',
          barang.id,
          undefined,
          snapshotBarang(barang),
        );
        createdItems.push(barangDenganStatus(barang));
        identities.add(identity);
      }
      return createdItems;
    }, { isolationLevel: 'Serializable' });
  }

  return response.status(200).json({
    ringkasan: {
      totalBarisDiproses,
      berhasil: barangBerhasil.length,
      gagal: barisGagal.length,
      judulKelompok: barisJudulKelompok.length,
    },
    barangBerhasil,
    barisGagal,
    barisJudulKelompok,
  });
}

async function createPengajuanHapus(request, response) {
  const parsed = createPengajuanHapusSchema.safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Alasan pengajuan hapus wajib diisi.' });
  }

  const prisma = request.app.locals.prisma;
  try {
    const pengajuan = await prisma.$transaction(async (tx) => {
      const barang = await tx.barang.findUnique({
        where: { id: request.params.id },
        include: barangInclude,
      });
      if (!barang) {
        throw new HttpError(404, 'Barang tidak ditemukan.');
      }
      if (!barang.aktif) {
        throw new HttpError(409, 'Barang sudah dinonaktifkan.');
      }

      const existingPending = await tx.pengajuanHapus.findFirst({
        where: {
          entitas: 'Barang',
          entitasId: barang.id,
          status: 'MENUNGGU',
        },
        select: { id: true },
      });
      if (existingPending) {
        throw new HttpError(409, 'Barang ini sudah memiliki pengajuan hapus yang menunggu persetujuan.');
      }

      const created = await tx.pengajuanHapus.create({
        data: {
          pengajuId: request.user.id,
          entitas: 'Barang',
          entitasId: barang.id,
          dataDihapus: snapshotBarang(barang),
          alasan: parsed.data.alasan,
          status: 'MENUNGGU',
        },
        include: {
          pengaju: { select: { id: true, nama: true, username: true } },
          penyetuju: { select: { id: true, nama: true, username: true } },
        },
      });

      await tulisLog(
        tx,
        request.user,
        'PENGAJUAN_HAPUS_BARANG',
        'Barang',
        barang.id,
        snapshotBarang(barang),
        {
          pengajuanId: created.id,
          status: created.status,
          alasan: created.alasan,
          pengajuId: request.user.id,
        },
      );

      return created;
    }, { isolationLevel: 'Serializable' });

    return response.status(201).json({ pengajuan });
  } catch (error) {
    return mapDatabaseError(error);
  }
}

async function listPengajuanHapus(request, response) {
  const parsed = listPengajuanQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Filter atau paginasi pengajuan hapus tidak valid.' });
  }

  const { page, limit } = parsePagination(parsed.data);
  const where = {
    entitas: 'Barang',
    ...(parsed.data.status ? { status: parsed.data.status } : {}),
    ...(parsed.data.barangId ? { entitasId: parsed.data.barangId } : {}),
  };

  const prisma = request.app.locals.prisma;
  const [total, pengajuan] = await Promise.all([
    prisma.pengajuanHapus.count({ where }),
    prisma.pengajuanHapus.findMany({
      where,
      orderBy: [{ waktu: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
      include: {
        pengaju: { select: { id: true, nama: true, username: true } },
        penyetuju: { select: { id: true, nama: true, username: true } },
      },
    }),
  ]);

  return response.status(200).json({
    pengajuan,
    paginasi: buildPaginationMeta(page, limit, total),
  });
}

async function reviewPengajuanHapus(request, response) {
  const parsed = reviewPengajuanSchema.safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Keputusan persetujuan tidak valid.' });
  }

  const prisma = request.app.locals.prisma;
  try {
    const result = await prisma.$transaction(async (tx) => {
      const pengajuan = await tx.pengajuanHapus.findUnique({
        where: { id: request.params.pengajuanId },
      });
      if (!pengajuan || pengajuan.entitas !== 'Barang') {
        throw new HttpError(404, 'Pengajuan hapus tidak ditemukan.');
      }
      if (pengajuan.status !== 'MENUNGGU') {
        throw new HttpError(409, 'Pengajuan hapus sudah diproses sebelumnya.');
      }
      if (!ALLOW_SELF_APPROVAL && pengajuan.pengajuId === request.user.id) {
        throw new HttpError(403, 'Pengaju tidak boleh menyetujui atau menolak pengajuan hapusnya sendiri.');
      }

      if (parsed.data.status === 'DITOLAK') {
        const updatedPengajuan = await tx.pengajuanHapus.update({
          where: { id: pengajuan.id },
          data: {
            status: 'DITOLAK',
            penyetujuId: request.user.id,
          },
          include: {
            pengaju: { select: { id: true, nama: true, username: true } },
            penyetuju: { select: { id: true, nama: true, username: true } },
          },
        });

        await tulisLog(
          tx,
          request.user,
          'TOLAK_HAPUS_BARANG',
          'Barang',
          pengajuan.entitasId,
          {
            pengajuanId: pengajuan.id,
            status: pengajuan.status,
          },
          {
            pengajuanId: pengajuan.id,
            status: 'DITOLAK',
            pengajuId: pengajuan.pengajuId,
            penyetujuId: request.user.id,
            alasan: pengajuan.alasan,
            ...(parsed.data.catatan ? { catatan: parsed.data.catatan } : {}),
          },
        );

        return {
          pengajuan: updatedPengajuan,
          tindakanBarang: null,
          barang: null,
        };
      }

      const barang = await tx.barang.findUnique({
        where: { id: pengajuan.entitasId },
        include: barangInclude,
      });
      if (!barang) {
        throw new HttpError(404, 'Barang tidak ditemukan.');
      }

      const updatedPengajuan = await tx.pengajuanHapus.update({
        where: { id: pengajuan.id },
        data: {
          status: 'DISETUJUI',
          penyetujuId: request.user.id,
        },
        include: {
          pengaju: { select: { id: true, nama: true, username: true } },
          penyetuju: { select: { id: true, nama: true, username: true } },
        },
      });

      const { tindakanBarang, barang: remainingBarang } = await tryDeleteOrSoftDeleteBarang(
        tx,
        barang.id,
      );

      await tulisLog(
        tx,
        request.user,
        tindakanBarang === 'HARD_DELETE' ? 'HAPUS_BARANG' : 'NONAKTIFKAN_BARANG',
        'Barang',
        barang.id,
        snapshotBarang(barang),
        {
          ...(remainingBarang ? snapshotBarang(remainingBarang) : { id: barang.id, aktif: false }),
          pengajuanId: pengajuan.id,
          status: 'DISETUJUI',
          pengajuId: pengajuan.pengajuId,
          penyetujuId: request.user.id,
          alasan: pengajuan.alasan,
          metodeHapus: tindakanBarang,
          ...(parsed.data.catatan ? { catatan: parsed.data.catatan } : {}),
        },
      );

      return {
        pengajuan: updatedPengajuan,
        tindakanBarang,
        barang: remainingBarang,
      };
    }, { isolationLevel: 'Serializable' });

    return response.status(200).json({
      ...result,
      barang: barangDenganStatus(result.barang),
    });
  } catch (error) {
    return mapDatabaseError(error);
  }
}

module.exports = {
  listBarang,
  getBarangById,
  createBarang,
  updateBarang,
  listBarangLogs,
  downloadImportTemplate,
  importBarang,
  createPengajuanHapus,
  listPengajuanHapus,
  reviewPengajuanHapus,
};
