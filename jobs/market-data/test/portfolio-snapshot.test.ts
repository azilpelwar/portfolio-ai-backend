import { describe, expect, it } from 'vitest';
import { parseArgs } from '../src/cli.js';
import { loadCommandConfig } from '../src/config.js';
import { classifyHolding, type ClassificationInput } from '../src/snapshot/classify.js';
import { dayChange } from '../src/snapshot/day-change.js';
import { UPDATE_HOLDINGS_SQL } from '../src/snapshot/sql.js';

const baseEnv = {
  DB_HOST: 'localhost',
  DB_PORT: '5432',
  DB_NAME: 'portfolio_snapshot_test',
  DB_USER: 'portfolio_user',
  DB_PASSWORD: 'secret',
  DB_SSL: 'false',
};

function priced(overrides: Partial<ClassificationInput> = {}): ClassificationInput {
  return {
    securityId: 1,
    isActive: true,
    holdingCurrency: 'USD',
    securityCurrency: 'USD',
    priceDate: '2026-10-19',
    marketLastTradingDate: '2026-10-19',
    snapshotDate: '2026-10-19',
    ...overrides,
  };
}

describe('classifyHolding', () => {
  it('covers all six statuses', () => {
    expect(classifyHolding(priced({ securityId: null }))).toBe('no_security');
    expect(classifyHolding(priced({ isActive: false }))).toBe('unsupported');
    expect(classifyHolding(priced({ securityCurrency: 'CAD' }))).toBe('currency_mismatch');
    expect(classifyHolding(priced({ priceDate: null }))).toBe('no_price');
    expect(classifyHolding(priced({ priceDate: '2026-10-16' }))).toBe('stale');
    expect(classifyHolding(priced())).toBe('priced');
  });

  it('uses first-match precedence', () => {
    expect(
      classifyHolding(
        priced({
          securityId: null,
          isActive: false,
          securityCurrency: 'CAD',
          priceDate: null,
        }),
      ),
    ).toBe('no_security');
    expect(
      classifyHolding(
        priced({
          isActive: false,
          securityCurrency: 'CAD',
          priceDate: null,
        }),
      ),
    ).toBe('unsupported');
    expect(classifyHolding(priced({ securityCurrency: 'CAD', priceDate: null }))).toBe('currency_mismatch');
    expect(classifyHolding(priced({ priceDate: null, marketLastTradingDate: '2026-10-01' }))).toBe('no_price');
  });

  it('keeps an INR price that is the India market last trading date', () => {
    expect(
      classifyHolding(
        priced({
          holdingCurrency: 'INR',
          securityCurrency: 'INR',
          priceDate: '2026-10-16',
          marketLastTradingDate: '2026-10-16',
          snapshotDate: '2026-10-19',
        }),
      ),
    ).toBe('priced');
  });

  it('marks a price older than seven days stale even when the market has not traded since', () => {
    expect(
      classifyHolding(
        priced({
          priceDate: '2026-10-11',
          marketLastTradingDate: '2026-10-11',
          snapshotDate: '2026-10-19',
        }),
      ),
    ).toBe('stale');
    expect(
      classifyHolding(
        priced({
          priceDate: '2026-10-12',
          marketLastTradingDate: '2026-10-12',
          snapshotDate: '2026-10-19',
        }),
      ),
    ).toBe('priced');
  });
});

describe('dayChange', () => {
  it('is zero when the price is behind the market last trading date', () => {
    expect(
      dayChange({
        shares: 10,
        close: 12,
        prevClose: 10,
        priceDate: '2026-10-16',
        marketLastDate: '2026-10-19',
      }),
    ).toEqual({ dayChange: 0, dayChangePercent: 0 });
  });

  it('uses the close move only when that security traded on the market last date', () => {
    expect(
      dayChange({
        shares: 10,
        close: 12,
        prevClose: 10,
        priceDate: '2026-10-19',
        marketLastDate: '2026-10-19',
      }),
    ).toEqual({ dayChange: 20, dayChangePercent: 20 });
    expect(
      dayChange({
        shares: 10,
        close: 12,
        prevClose: null,
        priceDate: '2026-10-19',
        marketLastDate: '2026-10-19',
      }),
    ).toEqual({ dayChange: 0, dayChangePercent: 0 });
  });
});

describe('holdings update market date', () => {
  it('takes the last trading date from active securities only', () => {
    expect(UPDATE_HOLDINGS_SQL).toMatch(
      /mkt AS \(SELECT s\.market, max\(lp\.price_date\) AS last_date\s+FROM securities s JOIN lp ON lp\.security_id = s\.id\s+WHERE s\.is_active\s+GROUP BY s\.market\)/,
    );
  });
});

describe('provider key config', () => {
  it('loads portfolio-snapshot without provider keys and rejects sync without them', () => {
    const snapshot = loadCommandConfig('portfolio-snapshot', baseEnv);
    expect(snapshot.DB_NAME).toBe('portfolio_snapshot_test');
    expect(snapshot.TIINGO_API_KEY).toBeUndefined();

    expect(() => loadCommandConfig('sync', baseEnv)).toThrow(/TIINGO_API_KEY/);
    expect(() => loadCommandConfig('backfill', { ...baseEnv, TIINGO_API_KEY: 'tiingo' })).toThrow(
      /ALPHA_VANTAGE_API_KEY/,
    );
    expect(() =>
      loadCommandConfig('sync', { ...baseEnv, TIINGO_API_KEY: ' ', ALPHA_VANTAGE_API_KEY: '' }),
    ).toThrow(/TIINGO_API_KEY, ALPHA_VANTAGE_API_KEY/);

    const sync = loadCommandConfig('sync', {
      ...baseEnv,
      TIINGO_API_KEY: 'tiingo',
      ALPHA_VANTAGE_API_KEY: 'alpha',
    });
    expect(sync.TIINGO_API_KEY).toBe('tiingo');
    expect(sync.ALPHA_VANTAGE_API_KEY).toBe('alpha');
  });
});

describe('portfolio-snapshot cli', () => {
  it('parses force and dry-run', () => {
    expect(parseArgs(['portfolio-snapshot'])).toEqual({
      ok: true,
      command: 'portfolio-snapshot',
      options: { force: false, dryRun: false },
    });
    expect(parseArgs(['portfolio-snapshot', '--force', '--dry-run'])).toEqual({
      ok: true,
      command: 'portfolio-snapshot',
      options: { force: true, dryRun: true },
    });
    expect(parseArgs(['portfolio-snapshot', '--days', '3']).ok).toBe(false);
  });
});
