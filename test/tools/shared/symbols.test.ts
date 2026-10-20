/**
 * resolveSymbol against the seeded harness.
 */
import {
  normalizeSymbolInput,
  resolveSymbol,
} from '../../../src/agent/tools/shared/symbols';
import {
  closeToolsDb,
  ctxFor,
  seedToolsDb,
  shouldRunToolsDb,
  TOOLS_SYMBOL,
} from '../harness';

if (process.env.CI === 'true' && !shouldRunToolsDb) {
  throw new Error('symbols.test: CI=true but shouldRunToolsDb is false');
}

(shouldRunToolsDb ? describe : describe.skip)('resolveSymbol', () => {
  beforeAll(async () => {
    await seedToolsDb();
  });

  afterAll(async () => {
    await closeToolsDb();
  });

  function db() {
    return ctxFor('A').db;
  }

  it('resolves an exact unique symbol', async () => {
    const result = await resolveSymbol(db(), TOOLS_SYMBOL.AAPL);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.security.symbol).toBe(TOOLS_SYMBOL.AAPL);
    expect(result.security.market).toBe('US');
  });

  it('resolves by case-insensitive name prefix', async () => {
    const result = await resolveSymbol(db(), 'Tools Apple');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.security.symbol).toBe(TOOLS_SYMBOL.AAPL);
  });

  it('returns AMBIGUOUS_SYMBOL with retryAs for a bare dual-listed ticker [test]', async () => {
    const result = await resolveSymbol(db(), TOOLS_SYMBOL.SHOP);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('AMBIGUOUS_SYMBOL');
    expect(result.error.options).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          symbol: TOOLS_SYMBOL.SHOP,
          market: 'US',
          retryAs: `${TOOLS_SYMBOL.SHOP}.NYSE`,
        }),
        expect.objectContaining({
          symbol: TOOLS_SYMBOL.SHOP,
          market: 'CA',
          retryAs: `${TOOLS_SYMBOL.SHOP}.TO`,
        }),
      ]),
    );
    expect(result.error.options).toHaveLength(2);
    expect(result.error.message).toMatch(/retryAs|suffixed|\.TO/i);
  });

  it('resolves TSHOP.TO to the CA listing [test]', async () => {
    const result = await resolveSymbol(db(), `${TOOLS_SYMBOL.SHOP}.TO`);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.security.symbol).toBe(TOOLS_SYMBOL.SHOP);
    expect(result.security.market).toBe('CA');
  });

  it('resolves TSHOP.NYSE to the US listing [test]', async () => {
    const result = await resolveSymbol(db(), `${TOOLS_SYMBOL.SHOP}.NYSE`);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.security.symbol).toBe(TOOLS_SYMBOL.SHOP);
    expect(result.security.market).toBe('US');
  });

  it('returns UNKNOWN_SYMBOL when nothing matches', async () => {
    const result = await resolveSymbol(db(), 'NOTAREALTICKER');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('UNKNOWN_SYMBOL');
  });

  it('does not treat % / _ as ILIKE wildcards in name prefix [N5]', async () => {
    const percent = await resolveSymbol(db(), '%');
    expect(percent.ok).toBe(false);
    if (!percent.ok) {
      expect(percent.error.code).toBe('UNKNOWN_SYMBOL');
    }

    const underscore = await resolveSymbol(db(), '_');
    expect(underscore.ok).toBe(false);
    if (!underscore.ok) {
      expect(underscore.error.code).toBe('UNKNOWN_SYMBOL');
    }
  });

  it.each([
    ['TINFY.NS', 'IN'],
    ['TINFY.NSE', 'IN'],
    ['TINFY.BO', 'IN'],
  ] as const)(
    'resolves %s to the IN listing [N13]',
    async (ticker, market) => {
      const result = await resolveSymbol(db(), ticker);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.security.symbol).toBe(TOOLS_SYMBOL.INFY);
      expect(result.security.market).toBe(market);
    },
  );

  it('returns UNKNOWN for TINFY.TO (wrong-market suffix) [N13]', async () => {
    const result = await resolveSymbol(db(), `${TOOLS_SYMBOL.INFY}.TO`);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('UNKNOWN_SYMBOL');
  });

  it('maps .V exchange suffix to CA market hint [N13]', () => {
    expect(normalizeSymbolInput('FAKE.V').marketHint).toBe('CA');
    expect(normalizeSymbolInput('FAKE.TRV').marketHint).toBe('CA');
  });
});
