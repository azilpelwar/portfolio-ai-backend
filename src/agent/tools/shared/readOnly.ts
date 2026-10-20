/**
 * Run tool SQL inside a READ ONLY transaction with a statement timeout.
 * Tester deferred this invariant to #33 — every read tool must use it.
 *
 * Supports sticky clients (harness `pg.Client`) and pool-like surfaces that
 * expose `connect()` + `release()` (production `pg.Pool`).
 */
import type { ToolDb } from '../registry.js';

/**
 * Default per-statement budget for read tools (ms).
 * Must stay strictly below `TOOL_HANDLER_TIMEOUT_MS` (registry) so Postgres
 * cancels the statement before `runTool` abandons the handler / pool client.
 */
export const DEFAULT_STATEMENT_TIMEOUT_MS = 5_000;

type PoolClient = {
  query: ToolDb['query'];
  release: () => void;
};

type PoolLike = ToolDb & {
  connect: () => Promise<PoolClient>;
};

function isPoolLike(db: ToolDb): db is PoolLike {
  return typeof (db as PoolLike).connect === 'function';
}

function timeoutSetting(ms: number): string {
  const clamped = Math.max(1, Math.floor(ms));
  // Integer milliseconds — Postgres accepts this form for statement_timeout.
  return `SET LOCAL statement_timeout = ${clamped}`;
}

/**
 * Execute `fn` with a ToolDb whose queries run in `BEGIN READ ONLY` and
 * `SET LOCAL statement_timeout`. Commits on success; rolls back on error.
 *
 * Canonical shared helper for #33 / #34 read tools — import from
 * `src/agent/tools/shared` (or `shared/readOnly.js`).
 */
export async function withReadOnlyTx<T>(
  db: ToolDb,
  fn: (txDb: ToolDb) => Promise<T>,
  options?: { statementTimeoutMs?: number },
): Promise<T> {
  const timeoutMs = options?.statementTimeoutMs ?? DEFAULT_STATEMENT_TIMEOUT_MS;

  if (isPoolLike(db)) {
    const client = await db.connect();
    const txDb: ToolDb = {
      query: (queryText, values) => client.query(queryText, values),
    };
    try {
      await client.query('BEGIN READ ONLY');
      await client.query(timeoutSetting(timeoutMs));
      const result = await fn(txDb);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // ignore rollback errors
      }
      throw err;
    } finally {
      client.release();
    }
  }

  await db.query('BEGIN READ ONLY');
  try {
    await db.query(timeoutSetting(timeoutMs));
    const result = await fn(db);
    await db.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await db.query('ROLLBACK');
    } catch {
      // ignore rollback errors
    }
    throw err;
  }
}
