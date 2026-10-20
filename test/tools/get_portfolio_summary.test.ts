import { clearTools, runTool } from '../../src/agent/tools/registry';
import { registerReadTools } from '../../src/agent/tools/registerReadTools';
import { getPortfolioSummaryTool } from '../../src/agent/tools/get_portfolio_summary';
import {
  closeToolsDb,
  ctxFor,
  expectAsOf,
  expectInvalidInput,
  expectNoOtherUser,
  seedToolsDb,
  shouldRunToolsDb,
  TOOLS_AS_OF,
  TOOLS_B_DISTINCTIVE_VALUE,
  TOOLS_SYMBOL,
} from './harness';

if (process.env.CI === 'true' && !shouldRunToolsDb) {
  throw new Error('get_portfolio_summary.test: CI=true but shouldRunToolsDb is false');
}

/** Expected CAD total from fixture holdings × fixture FX (USD→CAD=1.36, USD→INR=83.5). */
function expectedCadTotal(): number {
  const usdCad = 1.36;
  const usdInr = 83.5;
  return (
    1900 * usdCad + // TAAPL
    2200 + // TSHOP CA
    75000 * (usdCad / usdInr) + // TINFY
    1250 * usdCad + // TVTI
    10000 * (usdCad / usdInr) + // TINEUNC
    500 * usdCad + // TFLAT
    36 * usdCad // TORPHAN
  );
}

(shouldRunToolsDb ? describe : describe.skip)('get_portfolio_summary', () => {
  beforeAll(async () => {
    await seedToolsDb();
    clearTools();
    registerReadTools();
  });

  afterAll(async () => {
    await closeToolsDb();
    clearTools();
  });

  it('returns exact FX-converted total from fixture rates [test]', async () => {
    const result = (await runTool(
      'get_portfolio_summary',
      { currency: 'CAD' },
      ctxFor('A', 'CAD'),
    )) as {
      total: number;
      dayChange: number;
      asOf: string;
      currency: string;
      allocationByCurrency: Array<{ key: string; value: number }>;
      allocationByAccountType: Array<{ key: string; value: number }>;
      allocationBySector: Array<{ key: string; value: number }>;
      missingPrices: Array<{ symbol: string }>;
      rows: unknown[];
    };

    expectAsOf(result);
    expect(result.asOf).toBe(TOOLS_AS_OF);
    expect(result.currency).toBe('CAD');
    expectNoOtherUser(result, 'B');

    const expected = expectedCadTotal();
    expect(result.total).toBeCloseTo(expected, 2);
    expect(Math.abs(result.total - expected)).toBeLessThanOrEqual(0.01);
    // Distinctive B value must not leak into A's total.
    expect(result.total).not.toBeCloseTo(TOOLS_B_DISTINCTIVE_VALUE * 1.36, 0);

    // A's expected holdings are present via allocations / missingPrices.
    expect(result.missingPrices.map((m) => m.symbol)).toContain(
      TOOLS_SYMBOL.NOPRICE,
    );
    expect(result.allocationBySector.map((a) => a.key)).toEqual(
      expect.arrayContaining(['ETF / Fund', 'Unclassified', 'Information Technology']),
    );
    expect(result.allocationByCurrency.map((a) => a.key).sort()).toEqual([
      'CAD',
      'INR',
      'USD',
    ]);

    const sum = (rows: Array<{ value: number }>) =>
      rows.reduce((a, r) => a + r.value, 0);
    expect(Math.abs(sum(result.allocationByCurrency) - result.total)).toBeLessThanOrEqual(
      0.01,
    );
    expect(Math.abs(sum(result.allocationByAccountType) - result.total)).toBeLessThanOrEqual(
      0.01,
    );
    expect(Math.abs(sum(result.allocationBySector) - result.total)).toBeLessThanOrEqual(
      0.01,
    );
  });

  it('scopes users: B owned markers absent from A; reverse check', async () => {
    const asA = await runTool('get_portfolio_summary', {}, ctxFor('A'));
    expectNoOtherUser(asA, 'B');
    expect((asA as { total: number }).total).toBeGreaterThan(0);

    const asB = (await runTool(
      'get_portfolio_summary',
      { currency: 'USD' },
      ctxFor('B', 'USD'),
    )) as { total: number };
    expectNoOtherUser(asB, 'A');
    expect(asB.total).toBeCloseTo(TOOLS_B_DISTINCTIVE_VALUE, 2);
  });

  it('returns empty result + message for a user with no holdings [test]', async () => {
    const emptyCtx = {
      ...ctxFor('A'),
      userId: 'user_tools_empty_no_holdings',
    };
    const result = (await runTool(
      'get_portfolio_summary',
      {},
      emptyCtx,
    )) as {
      rows: unknown[];
      total: number;
      message?: string;
    };
    expect(result.total).toBe(0);
    expect(result.rows).toEqual([]);
    expect(result.message).toMatch(/no holdings/i);
  });

  it('rejects invalid input with structured error [test]', async () => {
    await expectInvalidInput(getPortfolioSummaryTool, {
      currency: 'EUR',
    });
  });
});
