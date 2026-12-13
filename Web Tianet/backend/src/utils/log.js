const SENSITIVE_FIELD = /(password|kataSandi|token|secret|authorization)/i;

function sanitizeSnapshot(value) {
  if (Array.isArray(value)) return value.map(sanitizeSnapshot);
  if (!value || typeof value !== 'object') return value;

  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return value;

  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !SENSITIVE_FIELD.test(key))
      .map(([key, nestedValue]) => [key, sanitizeSnapshot(nestedValue)]),
  );
}

async function tulisLog(tx, user, aksi, entitas, entitasId, dataSebelum, dataSesudah) {
  return tx.logAktivitas.create({
    data: {
      penggunaId: user.id,
      aksi,
      entitas,
      entitasId,
      ...(dataSebelum === undefined ? {} : { dataSebelum: sanitizeSnapshot(dataSebelum) }),
      ...(dataSesudah === undefined ? {} : { dataSesudah: sanitizeSnapshot(dataSesudah) }),
    },
  });
}

module.exports = { tulisLog, sanitizeSnapshot };
