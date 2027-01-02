const { z } = require('zod');
const {
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
  MAX_LIMIT,
  statusMetadataFor,
} = require('../config/barang-policy');
const { HttpError } = require('../utils/http-error');
const { tulisLog } = require('../utils/log');

const PELANGGAN_SORT_BY_ALLOWLIST = Object.freeze([
  'id',
  'nama',
  'noWa',
  'aktif',
  'dibuatPada',
  'diubahPada',
]);
const PELANGGAN_STATUS_FILTERS = Object.freeze(['aktif', 'nonaktif', 'semua']);
const DUPLICATE_NO_WA_MESSAGE = 'Pelanggan aktif dengan nomor WhatsApp tersebut sudah terdaftar.';

const pelangganSelect = {
  id: true,
  nama: true,
  noWa: true,
  alamat: true,
  aktif: true,
  dibuatPada: true,
  diubahPada: true,
};

const positiveSafeIntegerQuery = z.string()
  .regex(/^[1-9]\d*$/)
  .refine((value) => Number.isSafeInteger(Number(value)));

function normalizeNoWa(value) {
  const digits = String(value).replace(/\D/g, '');
  if (digits.startsWith('62')) {
    return `0${digits.slice(2)}`;
  }
  return digits;
}

const noWaSchema = z.string()
  .trim()
  .min(8, { message: 'Nomor WhatsApp minimal 8 karakter.' })
  .max(20, { message: 'Nomor WhatsApp maksimal 20 karakter.' })
  .regex(/^[0-9+\-\s()]+$/, { message: 'Format nomor WhatsApp tidak valid.' })
  .transform(normalizeNoWa)
  .refine((value) => /^0\d{7,15}$/.test(value), {
    message: 'Nomor WhatsApp harus diawali 0 atau +62/62 dengan 8–16 digit angka.',
  });

const alamatSchema = z.string()
  .trim()
  .max(500, { message: 'Alamat maksimal 500 karakter.' })
  .transform((value) => (value.length === 0 ? null : value))
  .nullable()
  .optional();

const listPelangganQuerySchema = z.object({
  page: positiveSafeIntegerQuery.optional(),
  limit: positiveSafeIntegerQuery.optional(),
  search: z.string().trim().min(1).optional(),
  status: z.enum(PELANGGAN_STATUS_FILTERS).optional(),
  aktif: z.enum(['true', 'false']).optional(),
  sortBy: z.enum(PELANGGAN_SORT_BY_ALLOWLIST).optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
}).strict().refine((query) => {
  if (!query.status || !query.aktif) return true;
  return query.status !== 'semua' && ((query.status === 'aktif') === (query.aktif === 'true'));
});

const createPelangganSchema = z.object({
  nama: z.string().trim().min(1, { message: 'Nama pelanggan wajib diisi.' }).max(120),
  noWa: noWaSchema,
  alamat: alamatSchema,
}).strict();

const updatePelangganSchema = z.object({
  nama: z.string().trim().min(1, { message: 'Nama pelanggan wajib diisi.' }).max(120).optional(),
  noWa: noWaSchema.optional(),
  alamat: alamatSchema,
  aktif: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: 'Minimal satu data pelanggan harus diubah.',
});

const paginationQuerySchema = z.object({
  page: positiveSafeIntegerQuery.optional(),
  limit: positiveSafeIntegerQuery.optional(),
}).strict();

