import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPool, closePool } from './pool.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export async function runMigrations(): Promise<void> {
  const pool = getPool();
  const localDir = path.join(__dirname, 'migrations');
  const fallbackDir = path.resolve(process.cwd(), 'server', 'db', 'migrations');
  let migrationsDir = localDir;
  try {
    await fs.access(localDir);
  } catch {
    migrationsDir = fallbackDir;
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const files = (await fs.readdir(migrationsDir))
    .filter((file) => file.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const existing = await pool.query(
      'SELECT filename FROM schema_migrations WHERE filename = $1',
      [file],
    );
    if (existing.rowCount && existing.rowCount > 0) {
      continue;
    }

    const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
      await client.query('COMMIT');
      console.log(`[migrate] Applied migration: ${file}`);
    } catch (error) {
      await client.query('ROLLBACK');
      console.error(`[migrate] Failed migration: ${file}`, error);
      throw error;
    } finally {
      client.release();
    }
  }
}

// Allow direct CLI execution: tsx server/db/migrate.ts
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  runMigrations()
    .then(async () => {
      console.log('[migrate] All migrations complete.');
      await closePool();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('[migrate] Error:', err);
      await closePool();
      process.exit(1);
    });
}
