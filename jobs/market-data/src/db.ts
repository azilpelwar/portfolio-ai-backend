import pg from 'pg';
import type { Config } from './config.js';

pg.types.setTypeParser(1082, (value) => value);

const { Pool } = pg;
export type DbPool = pg.Pool;

export type Queryable = {
  query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    queryText: string,
    values?: readonly unknown[],
  ): Promise<pg.QueryResult<T>>;
};

export function createPool(config: Config): DbPool {
  return new Pool({
    host: config.DB_HOST,
    port: config.DB_PORT,
    database: config.DB_NAME,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    ssl: config.DB_SSL ? { rejectUnauthorized: false } : false,
    max: 5,
    application_name: config.DB_APPLICATION_NAME,
    connectionTimeoutMillis: 15_000,
    statement_timeout: 120_000,
    idle_in_transaction_session_timeout: 60_000,
  });
}

export async function acquireJobLock(pool: DbPool, key: string): Promise<pg.PoolClient | null> {
  const client = await pool.connect();
  try {
    const result = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock(hashtext($1)) AS locked',
      [key],
    );
    if (result.rows[0]?.locked === true) {
      return client;
    }
  } catch (err) {
    client.release();
    throw err;
  }
  client.release();
  return null;
}

export async function releaseJobLock(client: pg.PoolClient, key: string): Promise<void> {
  try {
    await client.query('SELECT pg_advisory_unlock(hashtext($1))', [key]);
  } finally {
    client.release();
  }
}
