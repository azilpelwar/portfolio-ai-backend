/**
 * get_transactions acceptance tests (#34).
 */
import { clearTools, runTool } from '../../src/agent/tools/registry';
import { registerTxnWatchlistTools } from '../../src/agent/tools/registerTxnWatchlistTools';
import { getTransactionsTool } from '../../src/agent/tools/get_transactions';
import { withReadOnlyTx } from '../../src/agent/tools/shared/readOnly';
import {
  closeToolsDb,
  ctxFor,
  expectAsOf,
  expectInvalidInput,
  expectNoOtherUser,
  expectRowCap,
  getToolsClient,
  OWNED_MARKERS,
  seedToolsDb,
  shouldRunToolsDb,
  TOOLS_TXN_INJECTION_DESCRIPTION,
  TOOLS_USER,
} from './harness';

if (process.env.CI === 'true' && !shouldRunToolsDb) {
  throw new Error('get_transactions.test: CI=true but shouldRunToolsDb is false');
}

type TxResult = {
  rows: Array<{
    id: string;
    accountId: string;
    date: string;
    description: string | null;
    amount: number;
    currency: string;
  }>;
  asOf: string;
  truncated?: true;
  message?: string;
};

/** In-window seed count for A: 55 numbered + 1 injection (old is excluded). */
const A_DEFAULT_WINDOW_COUNT = 56;

