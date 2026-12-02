const { z } = require('zod');
const { verifyPassword } = require('../utils/password');
const { logActivity } = require('../utils/activity-log');
const {
  createSessionToken,
  setSessionCookie,
  clearSessionCookie,
} = require('../utils/session');

const loginSchema = z.object({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1),
}).strict();

function publicUser(user) {
  return {
    id: user.id,
    nama: user.nama,
    username: user.username,
    peran: user.peran.map((assignment) => assignment.peran),
  };
}

async function login(request, response) {
  const parsed = loginSchema.safeParse(request.body);
  if (!parsed.success || Buffer.byteLength(parsed.data?.password || '', 'utf8') > 72) {
    return response.status(400).json({ error: 'Username atau kata sandi tidak valid.' });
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
    ? await verifyPassword(parsed.data.password, user.kataSandiHash)
    : false;
  if (!user || !user.aktif || !passwordMatches) {
    return response.status(401).json({ error: 'Username atau kata sandi salah.' });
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
  return response.status(200).json({ pengguna: request.user });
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

module.exports = { login, currentUser, logout };
