/**
 * resolveSymbol against the seeded harness.
 */
import { resolveSymbol } from '../../../src/agent/tools/shared/symbols';
import {
  closeToolsDb,
  ctxFor,
  seedToolsDb,
  shouldRunToolsDb,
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
    const result = await resolveSymbol(db(), 'AAPL');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.security.symbol).toBe('AAPL');
    expect(result.security.market).toBe('US');
  });

  it('resolves by case-insensitive name prefix', async () => {
    const result = await resolveSymbol(db(), 'Apple');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.security.symbol).toBe('AAPL');
  });

  it('returns AMBIGUOUS_SYMBOL for a dual-listed ticker [test]', async () => {
    const result = await resolveSymbol(db(), 'SHOP');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('AMBIGUOUS_SYMBOL');
    expect(result.error.options).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ symbol: 'SHOP', market: 'US' }),
        expect.objectContaining({ symbol: 'SHOP', market: 'CA' }),
      ]),
    );
    expect(result.error.options).toHaveLength(2);
  });

  it('strips exchange suffix then still reports AMBIGUOUS when dual-listed', async () => {
    // SHOP.TO base is SHOP → still two markets in the seed.
    const result = await resolveSymbol(db(), 'SHOP.TO');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('AMBIGUOUS_SYMBOL');
  });

  it('returns UNKNOWN_SYMBOL when nothing matches', async () => {
    const result = await resolveSymbol(db(), 'NOTAREALTICKER');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('UNKNOWN_SYMBOL');
  });
});
