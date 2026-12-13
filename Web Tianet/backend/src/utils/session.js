const jwt = require('jsonwebtoken');

const SESSION_COOKIE_NAME = 'sesi';
const SESSION_DURATION_SECONDS = 8 * 60 * 60;

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('JWT_SECRET must be configured with at least 32 characters.');
  }
  return secret;
}

function createSessionToken(userId) {
  return jwt.sign({}, getJwtSecret(), {
    subject: userId,
    expiresIn: SESSION_DURATION_SECONDS,
  });
}

function verifySessionToken(token) {
  return jwt.verify(token, getJwtSecret());
}

function cookieOptions() {
  const production = process.env.NODE_ENV === 'production';
  const configuredSameSite = (process.env.COOKIE_SAMESITE || '').toLowerCase();
  return {
    httpOnly: true,
    secure: process.env.COOKIE_SECURE === 'true'
      || (process.env.COOKIE_SECURE === undefined && production),
    sameSite: ['lax', 'strict', 'none'].includes(configuredSameSite)
      ? configuredSameSite
      : production
        ? 'none'
        : 'lax',
    path: '/',
  };
}

function setSessionCookie(response, token) {
  response.cookie(SESSION_COOKIE_NAME, token, {
    ...cookieOptions(),
    maxAge: SESSION_DURATION_SECONDS * 1000,
  });
}

function clearSessionCookie(response) {
  response.clearCookie(SESSION_COOKIE_NAME, cookieOptions());
}

module.exports = {
  SESSION_COOKIE_NAME,
  getJwtSecret,
  createSessionToken,
  verifySessionToken,
  setSessionCookie,
  clearSessionCookie,
};