function validationMessage(error, fallback) {
  const firstIssue = error.issues && error.issues[0];
  if (firstIssue && firstIssue.message && firstIssue.code !== 'unrecognized_keys' && firstIssue.code !== 'invalid_type') {
    return firstIssue.message;
  }
  return fallback;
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

function buildPaginationMeta(page, limit, total) {
  return {
    halaman: page,
    batas: limit,
    total,
    totalHalaman: Math.ceil(total / limit),
  };
}

function snapshotPelanggan(pelanggan) {
  if (!pelanggan) return undefined;
  return {
    id: pelanggan.id,
    nama: pelanggan.nama,
    noWa: pelanggan.noWa,
    alamat: pelanggan.alamat ?? null,
    aktif: pelanggan.aktif,
  };
}

function pelangganDenganStatus(pelanggan) {
  if (!pelanggan) return pelanggan;
  return {
    ...pelanggan,
    statusAktif: statusMetadataFor(pelanggan.aktif),
  };
}

function mapDatabaseError(error) {
  if (error instanceof HttpError) throw error;
  if (error && error.code === 'P2002') {
    throw new HttpError(409, DUPLICATE_NO_WA_MESSAGE);
  }
  if (error && error.code === 'P2025') {
    throw new HttpError(404, 'Pelanggan tidak ditemukan.');
  }
  if (error && error.code === 'P2034') {
    throw new HttpError(409, 'Data pelanggan berubah bersamaan. Silakan coba lagi.');
  }
  throw error;
}

async function findDuplicateActiveNoWa(tx, noWa, excludeId) {
  return tx.pelanggan.findFirst({
    where: {
      aktif: true,
      noWa,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true },
  });
}

async function listPelanggan(request, response) {
  const parsed = listPelangganQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Filter atau paginasi pelanggan tidak valid.' });
  }

  const { page, limit } = parsePagination(parsed.data);
  const activeFilter = parsed.data.status
    ? {
      aktif: parsed.data.status === 'semua'
        ? undefined
        : parsed.data.status === 'aktif',
    }
    : {
      aktif: parsed.data.aktif === undefined
        ? true
        : parsed.data.aktif === 'true',
    };

  const where = {
    ...(parsed.data.search
      ? {
        OR: [
          { id: { contains: parsed.data.search, mode: 'insensitive' } },
          { nama: { contains: parsed.data.search, mode: 'insensitive' } },
          { noWa: { contains: parsed.data.search, mode: 'insensitive' } },
          { alamat: { contains: parsed.data.search, mode: 'insensitive' } },
        ],
      }
      : {}),
    ...(activeFilter.aktif === undefined ? {} : { aktif: activeFilter.aktif }),
  };

  const sortBy = parsed.data.sortBy || 'dibuatPada';
  const sortOrder = parsed.data.sortOrder || 'desc';
  const orderBy = sortBy === 'id'
    ? [{ id: sortOrder }]
    : [{ [sortBy]: sortOrder }, { id: 'desc' }];

  const prisma = request.app.locals.prisma;
  const [total, pelanggan] = await Promise.all([
    prisma.pelanggan.count({ where }),
    prisma.pelanggan.findMany({
      where,
      orderBy,
      skip: (page - 1) * limit,
      take: limit,
      select: pelangganSelect,
    }),
  ]);

  return response.status(200).json({
    pelanggan: pelanggan.map(pelangganDenganStatus),
    paginasi: buildPaginationMeta(page, limit, total),
  });
}

async function getPelangganById(request, response) {
  const prisma = request.app.locals.prisma;
  const pelanggan = await prisma.pelanggan.findUnique({
    where: { id: request.params.id },
    select: pelangganSelect,
  });
  if (!pelanggan) {
    return response.status(404).json({ pesan: 'Pelanggan tidak ditemukan.' });
  }

  return response.status(200).json({ pelanggan: pelangganDenganStatus(pelanggan) });
}

async function createPelanggan(request, response) {
  const parsed = createPelangganSchema.safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({
      pesan: validationMessage(parsed.error, 'Data pelanggan tidak valid.'),
    });
  }

  const prisma = request.app.locals.prisma;
  try {
    const created = await prisma.$transaction(async (tx) => {
      if (await findDuplicateActiveNoWa(tx, parsed.data.noWa)) {
        throw new HttpError(409, DUPLICATE_NO_WA_MESSAGE);
      }

      const pelanggan = await tx.pelanggan.create({
        data: {
          nama: parsed.data.nama,
          noWa: parsed.data.noWa,
          alamat: parsed.data.alamat ?? null,
          aktif: true,
        },
        select: pelangganSelect,
      });

      await tulisLog(
        tx,
        request.user,
        'TAMBAH_PELANGGAN',
        'Pelanggan',
        pelanggan.id,
        undefined,
        snapshotPelanggan(pelanggan),
      );

      return pelanggan;
    }, { isolationLevel: 'Serializable' });

    return response.status(201).json({ pelanggan: pelangganDenganStatus(created) });
  } catch (error) {
    return mapDatabaseError(error);
  }
}

