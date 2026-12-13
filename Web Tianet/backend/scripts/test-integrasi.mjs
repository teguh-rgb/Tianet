import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { assertTestDatabase } from './integration-db-safety.mjs';

const backendDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const envPath = resolve(backendDirectory, '.env.test');
const envResult = dotenv.config({ path: envPath, override: true });

if (envResult.error) {
  console.error(`Tes integrasi dihentikan: file .env.test tidak dapat dimuat (${envResult.error.message}).`);
  process.exit(1);
}

try {
  const databaseName = assertTestDatabase(process.env.DATABASE_URL);
  console.log(`Database integrasi terverifikasi: ${databaseName}`);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const prismaCli = resolve(backendDirectory, 'node_modules', 'prisma', 'build', 'index.js');
const vitestCli = resolve(backendDirectory, 'node_modules', 'vitest', 'vitest.mjs');
const commands = [
  [prismaCli, ['migrate', 'deploy']],
  [vitestCli, ['run', 'test/integration.test.mjs']],
];

for (const [script, args] of commands) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: backendDirectory,
    env: process.env,
    stdio: 'inherit',
  });

  if (result.error) {
    console.error(`Gagal menjalankan ${args.join(' ')}: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}
