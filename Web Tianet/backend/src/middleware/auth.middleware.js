const jwt = require('jsonwebtoken');
const {
  SESSION_COOKIE_NAME,
  verifySessionToken,
} = require('../utils/session');

async function loadUserFromSession(request) {
  const token = request.cookies && request.cookies[SESSION_COOKIE_NAME];
  if (!token) return null;

  let payload;
  try {
    payload = verifySessionToken(token);
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) return null;
    throw error;
  }

  if (!payload || typeof payload === 'string' || typeof payload.sub !== 'string') {
    return null;
  }

  const prisma = request.app.locals.prisma;
  if (!prisma) throw new Error('Prisma client is not configured on the application.');

  const user = await prisma.pengguna.findUnique({
    where: { id: payload.sub },
    select: {
      id: true,
      nama: true,
      username: true,
      aktif: true,
      peran: {
        select: {
          peran: { select: { id: true, kode: true, nama: true } },
        },
      },
    },
  });

  if (!user || !user.aktif) return null;

  return {
    id: user.id,
    nama: user.nama,
    username: user.username,
    aktif: user.aktif,
    peran: user.peran.map((assignment) => assignment.peran.kode),
    peranDetail: user.peran.map((assignment) => assignment.peran),
  };
}

async function authenticate(request, response, next) {
  const user = await loadUserFromSession(request);
  if (!user) {
    return response.status(401).json({ pesan: 'Autentikasi diperlukan.' });
  }

  request.user = user;
  return next();
}

async function optionalAuthenticate(request, response, next) {
  request.user = await loadUserFromSession(request);
  return next();
}

function requireRole(...allowedRoles) {
  return function authorizeRole(request, response, next) {
    if (!request.user) {
      return response.status(401).json({ pesan: 'Autentikasi diperlukan.' });
    }

    const hasRole = request.user.peran.some((role) => allowedRoles.includes(role));
    if (!hasRole) {
      return response.status(403).json({ pesan: 'Anda tidak berhak mengakses fitur ini.' });
    }

    return next();
  };
}

module.exports = {
  authenticate,
  optionalAuthenticate,
  requireRole,
  requireRoles: requireRole,
};
