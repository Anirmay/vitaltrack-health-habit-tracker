import pg from 'pg';
import { env } from '../config/env.js';

// Always return PostgreSQL DATE (OID 1082) as raw YYYY-MM-DD strings without local timezone shift
pg.types.setTypeParser(1082, (val: string) => val);

const { Pool } = pg;

function createPool(): pg.Pool {
  if (!env.databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required.');
  }

  const isLocal =
    env.databaseUrl.includes('localhost') ||
    env.databaseUrl.includes('127.0.0.1');

  return new Pool({
    connectionString: env.databaseUrl,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });
}

let poolInstance: pg.Pool | null = null;

export function getPool(): pg.Pool {
  if (!poolInstance) {
    poolInstance = createPool();
  }
  return poolInstance;
}

export async function closePool(): Promise<void> {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
  }
}

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params?: unknown[],
): Promise<pg.QueryResult<T>> {
  return getPool().query<T>(text, params);
}

export async function withTransaction<T>(
  fn: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
