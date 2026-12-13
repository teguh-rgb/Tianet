const { z } = require('zod');
const { hashPassword, passwordSchema } = require('../utils/password');
const { tulisLog } = require('../utils/log');
const { HttpError } = require('../utils/http-error');

const usernameSchema = z.string().trim().min(1).max(64);
const createUserSchema = z.object({
  nama: z.string().trim().min(1).max(128),
  username: usernameSchema,
  kataSandi: passwordSchema,
  peran: z.array(z.string().trim().min(1)).min(1),
}).strict();
const updateUserSchema = z.object({
  nama: z.string().trim().min(1).max(128).optional(),
  aktif: z.boolean().optional(),
  peran: z.array(z.string().trim().min(1)).optional(),
}).strict().refine((value) => Object.keys(value).length > 0);
const resetPasswordSchema = z.object({
  kataSandiBaru: passwordSchema,
}).strict();
const listUserQuerySchema = z.object({
  search: z.string().trim().min(1).optional(),
  aktif: z.enum(['true', 'false']).optional(),
}).strict();

const userSelect = {
  id: true,
  nama: true,
  username: true,
  aktif: true,
  dibuatPada: true,
  diubahPada: true,
  peran: {
    select: {
    peran: { select: { id: true, kode: true, nama: true } },
    },
  },
};

function publicUser(user) {
  return {
    id: user.id,
    nama: user.nama,
    username: user.username,
    aktif: user.aktif,
    dibuatPada: user.dibuatPada,
    diubahPada: user.diubahPada,
    peran: user.peran.map((assignment) => ({
      id: assignment.peran.id,
      kode: assignment.peran.kode,
      nama: assignment.peran.nama,
    })),
  };
}

async function resolveRoles(tx, roleCodes) {
  const roles = await tx.peran.findMany({
    where: { kode: { in: roleCodes } },
    select: { id: true, kode: true, nama: true },
  });
  if (roles.length !== roleCodes.length) {
    throw new HttpError(400, 'Satu atau lebih kode peran tidak dikenal.');
  }
  return roleCodes.map((kode) => roles.find((role) => role.kode === kode));
}

function serializeUser(user) {
  return {
    id: user.id,
    nama: user.nama,
    username: user.username,
    aktif: user.aktif,
    peran: user.peran.map((assignment) => assignment.peran.kode),
  };
}

function mapDatabaseError(error) {
  if (error && error.code === 'P2002') {
    throw new HttpError(409, 'Username sudah digunakan.');
  }
  if (error && error.code === 'P2034') {
    throw new HttpError(409, 'Data pengguna berubah bersamaan. Silakan coba lagi.');
  }
  throw error;
}

async function listUsers(request, response) {
  const parsed = listUserQuerySchema.safeParse(request.query);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Filter pengguna tidak valid.' });
  }

  const where = {
    ...(parsed.data.search
      ? {
        OR: [
          { nama: { contains: parsed.data.search, mode: 'insensitive' } },
          { username: { contains: parsed.data.search, mode: 'insensitive' } },
        ],
      }
      : {}),
    ...(parsed.data.aktif === undefined
      ? {}
      : { aktif: parsed.data.aktif === 'true' }),
  };
  const users = await request.app.locals.prisma.pengguna.findMany({
    where,
    select: userSelect,
    orderBy: { nama: 'asc' },
  });
  return response.status(200).json({ pengguna: users.map(publicUser) });
}

async function createUser(request, response) {
  const parsed = createUserSchema.safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Data pengguna tidak valid.' });
  }
  const prisma = request.app.locals.prisma;
  try {
    const user = await prisma.$transaction(async (tx) => {
      const existing = await tx.pengguna.findUnique({
        where: { username: parsed.data.username },
        select: { id: true },
      });
      if (existing) throw new HttpError(409, 'Username sudah digunakan.');
      const roles = await resolveRoles(tx, parsed.data.peran);
      const created = await tx.pengguna.create({
        data: {
          nama: parsed.data.nama,
          username: parsed.data.username,
          kataSandiHash: await hashPassword(parsed.data.kataSandi),
        },
        select: { id: true, nama: true, username: true, aktif: true },
      });
      await tx.penggunaPeran.createMany({
        data: roles.map((role) => ({ penggunaId: created.id, peranId: role.id })),
      });
      const result = {
        ...created,
        peran: roles.map((role) => ({ peran: role })),
      };
      await tulisLog(
        tx,
        request.user,
        'BUAT_PENGGUNA',
        'Pengguna',
        created.id,
        undefined,
        serializeUser(result),
      );
      return result;
    });
    return response.status(201).json({ pengguna: publicUser(user) });
  } catch (error) {
    return mapDatabaseError(error);
  }
}

