import { clearTools, runTool } from '../../src/agent/tools/registry';
import { registerReadTools } from '../../src/agent/tools/registerReadTools';
import { getPriceHistoryTool } from '../../src/agent/tools/get_price_history';
import { SERIES_POINT_CAP } from '../../src/agent/tools/shared/downsample';
import {
  closeToolsDb,
  ctxFor,
  expectAsOf,
  expectInvalidInput,
  seedToolsDb,
  shouldRunToolsDb,
  TOOLS_SYMBOL,
} from './harness';

if (process.env.CI === 'true' && !shouldRunToolsDb) {
  throw new Error('get_price_history.test: CI=true but shouldRunToolsDb is false');
}

(shouldRunToolsDb ? describe : describe.skip)('get_price_history', () => {
  beforeAll(async () => {
    await seedToolsDb();
    clearTools();
    registerReadTools();
  });

  afterAll(async () => {
    await closeToolsDb();
    clearTools();
  });

  it('returns daily closes with asOf and downsamples 1Y to ≤50 [test]', async () => {
    const result = (await runTool(
      'get_price_history',
      { symbol: TOOLS_SYMBOL.AAPL, range: '1Y' },
      ctxFor('A'),
    )) as {
      rows: Array<{ date: string; close: number }>;
      asOf: string;
      sampled?: boolean;
      symbol: string;
    };

    expectAsOf(result);
    // Global-data tool: TAAPL ticker is expected; do not use owned-marker scoping.
    expect(result.symbol).toBe(TOOLS_SYMBOL.AAPL);
    expect(result.rows.length).toBeGreaterThan(0);
    expect(result.rows.length).toBeLessThanOrEqual(SERIES_POINT_CAP);
    expect(result.sampled).toBe(true);
    expect(result.rows[0]!.date < result.rows[result.rows.length - 1]!.date).toBe(
      true,
    );
  });

  it('returns AMBIGUOUS_SYMBOL for dual-listed ticker [test]', async () => {
    const result = (await runTool(
      'get_price_history',
      { symbol: TOOLS_SYMBOL.SHOP, range: '1M' },
      ctxFor('A'),
    )) as {
      error: {
        code: string;
        options?: Array<{ retryAs: string; market: string }>;
      };
    };
    expect(result.error.code).toBe('AMBIGUOUS_SYMBOL');
    expect(result.error.options).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          market: 'CA',
          retryAs: `${TOOLS_SYMBOL.SHOP}.TO`,
        }),
      ]),
    );
  });

  it('resolves TSHOP.TO to the CA series [test]', async () => {
    const result = (await runTool(
      'get_price_history',
      { symbol: `${TOOLS_SYMBOL.SHOP}.TO`, range: '1M' },
      ctxFor('A'),
    )) as {
      symbol: string;
      market: string;
      currency: string;
      rows: Array<{ date: string; close: number }>;
      error?: { code: string };
    };
    expect(result.error).toBeUndefined();
    expect(result.symbol).toBe(TOOLS_SYMBOL.SHOP);
    expect(result.market).toBe('CA');
    expect(result.currency).toBe('CAD');
    expect(result.rows.length).toBeGreaterThan(0);
    const last = result.rows[result.rows.length - 1]!;
    // Seed CA TSHOP as-of close is 110; history series is ~100-base + drift.
    expect(last.close).toBeGreaterThan(100);
    expect(last.close).toBeLessThan(120);
  });

  it('rejects invalid range [test]', async () => {
    await expectInvalidInput(getPriceHistoryTool, {
      symbol: TOOLS_SYMBOL.AAPL,
      range: '2Y',
    });
  });

  it('skips non-trading days (weekend gaps in series)', async () => {
    const result = (await runTool(
      'get_price_history',
      { symbol: TOOLS_SYMBOL.AAPL, range: '1M' },
      ctxFor('A'),
    )) as { rows: Array<{ date: string }> };
    expect(result.rows.length).toBeGreaterThan(0);
    for (const row of result.rows) {
      const dow = new Date(`${row.date}T00:00:00Z`).getUTCDay();
      expect(dow).not.toBe(0);
      expect(dow).not.toBe(6);
    }
  });
});
