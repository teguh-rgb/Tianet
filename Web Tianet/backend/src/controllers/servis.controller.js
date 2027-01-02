const { z } = require('zod');
const {
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
  MAX_LIMIT,
} = require('../config/barang-policy');
const { HttpError } = require('../utils/http-error');
const { tulisLog } = require('../utils/log');
const { isValidNonNegativeDecimal } = require('../utils/decimal-validation');

const STATUS_SERVIS_VALUES = Object.freeze([
  'DITERIMA',
  'DIAGNOSIS',
  'MENUNGGU_PERSETUJUAN',
  'MENUNGGU_SPAREPART',
  'DIKERJAKAN',
  'QC',
  'SIAP_DIAMBIL',
  'DIAMBIL',
  'BATAL',
]);

const SERVIS_SORT_BY_ALLOWLIST = Object.freeze([
  'id',
  'idUnit',
  'status',
  'tanggalMasuk',
  'dibuatPada',
  'diubahPada',
]);

const PELANGGAN_NONAKTIF_MESSAGE = 'Pelanggan sudah dinonaktifkan dan tidak dapat menerima unit servis baru.';
const TANGGAL_MASA_DEPAN_MESSAGE = 'Tanggal penerimaan servis tidak boleh melebihi hari ini (WIB).';
const MAX_ID_UNIT_RETRIES = 8;

const servisInclude = {
  pelanggan: {
    select: {
      id: true,
      nama: true,
      noWa: true,
      alamat: true,
      aktif: true,
    },
  },
  diterimaOleh: {
    select: {
      id: true,
      nama: true,
      username: true,
    },
  },
  teknisi: {
    select: {
      id: true,
      nama: true,
      username: true,
    },
  },
  riwayatStatus: {
    orderBy: [{ waktu: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      status: true,
      waktu: true,
      pengguna: { select: { id: true, nama: true, username: true } },
    },
  },
};

const positiveSafeIntegerQuery = z.string()
  .regex(/^[1-9]\d*$/)
  .refine((value) => Number.isSafeInteger(Number(value)));

const moneySchema = z.number().refine(
  (value) => isValidNonNegativeDecimal(value, 15, 2),
  { message: 'Nominal harus berupa angka non-negatif dengan maksimal 2 angka desimal.' },
);

const dateSchema = z.string().refine((value) => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime())
      && date.toISOString().slice(0, 10) === value;
  }
  return !Number.isNaN(new Date(value).getTime());
});

const nullableTrimmedText = (maxLen, label) => z.string()
  .trim()
  .max(maxLen, { message: `${label} maksimal ${maxLen} karakter.` })
  .transform((value) => (value.length === 0 ? null : value))
  .nullable()
  .optional();

const createServisSchema = z.object({
  pelangganId: z.string().trim().min(1, { message: 'Pelanggan wajib dipilih.' }),
  jenisUnit: z.string().trim().min(1, { message: 'Jenis unit wajib diisi.' }).max(60),
  merekModel: z.string().trim().min(1, { message: 'Merek/model unit wajib diisi.' }).max(120),
  spesifikasi: nullableTrimmedText(1000, 'Spesifikasi'),
  kelengkapan: nullableTrimmedText(1000, 'Kelengkapan'),
  keluhan: z.string().trim().min(1, { message: 'Keluhan awal wajib diisi.' }).max(2000),
  hargaAwal: moneySchema.nullable().optional(),
  biayaAdmin: moneySchema.optional(),
  tanggalMasuk: dateSchema.optional(),
}).strict();

const listServisQuerySchema = z.object({
  page: positiveSafeIntegerQuery.optional(),
  limit: positiveSafeIntegerQuery.optional(),
  search: z.string().trim().min(1).optional(),
  status: z.enum(STATUS_SERVIS_VALUES).optional(),
  pelangganId: z.string().trim().min(1).optional(),
  teknisiId: z.string().trim().min(1).optional(),
  tanggalMulai: dateSchema.optional(),
  tanggalSelesai: dateSchema.optional(),
  sortBy: z.enum(SERVIS_SORT_BY_ALLOWLIST).optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
}).strict();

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

function parseDate(value) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(`${value}T00:00:00.000Z`);
  }
  return new Date(value);
}

