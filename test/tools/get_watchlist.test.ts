/**
 * get_watchlist acceptance tests (#34).
 */
import { clearTools, runTool } from '../../src/agent/tools/registry';
import { registerTxnWatchlistTools } from '../../src/agent/tools/registerTxnWatchlistTools';
import { getWatchlistTool } from '../../src/agent/tools/get_watchlist';
import { withReadOnlyTx } from '../../src/agent/tools/shared/readOnly';
import {
  closeToolsDb,
  ctxFor,
  expectAsOf,
  expectInvalidInput,
  expectNoOtherUser,
  expectRowCap,
  seedToolsDb,
  shouldRunToolsDb,
  TOOLS_AS_OF,
  TOOLS_SYMBOL,
  TOOLS_USER,
} from './harness';

if (process.env.CI === 'true' && !shouldRunToolsDb) {
  throw new Error('get_watchlist.test: CI=true but shouldRunToolsDb is false');
}

type WlResult = {
  rows: Array<{
    symbol: string;
    note: string | null;
    price: number | null;
    currency: string;
    priceDate: string | null;
  }>;
  asOf: string;
  truncated?: true;
  message?: string;
};

(shouldRunToolsDb ? describe : describe.skip)('get_watchlist', () => {
  beforeAll(async () => {
    await seedToolsDb();
    clearTools();
    registerTxnWatchlistTools();
  });

  afterAll(async () => {
    clearTools();
    await closeToolsDb();
  });

  it('returns exact A watchlist rows with latest price + currency', async () => {
    const result = (await runTool(
      'get_watchlist',
      {},
      ctxFor('A'),
    )) as WlResult;

    expectAsOf(result);
    expectRowCap(result, { truncated: false });
    expectNoOtherUser(result, 'B', { scope: 'owned' });

    expect(result.rows).toHaveLength(2);
    expect(result.rows).toEqual([
      expect.objectContaining({
        symbol: TOOLS_SYMBOL.AAPL,
        currency: 'USD',
        price: 190,
        priceDate: TOOLS_AS_OF,
        note: 'A watches TAAPL',
      }),
      expect.objectContaining({
        symbol: TOOLS_SYMBOL.VTI,
        currency: 'USD',
        price: 250,
        priceDate: TOOLS_AS_OF,
        note: 'A watches TVTI',
      }),
    ]);

    expect(result.rows.some((r) => r.note === 'B watches BONLY')).toBe(false);
    expect(result.rows.some((r) => r.symbol === TOOLS_SYMBOL.BONLY)).toBe(
      false,
    );
    // No securityId on the model-facing row.
    expect(JSON.stringify(result)).not.toMatch(/securityId|security_id/);
  });

  it('never returns A owned markers for B; B sees exact BONLY row', async () => {
    const forB = (await runTool(
      'get_watchlist',
      {},
      ctxFor('B'),
    )) as WlResult;
    expectNoOtherUser(forB, 'A', { scope: 'owned' });
    expect(forB.rows).toEqual([
      expect.objectContaining({
        symbol: TOOLS_SYMBOL.BONLY,
        note: 'B watches BONLY',
        currency: 'USD',
      }),
    ]);
  });

  it('rejects invalid input (incl. securityId / userId)', async () => {
    await expectInvalidInput(getWatchlistTool, { symbol: 'TAAPL' });
    await expectInvalidInput(getWatchlistTool, { userId: 'x' });
    await expectInvalidInput(getWatchlistTool, { securityId: 1 });
  });

  it('returns a clear message for an empty user', async () => {
    const emptyCtx = {
      ...ctxFor('A'),
      userId: 'user_tools_empty_no_holdings',
    };
    const result = (await runTool('get_watchlist', {}, emptyCtx)) as WlResult;
    expectAsOf(result);
    expect(result.rows).toEqual([]);
    expect(result.message).toMatch(/empty/i);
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
