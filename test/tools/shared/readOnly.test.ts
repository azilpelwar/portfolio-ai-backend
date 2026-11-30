/**
 * READ ONLY + statement_timeout wrapper used by every #33 read tool.
 */
import {
  clearTools,
  registerTool,
  runTool,
  TOOL_FAILED_MESSAGE,
  TOOL_HANDLER_TIMEOUT_MS,
} from '../../../src/agent/tools/registry';
import {
  DEFAULT_STATEMENT_TIMEOUT_MS,
  withReadOnlyTx,
} from '../../../src/agent/tools/shared/readOnly';
import type { ToolDb } from '../../../src/agent/tools/registry';
import { makeDummyTool } from '../harness';
import {
  closeToolsDb,
  getToolsClient,
  mockCtx,
  seedToolsDb,
  shouldRunToolsDb,
} from '../harness';

if (process.env.CI === 'true' && !shouldRunToolsDb) {
  throw new Error('readOnly.test: CI=true but shouldRunToolsDb is false');
}

describe('timeout constants', () => {
  it('statement timeout is strictly below handler timeout [test]', () => {
    expect(DEFAULT_STATEMENT_TIMEOUT_MS).toBeLessThan(TOOL_HANDLER_TIMEOUT_MS);
    expect(DEFAULT_STATEMENT_TIMEOUT_MS).toBeGreaterThanOrEqual(1000);
    expect(TOOL_HANDLER_TIMEOUT_MS).toBeGreaterThanOrEqual(1000);
  });
});

type FakePoolClient = {
  query: jest.Mock;
  release: jest.Mock;
};

function makeFakePool(options?: {
  onQuery?: (sql: string, client: FakePoolClient) => Promise<{ rows: unknown[] }>;
  connectThrows?: Error;
}): { pool: ToolDb & { connect: () => Promise<FakePoolClient> }; release: jest.Mock; queries: string[] } {
  const queries: string[] = [];
  const release = jest.fn();
  const pool = {
    query: jest.fn(async () => ({ rows: [] })),
    connect: async () => {
      if (options?.connectThrows) {
        throw options.connectThrows;
      }
      const client: FakePoolClient = {
        release,
        query: jest.fn(async (sql: string) => {
          queries.push(sql);
          if (options?.onQuery) {
            return options.onQuery(sql, client);
          }
          return { rows: [] };
        }),
      };
      return client;
    },
  };
  return { pool, release, queries };
}