function endOfDate(value) {
  const date = parseDate(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    date.setUTCDate(date.getUTCDate() + 1);
    date.setUTCMilliseconds(date.getUTCMilliseconds() - 1);
  }
  return date;
}

function formatDateKeyWib(date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date).replace(/-/g, '');
}

function endOfTodayInJakarta(now = new Date()) {
  const todayWib = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return new Date(`${todayWib}T23:59:59.999+07:00`);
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

function snapshotServis(servis) {
  if (!servis) return undefined;
  return {
    id: servis.id,
    idUnit: servis.idUnit,
    pelangganId: servis.pelangganId,
    diterimaOlehId: servis.diterimaOlehId,
    teknisiId: servis.teknisiId ?? null,
    jenisUnit: servis.jenisUnit,
    merekModel: servis.merekModel,
    spesifikasi: servis.spesifikasi ?? null,
    kelengkapan: servis.kelengkapan ?? null,
    keluhan: servis.keluhan,
    hargaAwal: servis.hargaAwal == null ? null : String(servis.hargaAwal),
    hargaDeal: servis.hargaDeal == null ? null : String(servis.hargaDeal),
    biayaAdmin: String(servis.biayaAdmin),
    status: servis.status,
    tanggalMasuk: servis.tanggalMasuk instanceof Date
      ? servis.tanggalMasuk.toISOString()
      : servis.tanggalMasuk,
  };
}

function formatTanggalIndonesia(date) {
  const d = date instanceof Date ? date : new Date(date);
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(d);
}

function buildTandaTerima(servis) {
  const nomorTandaTerima = `TT-${servis.idUnit}`;
  const tanggalTeks = formatTanggalIndonesia(servis.tanggalMasuk);
  const kelengkapanTeks = servis.kelengkapan || '-';
  const pelangganNama = servis.pelanggan ? servis.pelanggan.nama : '';
  const teksWa = [
    `Halo ${pelangganNama}, unit servis Anda telah diterima di Tianet Computer Bandung.`,
    `No. Tanda Terima: ${nomorTandaTerima}`,
    `ID Unit: ${servis.idUnit}`,
    `Unit: ${servis.jenisUnit} ${servis.merekModel}`,
    `Kelengkapan: ${kelengkapanTeks}`,
    `Keluhan awal: ${servis.keluhan}`,
    `Tanggal terima: ${tanggalTeks}`,
    `Status: DITERIMA`,
    `Mohon simpan tanda terima ini saat pengambilan unit. Terima kasih.`,
  ].join('\n');

  return {
    nomorTandaTerima,
    idUnit: servis.idUnit,
    servisId: servis.id,
    tanggalTerima: servis.tanggalMasuk,
    statusAwal: 'DITERIMA',
    statusSaatIni: servis.status,
    pelanggan: servis.pelanggan
      ? {
        id: servis.pelanggan.id,
        nama: servis.pelanggan.nama,
        noWa: servis.pelanggan.noWa,
        alamat: servis.pelanggan.alamat ?? null,
      }
      : null,
    unit: {
      jenisUnit: servis.jenisUnit,
      merekModel: servis.merekModel,
      spesifikasi: servis.spesifikasi ?? null,
    },
    keluhanAwal: servis.keluhan,
    kelengkapan: servis.kelengkapan ?? null,
    hargaAwal: servis.hargaAwal == null ? null : String(servis.hargaAwal),
    biayaAdmin: String(servis.biayaAdmin),
    petugasPenerima: servis.diterimaOleh
      ? {
        id: servis.diterimaOleh.id,
        nama: servis.diterimaOleh.nama,
        username: servis.diterimaOleh.username,
      }
      : null,
    teksWa,
  };
}

async function generateNextIdUnit(tx, tanggalMasuk) {
  const dateKey = formatDateKeyWib(tanggalMasuk);
  const prefix = `SRV-${dateKey}-`;
  const latest = await tx.servis.findFirst({
    where: {
      idUnit: { startsWith: prefix },
    },
    orderBy: { idUnit: 'desc' },
    select: { idUnit: true },
  });

  let nextNumber = 1;
  if (latest && latest.idUnit) {
    const suffix = latest.idUnit.slice(prefix.length);
    const parsed = Number.parseInt(suffix, 10);
    if (Number.isInteger(parsed) && parsed > 0) {
      nextNumber = parsed + 1;
    }
  }

  return `${prefix}${String(nextNumber).padStart(4, '0')}`;
}

function isRetryableIdConflict(error) {
  if (!error) return false;
  if (error.code === 'P2034') return true;
  if (error.code === 'P2002') {
    const target = error.meta && error.meta.target;
    if (!target) return true;
    const text = Array.isArray(target) ? target.join(',') : String(target);
    return text.includes('idUnit');
  }
  return false;
}

function mapDatabaseError(error) {
  if (error instanceof HttpError) throw error;
  if (error && error.code === 'P2002') {
    throw new HttpError(409, 'ID unit servis bentrok. Silakan coba lagi.');
  }
  if (error && error.code === 'P2003') {
    throw new HttpError(400, 'Referensi pelanggan atau pengguna tidak valid.');
  }
  if (error && error.code === 'P2025') {
    throw new HttpError(404, 'Data servis tidak ditemukan.');
  }
  if (error && error.code === 'P2034') {
    throw new HttpError(409, 'Data servis berubah bersamaan. Silakan coba lagi.');
  }
  throw error;
}

async function listServis(request, response) {
  const parsed = listServisQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Filter atau paginasi servis tidak valid.' });
  }

  const { page, limit } = parsePagination(parsed.data);
  if (
    parsed.data.tanggalMulai
    && parsed.data.tanggalSelesai
    && parseDate(parsed.data.tanggalMulai) > endOfDate(parsed.data.tanggalSelesai)
  ) {
    return response.status(400).json({ pesan: 'Rentang tanggal servis tidak valid.' });
  }

  const where = {
    ...(parsed.data.search
      ? {
        OR: [
          { idUnit: { contains: parsed.data.search, mode: 'insensitive' } },
          { jenisUnit: { contains: parsed.data.search, mode: 'insensitive' } },
          { merekModel: { contains: parsed.data.search, mode: 'insensitive' } },
          { keluhan: { contains: parsed.data.search, mode: 'insensitive' } },
          { pelanggan: { nama: { contains: parsed.data.search, mode: 'insensitive' } } },
          { pelanggan: { noWa: { contains: parsed.data.search, mode: 'insensitive' } } },
        ],
      }
      : {}),
    ...(parsed.data.status ? { status: parsed.data.status } : {}),
    ...(parsed.data.pelangganId ? { pelangganId: parsed.data.pelangganId } : {}),
    ...(parsed.data.teknisiId ? { teknisiId: parsed.data.teknisiId } : {}),
    ...(parsed.data.tanggalMulai || parsed.data.tanggalSelesai
      ? {
        tanggalMasuk: {
          ...(parsed.data.tanggalMulai ? { gte: parseDate(parsed.data.tanggalMulai) } : {}),
          ...(parsed.data.tanggalSelesai ? { lte: endOfDate(parsed.data.tanggalSelesai) } : {}),
        },
      }
      : {}),
  };

  const sortBy = parsed.data.sortBy || 'tanggalMasuk';
  const sortOrder = parsed.data.sortOrder || 'desc';
  const orderBy = sortBy === 'id'
    ? [{ id: sortOrder }]
    : [{ [sortBy]: sortOrder }, { id: 'desc' }];

  const prisma = request.app.locals.prisma;
  const [total, servis] = await Promise.all([
    prisma.servis.count({ where }),
    prisma.servis.findMany({
      where,
      orderBy,
      skip: (page - 1) * limit,
      take: limit,
      include: servisInclude,
    }),
  ]);

  return response.status(200).json({
    servis,
    paginasi: buildPaginationMeta(page, limit, total),
  });
}