async function updateUser(request, response) {
  const parsed = updateUserSchema.safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Data perubahan pengguna tidak valid.' });
  }

  const prisma = request.app.locals.prisma;
  try {
    const user = await prisma.$transaction(async (tx) => {
      const before = await tx.pengguna.findUnique({
        where: { id: request.params.id },
        select: userSelect,
      });
      if (!before) throw new HttpError(404, 'Pengguna tidak ditemukan.');

      const beforeSnapshot = serializeUser(before);
      const currentRoles = before.peran.map((assignment) => assignment.peran.kode);
      const nextRoles = parsed.data.peran === undefined ? currentRoles : parsed.data.peran;
      const nextActive = parsed.data.aktif === undefined ? before.aktif : parsed.data.aktif;
      const roles = parsed.data.peran === undefined
        ? null
        : await resolveRoles(tx, parsed.data.peran);

      const losingLastApprover = before.aktif
        && currentRoles.includes('APPROVER')
        && !(nextActive && nextRoles.includes('APPROVER'));
      if (losingLastApprover) {
        const activeApprovers = await tx.pengguna.count({
          where: {
            aktif: true,
            peran: { some: { peran: { kode: 'APPROVER' } } },
          },
        });
        if (activeApprovers <= 1) {
          throw new HttpError(409, 'Approver aktif terakhir tidak dapat dinonaktifkan atau dicabut perannya.');
        }
      }

      const updated = await tx.pengguna.update({
        where: { id: before.id },
        data: {
          ...(parsed.data.nama === undefined ? {} : { nama: parsed.data.nama }),
          ...(parsed.data.aktif === undefined ? {} : { aktif: parsed.data.aktif }),
        },
        select: { id: true, nama: true, username: true, aktif: true },
      });
      if (roles) {
        await tx.penggunaPeran.deleteMany({ where: { penggunaId: before.id } });
        if (roles.length > 0) {
          await tx.penggunaPeran.createMany({
            data: roles.map((role) => ({ penggunaId: before.id, peranId: role.id })),
          });
        }
      }

      const result = {
        ...updated,
        peran: roles
          ? roles.map((role) => ({ peran: role }))
          : before.peran,
      };
      const action = before.aktif && !nextActive
        ? 'NONAKTIFKAN_PENGGUNA'
        : 'UBAH_PENGGUNA';
      await tulisLog(
        tx,
        request.user,
        action,
        'Pengguna',
        before.id,
        beforeSnapshot,
        serializeUser(result),
      );
      return result;
    }, { isolationLevel: 'Serializable' });
    return response.status(200).json({ pengguna: publicUser(user) });
  } catch (error) {
    return mapDatabaseError(error);
  }
}

async function resetPassword(request, response) {
  const parsed = resetPasswordSchema.safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Kata sandi baru tidak valid.' });
  }
  const prisma = request.app.locals.prisma;
  try {
    await prisma.$transaction(async (tx) => {
      const before = await tx.pengguna.findUnique({
        where: { id: request.params.id },
        select: { id: true, nama: true, username: true, aktif: true },
      });
      if (!before) throw new HttpError(404, 'Pengguna tidak ditemukan.');
      await tx.pengguna.update({
        where: { id: before.id },
        data: { kataSandiHash: await hashPassword(parsed.data.kataSandiBaru) },
      });
      await tulisLog(
        tx,
        request.user,
        'RESET_KATA_SANDI',
        'Pengguna',
        before.id,
        { ...before, kataSandiDiubah: false },
        { ...before, kataSandiDiubah: true },
      );
    });
    return response.status(204).end();
  } catch (error) {
    return mapDatabaseError(error);
  }
}

module.exports = { listUsers, createUser, updateUser, resetPassword };