describe('withReadOnlyTx pool path', () => {
  it('success: BEGIN READ ONLY, SET LOCAL, COMMIT, release once [test]', async () => {
    const { pool, release, queries } = makeFakePool();
    const value = await withReadOnlyTx(pool, async (db) => {
      await db.query('SELECT 1');
      return 42;
    });
    expect(value).toBe(42);
    expect(queries[0]).toBe('BEGIN READ ONLY');
    expect(queries[1]).toMatch(/^SET LOCAL statement_timeout = /);
    expect(queries).toContain('COMMIT');
    expect(queries).not.toContain('ROLLBACK');
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('fn throws: ROLLBACK and release once [test]', async () => {
    const { pool, release, queries } = makeFakePool();
    await expect(
      withReadOnlyTx(pool, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(queries[0]).toBe('BEGIN READ ONLY');
    expect(queries).toContain('ROLLBACK');
    expect(queries).not.toContain('COMMIT');
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('BEGIN throws: release once [test]', async () => {
    const { pool, release } = makeFakePool({
      onQuery: async (sql) => {
        if (sql === 'BEGIN READ ONLY') {
          throw new Error('begin failed');
        }
        return { rows: [] };
      },
    });
    await expect(withReadOnlyTx(pool, async () => null)).rejects.toThrow(
      'begin failed',
    );
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('statement timeout: ROLLBACK and release once [test]', async () => {
    const { pool, release, queries } = makeFakePool({
      onQuery: async (sql) => {
        if (sql.includes('pg_sleep')) {
          throw new Error('canceling statement due to statement timeout');
        }
        return { rows: [] };
      },
    });
    await expect(
      withReadOnlyTx(
        pool,
        async (db) => {
          await db.query('SELECT pg_sleep(1)');
          return null;
        },
        { statementTimeoutMs: 50 },
      ),
    ).rejects.toThrow(/statement timeout/i);
    expect(queries).toContain('ROLLBACK');
    expect(release).toHaveBeenCalledTimes(1);
  });
});

(shouldRunToolsDb ? describe : describe.skip)('withReadOnlyTx sticky client', () => {
  beforeAll(async () => {
    await seedToolsDb();
  });

  afterAll(async () => {
    await closeToolsDb();
  });

  it('rejects writes inside BEGIN READ ONLY [test]', async () => {
    const client = getToolsClient();
    await expect(
      withReadOnlyTx({ query: (t, v) => client.query(t, v) }, async (db) => {
        await db.query(
          `INSERT INTO fx_rates (base, quote, rate_date, rate, source)
           VALUES ('USD', 'EUR', '2099-01-01', 1, 'should_fail')`,
        );
        return null;
      }),
    ).rejects.toThrow(/read-only|cannot execute/i);
  });

  it('enforces statement_timeout [test]', async () => {
    const client = getToolsClient();
    await expect(
      withReadOnlyTx(
        { query: (t, v) => client.query(t, v) },
        async (db) => {
          await db.query('SELECT pg_sleep(1)');
          return null;
        },
        { statementTimeoutMs: 50 },
      ),
    ).rejects.toThrow(/statement timeout|canceling statement/i);
  });

  it('closes the tx after an error (session writable again) [test]', async () => {
    const client = getToolsClient();
    const db = { query: (t: string, v?: unknown[]) => client.query(t, v) };
    // N11: capture session default before the call.
    const before = await client.query<{ statement_timeout: string }>(
      'SHOW statement_timeout',
    );
    const beforeTimeout = before.rows[0]!.statement_timeout;

    await expect(
      withReadOnlyTx(
        db,
        async (tx) => {
          await tx.query('SELECT 1/0');
          return null;
        },
        { statementTimeoutMs: 50 },
      ),
    ).rejects.toThrow();

    const ro = await client.query<{ transaction_read_only: string }>(
      'SHOW transaction_read_only',
    );
    expect(ro.rows[0]!.transaction_read_only).toBe('off');
    const timeout = await client.query<{ statement_timeout: string }>(
      'SHOW statement_timeout',
    );
    expect(timeout.rows[0]!.statement_timeout).toBe(beforeTimeout);
    await expect(client.query('SELECT 1 AS ok')).resolves.toBeDefined();
  });

  it('closes the tx after a statement timeout [test]', async () => {
    const client = getToolsClient();
    const db = { query: (t: string, v?: unknown[]) => client.query(t, v) };
    const before = await client.query<{ statement_timeout: string }>(
      'SHOW statement_timeout',
    );
    const beforeTimeout = before.rows[0]!.statement_timeout;

    await expect(
      withReadOnlyTx(
        db,
        async (tx) => {
          await tx.query('SELECT pg_sleep(1)');
          return null;
        },
        { statementTimeoutMs: 50 },
      ),
    ).rejects.toThrow(/statement timeout|canceling statement/i);

    const ro = await client.query<{ transaction_read_only: string }>(
      'SHOW transaction_read_only',
    );
    expect(ro.rows[0]!.transaction_read_only).toBe('off');
    const timeout = await client.query<{ statement_timeout: string }>(
      'SHOW statement_timeout',
    );
    expect(timeout.rows[0]!.statement_timeout).toBe(beforeTimeout);
    await expect(client.query('SELECT 1 AS ok')).resolves.toBeDefined();
  });

  it('write inside a read tool via runTool → TOOL_FAILED and no row [test]', async () => {
    clearTools();
    const client = getToolsClient();
    registerTool(
      makeDummyTool({
        name: '__readonly_write_tool',
        handler: async (_input, ctx) =>
          withReadOnlyTx(ctx.db, async (db) => {
            await db.query(
              `INSERT INTO fx_rates (base, quote, rate_date, rate, source)
               VALUES ('USD', 'EUR', '2099-01-02', 1, 'should_fail_tool')`,
            );
            return { asOf: '2026-10-15', rows: [] };
          }),
      }),
    );

    const result = await runTool(
      '__readonly_write_tool',
      {},
      mockCtx({
        db: { query: (t, v) => client.query(t, v) },
      }),
    );
    expect(result).toEqual({
      error: {
        code: 'TOOL_FAILED',
        message: TOOL_FAILED_MESSAGE,
      },
    });
    const leftover = await client.query(
      `SELECT 1 FROM fx_rates
        WHERE rate_date = '2099-01-02' AND source = 'should_fail_tool'`,
    );
    expect(leftover.rows).toHaveLength(0);
    clearTools();
  });
});

describe('runTool handler timeout + pool release', () => {
  afterEach(() => {
    clearTools();
  });

  it('hung handler returns TOOL_FAILED with generic message [test]', async () => {
    clearTools();
    registerTool(
      makeDummyTool({
        name: '__hung_readonly_tool',
        handler: async () => {
          await new Promise((r) => setTimeout(r, 250));
          return { asOf: '2026-10-15', rows: [] };
        },
      }),
    );

    const result = await runTool('__hung_readonly_tool', {}, mockCtx(), {
      handlerTimeoutMs: 30,
    });
    expect(result).toEqual({
      error: {
        code: 'TOOL_FAILED',
        message: TOOL_FAILED_MESSAGE,
      },
    });
    expect(JSON.stringify(result)).not.toMatch(/timeout|stack|pg_sleep/i);
  });

  it('releases pool client once when handler times out inside withReadOnlyTx [test]', async () => {
    const { pool, release } = makeFakePool();
    clearTools();
    registerTool(
      makeDummyTool({
        name: '__pool_handler_timeout',
        handler: async (_input, ctx) =>
          withReadOnlyTx(ctx.db, async () => {
            await new Promise((r) => setTimeout(r, 200));
            return { asOf: '2026-10-15', rows: [] };
          }),
      }),
    );

    const result = await runTool(
      '__pool_handler_timeout',
      {},
      mockCtx({ db: pool }),
      { handlerTimeoutMs: 30 },
    );
    expect(result).toEqual({
      error: {
        code: 'TOOL_FAILED',
        message: TOOL_FAILED_MESSAGE,
      },
    });

    // Handler keeps running after runTool abandons it; wait for finally.
    await new Promise((r) => setTimeout(r, 300));
    expect(release).toHaveBeenCalledTimes(1);
  });
});
