/**
 * propose_add_to_watchlist / propose_remove_from_watchlist (#34).
 * Isolation: reseed in beforeEach (writes pending_actions).
 */
import { clearTools, runTool } from '../../src/agent/tools/registry';
import { registerTxnWatchlistTools } from '../../src/agent/tools/registerTxnWatchlistTools';
import {
  proposeAddToWatchlistTool,
  proposeRemoveFromWatchlistTool,
} from '../../src/agent/tools/propose_watchlist';
import {
  closeToolsDb,
  ctxFor,
  expectInvalidInput,
  expectNoOtherUser,
  getToolsClient,
  seedToolsDb,
  shouldRunToolsDb,
  TOOLS_SYMBOL,
  TOOLS_USER,
} from './harness';

if (process.env.CI === 'true' && !shouldRunToolsDb) {
  throw new Error(
    'propose_watchlist.test: CI=true but shouldRunToolsDb is false',
  );
}

type ProposeOk = {
  pendingActionId: string;
  summary: string;
};

type ProposeErr = {
  error: {
    code: string;
    message: string;
    options?: Array<{
      symbol: string;
      market: string;
      retryAs: string;
    }>;
  };
};

(shouldRunToolsDb ? describe : describe.skip)('propose_* watchlist tools', () => {
  beforeEach(async () => {
    await seedToolsDb();
    clearTools();
    registerTxnWatchlistTools();
  });

  afterAll(async () => {
    clearTools();
    await closeToolsDb();
  });

  async function watchlistCount(userId: string): Promise<number> {
    const client = getToolsClient();
    const result = await client.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM watchlist WHERE user_id = $1`,
      [userId],
    );
    return result.rows[0]!.n;
  }

  async function pendingFor(userId: string) {
    const client = getToolsClient();
    return client.query<{
      id: string;
      action_type: string;
      status: string;
      payload: {
        security_id: number;
        symbol: string;
        note: string | null;
      };
      expires_at: Date;
      conversation_id: string;
      user_id: string;
    }>(
      `SELECT id::text AS id, action_type, status, payload, expires_at,
              conversation_id::text AS conversation_id, user_id
         FROM pending_actions
        WHERE user_id = $1
        ORDER BY created_at`,
      [userId],
    );
  }

  it('propose_add writes exactly one pending_actions row; watchlist unchanged', async () => {
    const beforeWl = await watchlistCount(TOOLS_USER.A);
    expect(beforeWl).toBe(2);
    const ctx = ctxFor('A');

    const result = (await runTool(
      'propose_add_to_watchlist',
      { symbol: TOOLS_SYMBOL.AAPL, note: 'want more' },
      ctx,
    )) as ProposeOk;

    expect(result.pendingActionId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(result.summary).toBe(`Add ${TOOLS_SYMBOL.AAPL} to your watchlist`);
    expectNoOtherUser(result, 'B', { scope: 'owned' });

    expect(await watchlistCount(TOOLS_USER.A)).toBe(beforeWl);

    const pending = await pendingFor(TOOLS_USER.A);
    expect(pending.rows).toHaveLength(1);
    const row = pending.rows[0]!;
    expect(row.action_type).toBe('add_to_watchlist');
    expect(row.status).toBe('pending');
    expect(row.conversation_id).toBe(ctx.conversationId);
    expect(row.user_id).toBe(TOOLS_USER.A);
    expect(row.payload.symbol).toBe(TOOLS_SYMBOL.AAPL);
    expect(row.payload.note).toBe('want more');
    expect(typeof row.payload.security_id).toBe('number');

    const expiresMs = new Date(row.expires_at).getTime();
    const deltaMin = (expiresMs - Date.now()) / 60_000;
    expect(deltaMin).toBeGreaterThan(9);
    expect(deltaMin).toBeLessThan(11);

    expect((await pendingFor(TOOLS_USER.B)).rows).toHaveLength(0);
  });

  it('propose_remove writes remove_from_watchlist even when absent', async () => {
    const beforeWl = await watchlistCount(TOOLS_USER.A);
    const result = (await runTool(
      'propose_remove_from_watchlist',
      { symbol: TOOLS_SYMBOL.INFY },
      ctxFor('A'),
    )) as ProposeOk;

    expect(result.summary).toBe(
      `Remove ${TOOLS_SYMBOL.INFY} from your watchlist`,
    );
    expect(await watchlistCount(TOOLS_USER.A)).toBe(beforeWl);

    const pending = await pendingFor(TOOLS_USER.A);
    expect(pending.rows).toHaveLength(1);
    expect(pending.rows[0]!.action_type).toBe('remove_from_watchlist');
    expect(pending.rows[0]!.payload.symbol).toBe(TOOLS_SYMBOL.INFY);
    expect(pending.rows[0]!.payload.note).toBeNull();
  });

  it('proposing add succeeds when the symbol is already on the watchlist', async () => {
    const beforeWl = await watchlistCount(TOOLS_USER.A);
    const result = (await runTool(
      'propose_add_to_watchlist',
      { symbol: TOOLS_SYMBOL.AAPL },
      ctxFor('A'),
    )) as ProposeOk;
    expect(result.summary).toBe(`Add ${TOOLS_SYMBOL.AAPL} to your watchlist`);
    expect(await watchlistCount(TOOLS_USER.A)).toBe(beforeWl);
  });

  it('UNKNOWN_SYMBOL leaves no pending_actions row', async () => {
    const result = (await runTool(
      'propose_add_to_watchlist',
      { symbol: 'NOTAREALTICKER' },
      ctxFor('A'),
    )) as ProposeErr;
    expect(result.error.code).toBe('UNKNOWN_SYMBOL');
    expect((await pendingFor(TOOLS_USER.A)).rows).toHaveLength(0);
  });

  it('AMBIGUOUS_SYMBOL (TSHOP) leaves no row; options carry exact retryAs', async () => {
    const result = (await runTool(
      'propose_remove_from_watchlist',
      { symbol: TOOLS_SYMBOL.SHOP },
      ctxFor('A'),
    )) as ProposeErr;
    expect(result.error.code).toBe('AMBIGUOUS_SYMBOL');
    expect(result.error.options).toHaveLength(2);
    const retryAs = (result.error.options ?? []).map((o) => o.retryAs).sort();
    expect(retryAs).toEqual(['TSHOP.NYSE', 'TSHOP.TO']);
    expect((await pendingFor(TOOLS_USER.A)).rows).toHaveLength(0);
  });

  it('suffixed retryAs resolves and writes one pending row', async () => {
    const result = (await runTool(
      'propose_add_to_watchlist',
      { symbol: 'TSHOP.TO' },
      ctxFor('A'),
    )) as ProposeOk;
    expect(result.summary).toBe(`Add ${TOOLS_SYMBOL.SHOP} to your watchlist`);
    const pending = await pendingFor(TOOLS_USER.A);
    expect(pending.rows).toHaveLength(1);
    expect(pending.rows[0]!.payload.symbol).toBe(TOOLS_SYMBOL.SHOP);
  });

  it('B never appears in A pending_actions (both directions)', async () => {
    await runTool(
      'propose_add_to_watchlist',
      { symbol: TOOLS_SYMBOL.AAPL, note: 'A watches' },
      ctxFor('A'),
    );
    await runTool(
      'propose_add_to_watchlist',
      { symbol: TOOLS_SYMBOL.BONLY, note: 'B watches' },
      ctxFor('B'),
    );

    const aPending = await pendingFor(TOOLS_USER.A);
    const bPending = await pendingFor(TOOLS_USER.B);
    expect(aPending.rows).toHaveLength(1);
    expect(bPending.rows).toHaveLength(1);
    expectNoOtherUser(aPending.rows, 'B', { scope: 'owned' });
    expectNoOtherUser(bPending.rows, 'A', { scope: 'owned' });
    expect(aPending.rows[0]!.user_id).toBe(TOOLS_USER.A);
    expect(bPending.rows[0]!.user_id).toBe(TOOLS_USER.B);
  });

  it('rejects securityId / userId input (symbol only)', async () => {
    await expectInvalidInput(proposeAddToWatchlistTool, {});
    await expectInvalidInput(proposeAddToWatchlistTool, { userId: 'x' });
    await expectInvalidInput(proposeAddToWatchlistTool, {
      symbol: 'TAAPL',
      securityId: 1,
    });
    await expectInvalidInput(proposeRemoveFromWatchlistTool, { note: 'x' });
    await expectInvalidInput(proposeRemoveFromWatchlistTool, {
      symbol: 'TAAPL',
      securityId: 99,
    });
    await expectInvalidInput(proposeRemoveFromWatchlistTool, {
      symbol: 'TAAPL',
      extra: 1,
    });
  });
});
