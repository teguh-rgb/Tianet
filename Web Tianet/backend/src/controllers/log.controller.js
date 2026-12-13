const { z } = require('zod');

const dateFilter = z.string().refine((value) => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const datePart = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(datePart.getTime())
      && datePart.toISOString().slice(0, 10) === value;
  }
  const date = new Date(value);
  return !Number.isNaN(date.getTime());
});
const querySchema = z.object({
  penggunaId: z.string().min(1).optional(),
  entitas: z.string().min(1).optional(),
  tanggalMulai: dateFilter.optional(),
  tanggalAkhir: dateFilter.optional(),
  page: z.string().regex(/^[1-9]\d*$/).optional(),
  limit: z.string().regex(/^[1-9]\d*$/).optional(),
}).strict();

function endOfDateFilter(value) {
  const date = new Date(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    date.setDate(date.getDate() + 1);
    date.setMilliseconds(date.getMilliseconds() - 1);
  }
  return date;
}

async function listLogs(request, response) {
  const parsed = querySchema.safeParse(request.query);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Filter atau paginasi log tidak valid.' });
  }
  const page = Number(parsed.data.page || 1);
  const limit = Number(parsed.data.limit || 20);
  if (limit > 100) {
    return response.status(400).json({ pesan: 'Batas data per halaman maksimal 100.' });
  }
  if (
    parsed.data.tanggalMulai
    && parsed.data.tanggalAkhir
    && new Date(parsed.data.tanggalMulai) > endOfDateFilter(parsed.data.tanggalAkhir)
  ) {
    return response.status(400).json({ pesan: 'Rentang tanggal log tidak valid.' });
  }
  const where = {
    ...(parsed.data.penggunaId ? { penggunaId: parsed.data.penggunaId } : {}),
    ...(parsed.data.entitas ? { entitas: parsed.data.entitas } : {}),
    ...(parsed.data.tanggalMulai || parsed.data.tanggalAkhir
      ? {
        waktu: {
          ...(parsed.data.tanggalMulai
            ? { gte: new Date(parsed.data.tanggalMulai) }
            : {}),
          ...(parsed.data.tanggalAkhir
            ? { lte: endOfDateFilter(parsed.data.tanggalAkhir) }
            : {}),
        },
      }
      : {}),
  };
  const prisma = request.app.locals.prisma;
  const [total, logs] = await Promise.all([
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
  return response.status(200).json({
    log: logs,
    paginasi: {
      halaman: page,
      batas: limit,
      total,
      totalHalaman: Math.ceil(total / limit),
    },
  });
}

module.exports = { listLogs };