async function getServisById(request, response) {
  const prisma = request.app.locals.prisma;
  const servis = await prisma.servis.findUnique({
    where: { id: request.params.id },
    include: servisInclude,
  });
  if (!servis) {
    return response.status(404).json({ pesan: 'Data servis tidak ditemukan.' });
  }

  return response.status(200).json({ servis });
}

async function getTandaTerima(request, response) {
  const prisma = request.app.locals.prisma;
  const servis = await prisma.servis.findUnique({
    where: { id: request.params.id },
    include: servisInclude,
  });
  if (!servis) {
    return response.status(404).json({ pesan: 'Data servis tidak ditemukan.' });
  }

  return response.status(200).json({
    tandaTerima: buildTandaTerima(servis),
  });
}

async function createServis(request, response) {
  const parsed = createServisSchema.safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({
      pesan: validationMessage(parsed.error, 'Data penerimaan servis tidak valid.'),
    });
  }

  const tanggalMasuk = parsed.data.tanggalMasuk
    ? parseDate(parsed.data.tanggalMasuk)
    : new Date();
  if (tanggalMasuk > endOfTodayInJakarta()) {
    return response.status(400).json({ pesan: TANGGAL_MASA_DEPAN_MESSAGE });
  }

  const prisma = request.app.locals.prisma;
  let lastError;

  for (let attempt = 0; attempt < MAX_ID_UNIT_RETRIES; attempt += 1) {
    try {
      const created = await prisma.$transaction(async (tx) => {
        const pelanggan = await tx.pelanggan.findUnique({
          where: { id: parsed.data.pelangganId },
          select: { id: true, nama: true, noWa: true, alamat: true, aktif: true },
        });
        if (!pelanggan) {
          throw new HttpError(404, 'Pelanggan tidak ditemukan.');
        }
        if (!pelanggan.aktif) {
          throw new HttpError(409, PELANGGAN_NONAKTIF_MESSAGE);
        }

        const idUnit = await generateNextIdUnit(tx, tanggalMasuk);
        const servis = await tx.servis.create({
          data: {
            idUnit,
            pelangganId: pelanggan.id,
            diterimaOlehId: request.user.id,
            jenisUnit: parsed.data.jenisUnit,
            merekModel: parsed.data.merekModel,
            spesifikasi: parsed.data.spesifikasi ?? null,
            kelengkapan: parsed.data.kelengkapan ?? null,
            keluhan: parsed.data.keluhan,
            hargaAwal: parsed.data.hargaAwal ?? null,
            biayaAdmin: parsed.data.biayaAdmin ?? 0,
            status: 'DITERIMA',
            tanggalMasuk,
          },
          include: servisInclude,
        });

        const riwayatAwal = await tx.riwayatStatusServis.create({
          data: {
            servisId: servis.id,
            penggunaId: request.user.id,
            status: 'DITERIMA',
            waktu: tanggalMasuk,
          },
        });

        await tulisLog(
          tx,
          request.user,
          'TERIMA_SERVIS',
          'Servis',
          servis.id,
          undefined,
          snapshotServis(servis),
        );

        if (Array.isArray(servis.riwayatStatus) && servis.riwayatStatus.length === 0) {
          servis.riwayatStatus = [
            {
              id: riwayatAwal.id,
              status: 'DITERIMA',
              waktu: tanggalMasuk,
              pengguna: {
                id: request.user.id,
                nama: request.user.nama,
                username: request.user.username,
              },
            },
          ];
        }

        return servis;
      }, { isolationLevel: 'Serializable' });

      return response.status(201).json({
        servis: created,
        tandaTerima: buildTandaTerima(created),
      });
    } catch (error) {
      lastError = error;
      if (isRetryableIdConflict(error) && attempt < MAX_ID_UNIT_RETRIES - 1) {
        continue;
      }
      return mapDatabaseError(error);
    }
  }

  return mapDatabaseError(lastError);
}

async function listServisLogs(request, response) {
  const parsed = paginationQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Paginasi log tidak valid.' });
  }

  const { page, limit } = parsePagination(parsed.data);
  const prisma = request.app.locals.prisma;
  const where = {
    entitas: 'Servis',
    entitasId: request.params.id,
  };

  const [servis, total, logs] = await Promise.all([
    prisma.servis.findUnique({ where: { id: request.params.id }, select: { id: true } }),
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

  if (!servis && total === 0) {
    return response.status(404).json({ pesan: 'Data servis tidak ditemukan.' });
  }

  return response.status(200).json({
    log: logs,
    paginasi: buildPaginationMeta(page, limit, total),
  });
}

module.exports = {
  listServis,
  getServisById,
  getTandaTerima,
  createServis,
  listServisLogs,
  buildTandaTerima,
  formatDateKeyWib,
  STATUS_SERVIS_VALUES,
};
