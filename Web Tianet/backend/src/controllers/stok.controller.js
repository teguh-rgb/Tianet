const { z } = require('zod');
const { HttpError } = require('../utils/http-error');
const { logActivity } = require('../utils/activity-log');

const dateSchema = z.string().refine((value) => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime())
      && date.toISOString().slice(0, 10) === value;
  }
  return !Number.isNaN(new Date(value).getTime());
});

const barangMasukSchema = z.object({
  supplierId: z.string().trim().min(1),
  barangId: z.string().trim().min(1),
  tanggal: dateSchema,
  noFakturSupplier: z.string().trim().min(1).max(128),
  jumlah: z.number().finite().positive(),
  hargaModal: z.number().finite().nonnegative(),
}).strict();

const barangKeluarSchema = z.object({
  barangId: z.string().trim().min(1),
  tanggal: dateSchema,
  jumlah: z.number().finite().positive(),
  alasan: z.enum(['DIPAKAI_INTERNAL', 'RUSAK']),
}).strict();

const historyQuerySchema = z.object({
  barangId: z.string().min(1).optional(),
  alasan: z.enum([
    'BARANG_MASUK',
    'PENJUALAN',
    'SERVIS',
    'GARANSI',
    'DIPAKAI_INTERNAL',
    'RUSAK',
  ]).optional(),
  tanggalMulai: dateSchema.optional(),
  tanggalSelesai: dateSchema.optional(),
  page: z.string().regex(/^[1-9]\d*$/).optional(),
  limit: z.string().regex(/^[1-9]\d*$/).optional(),
}).strict();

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

function mapDatabaseError(error) {
  if (error && error.code === 'P2003') {
    throw new HttpError(400, 'Supplier atau barang tidak ditemukan.');
  }
  if (error && error.code === 'P2025') {
    throw new HttpError(404, 'Supplier atau barang tidak ditemukan.');
  }
  if (error && error.code === 'P2034') {
    throw new HttpError(409, 'Stok berubah bersamaan. Silakan coba lagi.');
  }
  throw error;
}

async function barangMasuk(request, response) {
  const parsed = barangMasukSchema.safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Data barang masuk tidak valid.' });
  }

  const prisma = request.app.locals.prisma;
  try {
    const result = await prisma.$transaction(async (tx) => {
      const supplier = await tx.supplier.findUnique({
        where: { id: parsed.data.supplierId },
        select: { id: true },
      });
      if (!supplier) throw new HttpError(404, 'Supplier tidak ditemukan.');

      const before = await tx.barang.findUnique({
        where: { id: parsed.data.barangId },
        select: {
          id: true,
          stok: true,
          hargaModal: true,
        },
      });
      if (!before) throw new HttpError(404, 'Barang tidak ditemukan.');

      const created = await tx.barangMasuk.create({
        data: {
          supplierId: parsed.data.supplierId,
          barangId: parsed.data.barangId,
          dicatatOlehId: request.user.id,
          tanggal: parseDate(parsed.data.tanggal),
          noFakturSupplier: parsed.data.noFakturSupplier,
          jumlah: parsed.data.jumlah,
          hargaModal: parsed.data.hargaModal,
        },
        include: {
          supplier: { select: { id: true, nama: true } },
          barang: { select: { id: true, seri: true } },
          dicatatOleh: { select: { id: true, nama: true } },
        },
      });

      const updated = await tx.barang.update({
        where: { id: before.id },
        data: {
          stok: { increment: parsed.data.jumlah },
          hargaModal: parsed.data.hargaModal,
        },
      });

      const movement = await tx.pergerakanStok.create({
        data: {
          barangId: before.id,
          penggunaId: request.user.id,
          tanggal: parseDate(parsed.data.tanggal),
          jumlah: parsed.data.jumlah,
          alasan: 'BARANG_MASUK',
          referensiTipe: 'BARANG_MASUK',
          referensiId: created.id,
        },
      });

      await logActivity(tx, {
        penggunaId: request.user.id,
        aksi: 'BARANG_MASUK',
        entitas: 'Barang',
        entitasId: before.id,
        dataSebelum: {
          stok: before.stok,
          hargaModal: before.hargaModal,
        },
        dataSesudah: {
          stok: updated.stok,
          hargaModal: updated.hargaModal,
        },
      });

      return { barangMasuk: created, pergerakanStok: movement, barang: updated };
    }, { isolationLevel: 'Serializable' });

    return response.status(201).json(result);
  } catch (error) {
    return mapDatabaseError(error);
  }
}

