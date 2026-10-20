/**
 * pg.Pool for agent HTTP handlers (GET /chart). Shape matches ToolDb + connect.
 */
import { Pool, type PoolClient, type QueryResult } from 'pg';
import type { ToolDb } from './tools/registry.js';

export type AgentPool = ToolDb & {
  connect: () => Promise<PoolClient>;
};

let pool: Pool | null = null;

/** Required outside CI. Names only — never echo values. */
const REQUIRED_DB_ENV = [
  'DB_HOST',
  'DB_PORT',
  'DB_NAME',
  'DB_USER',
  'DB_PASSWORD',
] as const;

function assertDbEnv(): void {
  if (process.env.CI === 'true') {
    return;
  }
  const missing = REQUIRED_DB_ENV.filter((key) => {
    const value = process.env[key];
    return value == null || value.trim() === '';
  });
  if (missing.length > 0) {
    throw new Error(
      `Missing database configuration: ${missing.join(', ')}. Set these before starting the agent.`,
    );
  }
}

function createPool(): Pool {
  assertDbEnv();
  return new Pool({
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    database: process.env.DB_NAME || 'portfolio_ai',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
    max: parseInt(process.env.DB_POOL_MAX || '5', 10),
    idleTimeoutMillis: parseInt(process.env.DB_IDLE_TIMEOUT || '30000', 10),
    connectionTimeoutMillis: parseInt(
      process.env.DB_CONNECTION_TIMEOUT || '10000',
      10,
    ),
    ssl:
      process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
  });
}

/** Shared pool used by GET /chart (and future agent HTTP routes). */
export function getAgentPool(): AgentPool {
  if (!pool) {
    pool = createPool();
  }
  const p = pool;
  return {
    query: (queryText: string, values?: unknown[]) =>
      p.query(queryText, values) as Promise<{ rows: unknown[] }>,
    connect: () => p.connect(),
  };
}

/** Test helper — close the pool between suites if needed. */
export async function closeAgentPool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

export type { PoolClient, QueryResult };
