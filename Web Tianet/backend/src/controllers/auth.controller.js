const { z } = require('zod');
const { passwordSchema, verifyPassword, hashPassword } = require('../utils/password');
const { logActivity } = require('../utils/activity-log');
const {
  createSessionToken,
  setSessionCookie,
  clearSessionCookie,
} = require('../utils/session');

const loginSchema = z.object({
  username: z.string().trim().min(1).max(64),
  kataSandi: passwordSchema,
}).strict();
const currentPasswordSchema = z.string()
  .min(1)
  .refine((password) => Buffer.byteLength(password, 'utf8') <= 72);
const passwordChangeSchema = z.object({
  kataSandiLama: currentPasswordSchema,
  kataSandiBaru: passwordSchema,
}).strict();

function publicUser(user) {
  return {
    id: user.id,
    nama: user.nama,
    peran: user.peran.map((assignment) => assignment.peran.kode),
  };
}

async function login(request, response) {
  const parsed = loginSchema.safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Data login tidak valid.' });
  }

  const prisma = request.app.locals.prisma;
  if (!prisma) throw new Error('Prisma client is not configured on the application.');

  const user = await prisma.pengguna.findUnique({
    where: { username: parsed.data.username },
    include: {
      peran: {
        include: {
          peran: { select: { kode: true, nama: true } },
        },
      },
    },
  });

  const passwordMatches = user
    ? await verifyPassword(parsed.data.kataSandi, user.kataSandiHash)
    : false;
  if (!user || !user.aktif || !passwordMatches) {
    return response.status(401).json({ pesan: 'Nama pengguna atau kata sandi salah.' });
  }

  await logActivity(prisma, {
    penggunaId: user.id,
    aksi: 'LOGIN',
    entitas: 'Pengguna',
    entitasId: user.id,
  });

  setSessionCookie(response, createSessionToken(user.id));
  return response.status(200).json({ pengguna: publicUser(user) });
}

async function currentUser(request, response) {
  return response.status(200).json({
    pengguna: {
      id: request.user.id,
      nama: request.user.nama,
      username: request.user.username,
      aktif: request.user.aktif,
      peran: request.user.peranDetail,
    },
  });
}

async function changePassword(request, response) {
  const parsed = passwordChangeSchema.safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({ pesan: 'Data kata sandi tidak valid.' });
  }

  const prisma = request.app.locals.prisma;
  if (!prisma) throw new Error('Prisma client is not configured on the application.');

  const user = await prisma.pengguna.findUnique({
    where: { id: request.user.id },
    select: { kataSandiHash: true },
  });
  if (!user || !(await verifyPassword(parsed.data.kataSandiLama, user.kataSandiHash))) {
    return response.status(401).json({ pesan: 'Kata sandi lama tidak sesuai.' });
  }
  if (parsed.data.kataSandiLama === parsed.data.kataSandiBaru) {
    return response.status(400).json({
      pesan: 'Kata sandi baru harus berbeda dari kata sandi lama.',
    });
  }

  await prisma.$transaction(async (tx) => {
    await tx.pengguna.update({
      where: { id: request.user.id },
      data: { kataSandiHash: await hashPassword(parsed.data.kataSandiBaru) },
    });
    await logActivity(tx, {
      penggunaId: request.user.id,
      aksi: 'UBAH_KATA_SANDI',
      entitas: 'Pengguna',
      entitasId: request.user.id,
      dataSebelum: { kataSandiDiubah: false },
      dataSesudah: { kataSandiDiubah: true },
    });
  });

  return response.status(204).end();
}

async function logout(request, response) {
  const prisma = request.app.locals.prisma;
  if (request.user) {
    await logActivity(prisma, {
      penggunaId: request.user.id,
      aksi: 'LOGOUT',
      entitas: 'Pengguna',
      entitasId: request.user.id,
    });
  }

  clearSessionCookie(response);
  return response.status(204).end();
}

module.exports = { login, currentUser, changePassword, logout };