async function updatePelanggan(request, response) {
  const parsed = updatePelangganSchema.safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({
      pesan: validationMessage(parsed.error, 'Data perubahan pelanggan tidak valid.'),
    });
  }

  if (
    parsed.data.aktif !== undefined
    && !request.user.peran.some((role) => role === 'ADMIN' || role === 'APPROVER')
  ) {
    return response.status(403).json({
      pesan: 'Hanya Admin atau Approver yang dapat mengubah status aktif pelanggan.',
    });
  }

  const prisma = request.app.locals.prisma;
  try {
    const updated = await prisma.$transaction(async (tx) => {
      const before = await tx.pelanggan.findUnique({
        where: { id: request.params.id },
        select: pelangganSelect,
      });
      if (!before) {
        throw new HttpError(404, 'Pelanggan tidak ditemukan.');
      }

      const nextAktif = parsed.data.aktif === undefined ? before.aktif : parsed.data.aktif;
      const nextNoWa = parsed.data.noWa === undefined ? before.noWa : parsed.data.noWa;
      if (nextAktif && await findDuplicateActiveNoWa(tx, nextNoWa, before.id)) {
        throw new HttpError(409, DUPLICATE_NO_WA_MESSAGE);
      }

      const pelanggan = await tx.pelanggan.update({
        where: { id: before.id },
        data: {
          ...(parsed.data.nama === undefined ? {} : { nama: parsed.data.nama }),
          ...(parsed.data.noWa === undefined ? {} : { noWa: parsed.data.noWa }),
          ...(parsed.data.alamat === undefined ? {} : { alamat: parsed.data.alamat }),
          ...(parsed.data.aktif === undefined ? {} : { aktif: parsed.data.aktif }),
        },
        select: pelangganSelect,
      });

      const aksi = before.aktif && !nextAktif
        ? 'NONAKTIFKAN_PELANGGAN'
        : !before.aktif && nextAktif
          ? 'AKTIFKAN_PELANGGAN'
          : 'UBAH_PELANGGAN';

      await tulisLog(
        tx,
        request.user,
        aksi,
        'Pelanggan',
        before.id,
        snapshotPelanggan(before),
        snapshotPelanggan(pelanggan),
      );

      return pelanggan;
    }, { isolationLevel: 'Serializable' });

    return response.status(200).json({ pelanggan: pelangganDenganStatus(updated) });
  } catch (error) {
    return mapDatabaseError(error);
  }
}

async function nonaktifkanPelanggan(request, response) {
  const prisma = request.app.locals.prisma;
  try {
    const updated = await prisma.$transaction(async (tx) => {
      const before = await tx.pelanggan.findUnique({
        where: { id: request.params.id },
        select: pelangganSelect,
      });
      if (!before) {
        throw new HttpError(404, 'Pelanggan tidak ditemukan.');
      }
      if (!before.aktif) {
        throw new HttpError(409, 'Pelanggan sudah dinonaktifkan.');
      }

      // Selalu soft-delete untuk menjaga riwayat transaksi & konvensi Restrict.
      const pelanggan = await tx.pelanggan.update({
        where: { id: before.id },
        data: { aktif: false },
        select: pelangganSelect,
      });

      await tulisLog(
        tx,
        request.user,
        'NONAKTIFKAN_PELANGGAN',
        'Pelanggan',
        before.id,
        snapshotPelanggan(before),
        snapshotPelanggan(pelanggan),
      );

      return pelanggan;
    }, { isolationLevel: 'Serializable' });

    return response.status(200).json({
      tindakanPelanggan: 'SOFT_DELETE',
      pelanggan: pelangganDenganStatus(updated),
    });
  } catch (error) {
    return mapDatabaseError(error);
  }
}

async function listPelangganLogs(request, response) {
  const parsed = paginationQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Paginasi log tidak valid.' });
  }

  const { page, limit } = parsePagination(parsed.data);
  const prisma = request.app.locals.prisma;
  const where = {
    entitas: 'Pelanggan',
    entitasId: request.params.id,
  };

  const [pelanggan, total, logs] = await Promise.all([
    prisma.pelanggan.findUnique({ where: { id: request.params.id }, select: { id: true } }),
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

  if (!pelanggan && total === 0) {
    return response.status(404).json({ pesan: 'Pelanggan tidak ditemukan.' });
  }

  return response.status(200).json({
    log: logs,
    paginasi: buildPaginationMeta(page, limit, total),
  });
}

module.exports = {
  listPelanggan,
  getPelangganById,
  createPelanggan,
  updatePelanggan,
  nonaktifkanPelanggan,
  listPelangganLogs,
  normalizeNoWa,
};
