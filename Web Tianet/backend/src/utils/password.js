const bcrypt = require('bcrypt');

const BCRYPT_ROUNDS = 12;
const MIN_PASSWORD_LENGTH = 8;
const MAX_BCRYPT_BYTES = 72;

function isValidPassword(password) {
  return (
    typeof password === 'string'
    && password.length >= MIN_PASSWORD_LENGTH
    && Buffer.byteLength(password, 'utf8') <= MAX_BCRYPT_BYTES
  );
}

async function hashPassword(password) {
  if (!isValidPassword(password)) {
    throw new TypeError('Password must be at least 8 characters and no more than 72 UTF-8 bytes.');
  }

  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

async function verifyPassword(password, passwordHash) {
  if (
    typeof password !== 'string'
    || password.length === 0
    || Buffer.byteLength(password, 'utf8') > MAX_BCRYPT_BYTES
  ) {
    return false;
  }

  return bcrypt.compare(password, passwordHash);
}

module.exports = { isValidPassword, hashPassword, verifyPassword };