async function barangKeluar(request, response) {
  const parsed = barangKeluarSchema.safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Data barang keluar tidak valid.' });
  }

  const prisma = request.app.locals.prisma;
  try {
    const result = await prisma.$transaction(async (tx) => {
      const before = await tx.barang.findUnique({
        where: { id: parsed.data.barangId },
        select: { id: true, seri: true, stok: true, hargaModal: true },
      });
      if (!before) throw new HttpError(404, 'Barang tidak ditemukan.');

      if (Number(before.stok) < parsed.data.jumlah) {
        throw new HttpError(409, 'Stok barang tidak mencukupi.');
      }

      const updated = await tx.barang.update({
        where: { id: before.id },
        data: { stok: { decrement: parsed.data.jumlah } },
      });

      const movement = await tx.pergerakanStok.create({
        data: {
          barangId: before.id,
          penggunaId: request.user.id,
          tanggal: parseDate(parsed.data.tanggal),
          jumlah: -parsed.data.jumlah,
          alasan: parsed.data.alasan,
          referensiTipe: 'BARANG_KELUAR',
          referensiId: before.id,
        },
      });

      await logActivity(tx, {
        penggunaId: request.user.id,
        aksi: 'BARANG_KELUAR',
        entitas: 'Barang',
        entitasId: before.id,
        dataSebelum: { stok: before.stok },
        dataSesudah: { stok: updated.stok, alasan: parsed.data.alasan },
      });

      return { pergerakanStok: movement, barang: updated };
    }, { isolationLevel: 'Serializable' });

    return response.status(201).json(result);
  } catch (error) {
    return mapDatabaseError(error);
  }
}

async function riwayatPergerakanStok(request, response) {
  const parsed = historyQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Filter atau paginasi riwayat stok tidak valid.' });
  }

  const page = Number(parsed.data.page || 1);
  const limit = Number(parsed.data.limit || 20);
  if (limit > 100) {
    return response.status(400).json({ pesan: 'Batas data per halaman maksimal 100.' });
  }
  if (
    parsed.data.tanggalMulai
    && parsed.data.tanggalSelesai
    && parseDate(parsed.data.tanggalMulai) > endOfDate(parsed.data.tanggalSelesai)
  ) {
    return response.status(400).json({ pesan: 'Rentang tanggal stok tidak valid.' });
  }

  const where = {
    ...(parsed.data.barangId ? { barangId: parsed.data.barangId } : {}),
    ...(parsed.data.alasan ? { alasan: parsed.data.alasan } : {}),
    ...(parsed.data.tanggalMulai || parsed.data.tanggalSelesai
      ? {
        tanggal: {
          ...(parsed.data.tanggalMulai ? { gte: parseDate(parsed.data.tanggalMulai) } : {}),
          ...(parsed.data.tanggalSelesai ? { lte: endOfDate(parsed.data.tanggalSelesai) } : {}),
        },
      }
      : {}),
  };

  const prisma = request.app.locals.prisma;
  const [total, pergerakan] = await Promise.all([
    prisma.pergerakanStok.count({ where }),
    prisma.pergerakanStok.findMany({
      where,
      orderBy: [{ tanggal: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
      include: {
        barang: {
          select: {
            id: true,
            seri: true,
            stok: true,
            hargaModal: true,
          },
        },
        pengguna: { select: { id: true, nama: true } },
      },
    }),
  ]);

  return response.status(200).json({
    pergerakan,
    pergerakanStok: pergerakan,
    paginasi: {
      halaman: page,
      batas: limit,
      total,
      totalHalaman: Math.ceil(total / limit),
    },
  });
}

module.exports = { barangMasuk, barangKeluar, riwayatPergerakanStok };
