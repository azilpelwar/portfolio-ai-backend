/**
 * READ ONLY + statement_timeout wrapper used by every #33 read tool.
 */
import {
  clearTools,
  registerTool,
  runTool,
  TOOL_FAILED_MESSAGE,
} from '../../../src/agent/tools/registry';
import {
  DEFAULT_STATEMENT_TIMEOUT_MS,
  runInReadOnlyTx,
} from '../../../src/agent/tools/shared/readOnly';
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

(shouldRunToolsDb ? describe : describe.skip)('runInReadOnlyTx', () => {
  beforeAll(async () => {
    await seedToolsDb();
  });

  afterAll(async () => {
    await closeToolsDb();
  });

  it('rejects writes inside BEGIN READ ONLY [test]', async () => {
    const client = getToolsClient();
    await expect(
      runInReadOnlyTx({ query: (t, v) => client.query(t, v) }, async (db) => {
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
      runInReadOnlyTx(
        { query: (t, v) => client.query(t, v) },
        async (db) => {
          await db.query('SELECT pg_sleep(1)');
          return null;
        },
        { statementTimeoutMs: 50 },
      ),
    ).rejects.toThrow(/statement timeout|canceling statement/i);
  });

  it('exports a default timeout suitable for tool queries', () => {
    expect(DEFAULT_STATEMENT_TIMEOUT_MS).toBeGreaterThanOrEqual(1000);
  });
});

describe('runTool handler timeout', () => {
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
});
