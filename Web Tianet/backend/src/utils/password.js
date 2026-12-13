const bcrypt = require('bcrypt');
const { z } = require('zod');

const BCRYPT_ROUNDS = 12;
const MIN_PASSWORD_LENGTH = 8;
const MAX_BCRYPT_BYTES = 72;
const passwordSchema = z.string()
  .min(MIN_PASSWORD_LENGTH)
  .refine((password) => Buffer.byteLength(password, 'utf8') <= MAX_BCRYPT_BYTES);

function isValidPassword(password) {
  return passwordSchema.safeParse(password).success;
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

module.exports = { passwordSchema, isValidPassword, hashPassword, verifyPassword };
