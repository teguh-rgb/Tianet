const { z } = require('zod');
const { HttpError } = require('../utils/http-error');
const { tulisLog } = require('../utils/log');

const supplierSelect = {
  id: true,
  nama: true,
  kontak: true,
  dibuatPada: true,
  diubahPada: true,
};

const listSupplierQuerySchema = z.object({
  search: z.string().trim().min(1).optional(),
}).strict();

const createSupplierSchema = z.object({
  nama: z.string().trim().min(1).max(128),
  kontak: z.string().trim().max(128),
}).strict();

const updateSupplierSchema = z.object({
  nama: z.string().trim().min(1).max(128).optional(),
  kontak: z.string().trim().max(128).optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

function snapshotSupplier(supplier) {
  if (!supplier) return undefined;
  return {
    id: supplier.id,
    nama: supplier.nama,
    kontak: supplier.kontak,
  };
}

function mapDatabaseError(error) {
  if (error instanceof HttpError) throw error;
  if (error && error.code === 'P2025') {
    throw new HttpError(404, 'Supplier tidak ditemukan.');
  }
  if (error && error.code === 'P2034') {
    throw new HttpError(409, 'Data supplier berubah bersamaan. Silakan coba lagi.');
  }
  throw error;
}

async function listSupplier(request, response) {
  const parsed = listSupplierQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Filter supplier tidak valid.' });
  }

  const where = parsed.data.search
    ? {
      OR: [
        { nama: { contains: parsed.data.search, mode: 'insensitive' } },
        { kontak: { contains: parsed.data.search, mode: 'insensitive' } },
      ],
    }
    : undefined;

  const supplier = await request.app.locals.prisma.supplier.findMany({
    where,
    orderBy: [{ nama: 'asc' }, { id: 'asc' }],
    select: supplierSelect,
  });

  return response.status(200).json({ supplier });
}

async function getSupplierById(request, response) {
  const supplier = await request.app.locals.prisma.supplier.findUnique({
    where: { id: request.params.id },
    select: supplierSelect,
  });
  if (!supplier) {
    return response.status(404).json({ pesan: 'Supplier tidak ditemukan.' });
  }

  return response.status(200).json({ supplier });
}

async function createSupplier(request, response) {
  const parsed = createSupplierSchema.safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Data supplier tidak valid.' });
  }

  const prisma = request.app.locals.prisma;
  try {
    const created = await prisma.$transaction(async (tx) => {
      const existing = await tx.supplier.findFirst({
        where: { nama: { equals: parsed.data.nama, mode: 'insensitive' } },
        select: { id: true },
      });
      if (existing) {
        throw new HttpError(409, 'Supplier dengan nama tersebut sudah ada.');
      }

      const supplier = await tx.supplier.create({
        data: {
          nama: parsed.data.nama,
          kontak: parsed.data.kontak,
        },
        select: supplierSelect,
      });

      await tulisLog(
        tx,
        request.user,
        'TAMBAH_SUPPLIER',
        'Supplier',
        supplier.id,
        undefined,
        snapshotSupplier(supplier),
      );

      return supplier;
    }, { isolationLevel: 'Serializable' });

    return response.status(201).json({ supplier: created });
  } catch (error) {
    return mapDatabaseError(error);
  }
}

async function updateSupplier(request, response) {
  const parsed = updateSupplierSchema.safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Data perubahan supplier tidak valid.' });
  }

  const prisma = request.app.locals.prisma;
  try {
    const updated = await prisma.$transaction(async (tx) => {
      const before = await tx.supplier.findUnique({
        where: { id: request.params.id },
        select: supplierSelect,
      });
      if (!before) {
        throw new HttpError(404, 'Supplier tidak ditemukan.');
      }

      if (parsed.data.nama !== undefined) {
        const duplicate = await tx.supplier.findFirst({
          where: {
            id: { not: before.id },
            nama: { equals: parsed.data.nama, mode: 'insensitive' },
          },
          select: { id: true },
        });
        if (duplicate) {
          throw new HttpError(409, 'Supplier dengan nama tersebut sudah ada.');
        }
      }

      const supplier = await tx.supplier.update({
        where: { id: before.id },
        data: {
          ...(parsed.data.nama === undefined ? {} : { nama: parsed.data.nama }),
          ...(parsed.data.kontak === undefined ? {} : { kontak: parsed.data.kontak }),
        },
        select: supplierSelect,
      });

      await tulisLog(
        tx,
        request.user,
        'UBAH_SUPPLIER',
        'Supplier',
        before.id,
        snapshotSupplier(before),
        snapshotSupplier(supplier),
      );

      return supplier;
    }, { isolationLevel: 'Serializable' });

    return response.status(200).json({ supplier: updated });
  } catch (error) {
    return mapDatabaseError(error);
  }
}

module.exports = {
  listSupplier,
  getSupplierById,
  createSupplier,
  updateSupplier,
};
