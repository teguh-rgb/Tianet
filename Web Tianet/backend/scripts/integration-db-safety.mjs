export function assertTestDatabase(databaseUrl) {
  let databaseName;
  try {
    const url = new URL(databaseUrl);
    databaseName = decodeURIComponent(url.pathname.slice(1).split('/')[0]);
  } catch {
    throw new Error(
      "Tes integrasi dihentikan: DATABASE_URL tidak valid; nama database harus mengandung kata 'test'.",
    );
  }

  if (!databaseName || !databaseName.toLowerCase().includes('test')) {
    throw new Error(
      "Tes integrasi dihentikan: nama database di DATABASE_URL harus mengandung kata 'test'.",
    );
  }

  return databaseName;
}
