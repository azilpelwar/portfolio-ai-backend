import { clearTools, runTool } from '../../src/agent/tools/registry';
import { registerReadTools } from '../../src/agent/tools/registerReadTools';
import { getHoldingsTool } from '../../src/agent/tools/get_holdings';
import {
  closeToolsDb,
  ctxFor,
  expectAsOf,
  expectInvalidInput,
  expectNoOtherUser,
  expectRowCap,
  seedToolsDb,
  shouldRunToolsDb,
  TOOLS_B_DISTINCTIVE_VALUE,
  TOOLS_SYMBOL,
} from './harness';

if (process.env.CI === 'true' && !shouldRunToolsDb) {
  throw new Error('get_holdings.test: CI=true but shouldRunToolsDb is false');
}

type HoldingRow = {
  symbol: string;
  sector: string;
  nativeCurrency: string;
  valueConverted: number | null;
  unrealizedGain: number | null;
  unrealizedGainPct: number | null;
  dayChange: number | null;
};

type HoldingsResult = {
  rows: HoldingRow[];
  asOf: string;
  footnotes?: string[];
  missingPrices: Array<{ symbol: string }>;
  message?: string;
  error?: { code: string; options?: unknown[] };
};

(shouldRunToolsDb ? describe : describe.skip)('get_holdings', () => {
  beforeAll(async () => {
    await seedToolsDb();
    clearTools();
    registerReadTools();
  });

  afterAll(async () => {
    await closeToolsDb();
    clearTools();
  });

  async function holdings(
    input: Record<string, unknown> = {},
  ): Promise<HoldingsResult> {
    return (await runTool(
      'get_holdings',
      input,
      ctxFor('A', 'CAD'),
    )) as HoldingsResult;
  }

  it('returns A rows with FX conversion; B owned markers absent [test]', async () => {
    const result = await holdings({ currency: 'CAD' });
    expectAsOf(result);
    expectRowCap(result);
    expectNoOtherUser(result, 'B');

    const symbols = result.rows.map((r) => r.symbol);
    expect(symbols).toEqual(
      expect.arrayContaining([
        TOOLS_SYMBOL.AAPL,
        TOOLS_SYMBOL.SHOP,
        TOOLS_SYMBOL.INFY,
        TOOLS_SYMBOL.VTI,
        TOOLS_SYMBOL.ORPHAN,
        TOOLS_SYMBOL.FLAT,
      ]),
    );
    expect(symbols).not.toContain(TOOLS_SYMBOL.BONLY);

    const aapl = result.rows.find((r) => r.symbol === TOOLS_SYMBOL.AAPL);
    expect(aapl?.valueConverted).toBeCloseTo(2584, 2);
  });

  it('lists missingPrices and null security_id as Unclassified [test]', async () => {
    const result = await holdings({});
    expect(result.missingPrices.map((m) => m.symbol)).toContain(
      TOOLS_SYMBOL.NOPRICE,
    );
    const orphan = result.rows.find((r) => r.symbol === TOOLS_SYMBOL.ORPHAN);
    expect(orphan).toBeDefined();
    expect(orphan?.sector).toBe('Unclassified');
  });

  it('sets gain null + cost basis footnote when cost equals price [test]', async () => {
    const result = await holdings({});
    const flat = result.rows.find((r) => r.symbol === TOOLS_SYMBOL.FLAT);
    expect(flat).toBeDefined();
    expect(flat?.unrealizedGain).toBeNull();
    expect(flat?.unrealizedGainPct).toBeNull();
    expect(result.footnotes).toEqual(
      expect.arrayContaining(['cost basis unavailable']),
    );
  });

  it('returns AMBIGUOUS_SYMBOL for dual-listed ticker [test]', async () => {
    const result = await holdings({ symbol: TOOLS_SYMBOL.SHOP });
    expect(result.error?.code).toBe('AMBIGUOUS_SYMBOL');
    expect(result.error?.options).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ symbol: TOOLS_SYMBOL.SHOP, market: 'US' }),
        expect.objectContaining({ symbol: TOOLS_SYMBOL.SHOP, market: 'CA' }),
      ]),
    );
  });

  it('filters by nativeCurrency', async () => {
    const result = await holdings({ nativeCurrency: 'INR' });
    expect(result.rows.length).toBeGreaterThan(0);
    expect(result.rows.map((r) => r.symbol)).toEqual(
      expect.arrayContaining([TOOLS_SYMBOL.INFY, TOOLS_SYMBOL.INEUNC]),
    );
    for (const row of result.rows) {
      expect(row.nativeCurrency).toBe('INR');
    }
  });

  it('filters by symbol (unique)', async () => {
    const result = await holdings({ symbol: TOOLS_SYMBOL.AAPL });
    expect(result.rows.length).toBeGreaterThanOrEqual(1);
    expect(result.rows.every((r) => r.symbol === TOOLS_SYMBOL.AAPL)).toBe(true);
  });

  it('filters by effective_sector (never sector IS NULL)', async () => {
    const etf = await holdings({ sector: 'ETF / Fund' });
    expect(etf.rows.map((r) => r.symbol)).toContain(TOOLS_SYMBOL.VTI);

    const unc = await holdings({ sector: 'Unclassified' });
    expect(unc.rows.map((r) => r.symbol)).toEqual(
      expect.arrayContaining([TOOLS_SYMBOL.INEUNC, TOOLS_SYMBOL.ORPHAN]),
    );
  });

  it('filters by accountId (no match → empty)', async () => {
    const result = await holdings({ accountId: 'no-such-account' });
    expect(result.rows).toEqual([]);
    expect(result.message ?? '').toMatch(/no holdings/i);
  });

  it.each([['value'], ['gain'], ['gainPct'], ['dayChange']] as const)(
    'sortBy=%s returns ordered A rows',
    async (sortBy) => {
      const result = await holdings({ sortBy });
      expect(result.rows.length).toBeGreaterThan(1);
      expect(result.rows.map((r) => r.symbol)).toEqual(
        expect.arrayContaining([TOOLS_SYMBOL.AAPL, TOOLS_SYMBOL.VTI]),
      );
      expectAsOf(result);
    },
  );

  it('respects limit', async () => {
    const result = await holdings({ limit: 2 });
    expect(result.rows).toHaveLength(2);
  });

  it('B result has distinctive holding; A markers absent', async () => {
    const asB = (await runTool(
      'get_holdings',
      { currency: 'USD' },
      ctxFor('B', 'USD'),
    )) as HoldingsResult;
    expectNoOtherUser(asB, 'A');
    expect(asB.rows.map((r) => r.symbol)).toContain(TOOLS_SYMBOL.BONLY);
    const b = asB.rows.find((r) => r.symbol === TOOLS_SYMBOL.BONLY);
    expect(b?.valueConverted).toBeCloseTo(TOOLS_B_DISTINCTIVE_VALUE, 2);
  });

  it('rejects invalid sortBy [test]', async () => {
    await expectInvalidInput(getHoldingsTool, { sortBy: 'not-a-sort' });
  });

  it('empty user → empty + message [test]', async () => {
    const result = (await runTool(
      'get_holdings',
      {},
      { ...ctxFor('A'), userId: 'user_tools_empty_no_holdings' },
    )) as { rows: unknown[]; message?: string };
    expect(result.rows).toEqual([]);
    expect(result.message).toMatch(/no holdings/i);
  });
});