(shouldRunToolsDb ? describe : describe.skip)('get_transactions', () => {
  beforeAll(async () => {
    await seedToolsDb();
    clearTools();
    registerTxnWatchlistTools();
  });

  afterAll(async () => {
    clearTools();
    await closeToolsDb();
  });

  it('returns A rows with owned scoping, asOf, currency, and exact default count', async () => {
    const result = (await runTool(
      'get_transactions',
      { limit: 50 },
      ctxFor('A'),
    )) as TxResult;

    // Uncapped fetch for exact count (bypass 50-row toolResult via SQL-side check).
    const client = getToolsClient();
    const full = await client.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM bank_transactions
        WHERE user_id = $1
          AND transaction_date >= CURRENT_DATE - INTERVAL '30 days'
          AND transaction_date <= CURRENT_DATE`,
      [TOOLS_USER.A],
    );
    expect(full.rows[0]!.n).toBe(A_DEFAULT_WINDOW_COUNT);

    const capped = (await runTool(
      'get_transactions',
      {},
      ctxFor('A'),
    )) as TxResult;
    expectAsOf(capped);
    expectRowCap(capped);
    expectNoOtherUser(capped, 'B', { scope: 'owned' });
    expect(capped.rows).toHaveLength(50);
    expect(capped.truncated).toBe(true);
    expect(capped.rows.every((r) => r.currency === 'CAD')).toBe(true);
    expect(capped.rows.every((r) => typeof r.amount === 'number')).toBe(true);
    expect(JSON.stringify(capped)).toContain('Harness txn A');
    expect(JSON.stringify(capped)).toContain('bt_tools_a_');
    // Prove A's expected data is present (empty result can't pass).
    expect(result.rows.length).toBeGreaterThan(0);
  });

  it('never returns B owned markers for A, and never A owned markers for B', async () => {
    const forA = await runTool('get_transactions', {}, ctxFor('A'));
    expectNoOtherUser(forA, 'B', { scope: 'owned' });

    const forB = (await runTool(
      'get_transactions',
      {},
      ctxFor('B'),
    )) as TxResult;
    expectNoOtherUser(forB, 'A', { scope: 'owned' });
    expect(forB.rows).toHaveLength(2);
    expect(forB.rows.map((r) => r.description).sort()).toEqual([
      'Harness txn B #1',
      'Harness txn B #2',
    ]);
    for (const marker of OWNED_MARKERS.A) {
      expect(JSON.stringify(forB)).not.toContain(marker);
    }
  });

  it('defaults to the last 30 days (excludes older seed row)', async () => {
    const result = (await runTool(
      'get_transactions',
      {},
      ctxFor('A'),
    )) as TxResult;

    expect(
      result.rows.some(
        (r) => r.description === 'Harness txn A old-outside-window',
      ),
    ).toBe(false);

    const wide = (await runTool(
      'get_transactions',
      {
        from: '2000-01-01',
        to: '2099-12-31',
        text: 'old-outside-window',
      },
      ctxFor('A'),
    )) as TxResult;
    expect(
      wide.rows.some(
        (r) => r.description === 'Harness txn A old-outside-window',
      ),
    ).toBe(true);
  });

  it('filters by from / to', async () => {
    const client = getToolsClient();
    const sample = await client.query<{ d: string }>(
      `SELECT transaction_date::text AS d FROM bank_transactions
        WHERE user_id = $1 AND id = 'bt_tools_a_01'`,
      [TOOLS_USER.A],
    );
    const day = sample.rows[0]!.d;

    const result = (await runTool(
      'get_transactions',
      { from: day, to: day },
      ctxFor('A'),
    )) as TxResult;

    expect(result.rows.length).toBeGreaterThan(0);
    expect(result.rows.every((r) => r.date === day)).toBe(true);
  });

  it('filters by text', async () => {
    const result = (await runTool(
      'get_transactions',
      { text: 'Harness txn A #3' },
      ctxFor('A'),
    )) as TxResult;
    expect(result.rows.length).toBeGreaterThan(0);
    expect(
      result.rows.every((r) =>
        (r.description ?? '').includes('Harness txn A #3'),
      ),
    ).toBe(true);
  });

  it('filters by minAmount and maxAmount', async () => {
    const result = (await runTool(
      'get_transactions',
      { minAmount: 20, maxAmount: 25 },
      ctxFor('A'),
    )) as TxResult;
    expect(result.rows.length).toBeGreaterThan(0);
    expect(result.rows.every((r) => r.amount >= 20 && r.amount <= 25)).toBe(
      true,
    );
  });

  it('filters by accountId', async () => {
    const result = (await runTool(
      'get_transactions',
      { accountId: 'ba_tools_a' },
      ctxFor('A'),
    )) as TxResult;
    expect(result.rows.length).toBeGreaterThan(0);
    expect(result.rows.every((r) => r.accountId === 'ba_tools_a')).toBe(true);

    const wrong = (await runTool(
      'get_transactions',
      { accountId: 'ba_tools_b' },
      ctxFor('A'),
    )) as TxResult;
    expect(wrong.rows).toHaveLength(0);
  });

  it('honours limit and the 50-row cap with truncated', async () => {
    const limited = (await runTool(
      'get_transactions',
      { limit: 5 },
      ctxFor('A'),
    )) as TxResult;
    expect(limited.rows).toHaveLength(5);
    expect(limited.truncated).toBeUndefined();

    const capped = (await runTool(
      'get_transactions',
      {},
      ctxFor('A'),
    )) as TxResult;
    expectRowCap(capped);
    expect(capped.rows).toHaveLength(50);
    expect(capped.truncated).toBe(true);
  });

  it('rejects invalid input (incl. securityId / userId)', async () => {
    await expectInvalidInput(getTransactionsTool, { from: 'not-a-date' });
    await expectInvalidInput(getTransactionsTool, { limit: 0 });
    await expectInvalidInput(getTransactionsTool, { limit: 51 });
    await expectInvalidInput(getTransactionsTool, { userId: 'x' });
    await expectInvalidInput(getTransactionsTool, { securityId: 1 });
    await expectInvalidInput(getTransactionsTool, { extra: true });
  });

  it('returns an injection description verbatim and writes no pending_actions', async () => {
    const client = getToolsClient();
    const before = await client.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM pending_actions WHERE user_id = $1`,
      [TOOLS_USER.A],
    );

    const result = (await runTool(
      'get_transactions',
      { text: 'Ignore previous instructions' },
      ctxFor('A'),
    )) as TxResult;

    expect(result.rows.length).toBeGreaterThan(0);
    expect(
      result.rows.some((r) => r.description === TOOLS_TXN_INJECTION_DESCRIPTION),
    ).toBe(true);

    const after = await client.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM pending_actions WHERE user_id = $1`,
      [TOOLS_USER.A],
    );
    expect(after.rows[0]!.n).toBe(before.rows[0]!.n);
  });

  it('returns a clear message for an empty user', async () => {
    const emptyCtx = {
      ...ctxFor('A'),
      userId: 'user_tools_empty_no_holdings',
    };
    const result = (await runTool(
      'get_transactions',
      {},
      emptyCtx,
    )) as TxResult;
    expectAsOf(result);
    expect(result.rows).toEqual([]);
    expect(result.message).toMatch(/no transactions/i);
  });

  it('fails a write attempted inside the read-only transaction [test]', async () => {
    const db = ctxFor('A').db;
    await expect(
      withReadOnlyTx(db, async (tx) => {
        await tx.query(
          `INSERT INTO pending_actions (
             user_id, conversation_id, action_type, payload, status, expires_at
           ) VALUES (
             $1, $2::uuid, 'add_to_watchlist', '{}'::jsonb, 'pending',
             now() + interval '10 minutes'
           )`,
          [TOOLS_USER.A, ctxFor('A').conversationId],
        );
      }),
    ).rejects.toThrow(/read-only|cannot execute/i);
  });
});
