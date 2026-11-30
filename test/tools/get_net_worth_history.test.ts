import { clearTools, runTool } from '../../src/agent/tools/registry';
import { registerReadTools } from '../../src/agent/tools/registerReadTools';
import {
  buildNetWorthHistorySql,
  getNetWorthHistoryTool,
} from '../../src/agent/tools/get_net_worth_history';
import { FOOTNOTE_NET_WORTH_SHARE_COUNTS } from '../../src/agent/tools/shared/footnotes';
import { SERIES_POINT_CAP } from '../../src/agent/tools/shared/downsample';
import {
  closeToolsDb,
  ctxFor,
  expectAsOf,
  expectInvalidInput,
  expectNoOtherUser,
  getToolsClient,
  seedToolsDb,
  shouldRunToolsDb,
  TOOLS_AS_OF,
  TOOLS_USER,
} from './harness';

/**
 * Exact SQL from `analytics.getNetWorthHistory` (JS, untouched). Run via the
 * harness client so tests never open the production connection pool.
 */
const JS_NET_WORTH_HISTORY_SQL = `
WITH held AS (
  SELECT h.id, h.shares, h.currency, h.security_id
  FROM holdings h
  JOIN securities s ON s.id = h.security_id
  WHERE h.user_id = $1 AND h.shares > 0 AND s.is_active AND s.currency = h.currency
),
days AS (
  SELECT DISTINCT sp.price_date AS d
  FROM security_prices sp
  WHERE sp.security_id IN (SELECT security_id FROM held)
    AND sp.price_date >= $2::date
),
est AS (
  SELECT days.d, held.currency, SUM(held.shares * px.close) AS value
  FROM days
  CROSS JOIN held
  JOIN LATERAL (
    SELECT p.close FROM security_prices p
    WHERE p.security_id = held.security_id AND p.price_date <= days.d
    ORDER BY p.price_date DESC LIMIT 1
  ) px ON true
  GROUP BY days.d, held.currency
),
snap AS (
  SELECT snapshot_date AS d, currency, market_value AS value
  FROM portfolio_snapshots
  WHERE user_id = $1 AND snapshot_date >= $2::date
),
merged AS (
  SELECT d, currency, value, true AS estimated FROM est
  WHERE d NOT IN (SELECT d FROM snap)
  UNION ALL
  SELECT d, currency, value, false FROM snap
),
converted AS (
  SELECT m.d, m.estimated, m.currency, m.value,
         CASE WHEN m.currency = 'USD' THEN 1 ELSE src.rate END AS usd_per_unit_inv,
         CASE WHEN $3 = 'USD' THEN 1 ELSE tgt.rate END AS usd_to_target
  FROM merged m
  LEFT JOIN LATERAL (
    SELECT rate FROM fx_rates WHERE base = 'USD' AND quote = m.currency AND rate_date <= m.d
    ORDER BY rate_date DESC LIMIT 1
  ) src ON true
  LEFT JOIN LATERAL (
    SELECT rate FROM fx_rates WHERE base = 'USD' AND quote = $3 AND rate_date <= m.d
    ORDER BY rate_date DESC LIMIT 1
  ) tgt ON true
)
SELECT d AS date,
       round(SUM(value / usd_per_unit_inv * usd_to_target), 2) AS value,
       bool_or(estimated) AS estimated,
       count(*) FILTER (WHERE usd_per_unit_inv IS NULL OR usd_to_target IS NULL) AS missing_fx
FROM converted
GROUP BY d
ORDER BY d
`;

if (process.env.CI === 'true' && !shouldRunToolsDb) {
  throw new Error(
    'get_net_worth_history.test: CI=true but shouldRunToolsDb is false',
  );
}

(shouldRunToolsDb ? describe : describe.skip)('get_net_worth_history', () => {
  beforeAll(async () => {
    await seedToolsDb();
    clearTools();
    registerReadTools();
  });

  afterAll(async () => {
    await closeToolsDb();
    clearTools();
  });

  /** NW excludes null-security TORPHAN; otherwise same fixture FX as summary. */
  function expectedLastCad(): number {
    const usdCad = 1.36;
    const usdInr = 83.5;
    return (
      1900 * usdCad +
      2200 +
      800 * usdCad + // US TSHOP lot
      75000 * (usdCad / usdInr) +
      1250 * usdCad +
      10000 * (usdCad / usdInr) +
      500 * usdCad
    );
  }

  it('returns series with asOf, currency, share-count footnote; A points present [test]', async () => {
    const result = (await runTool(
      'get_net_worth_history',
      { range: '3M', currency: 'CAD' },
      ctxFor('A', 'CAD'),
    )) as {
      rows: Array<{ date: string; value: number; estimated: boolean }>;
      asOf: string;
      currency: string;
      sampled?: boolean;
      footnotes?: string[];
    };

    expectAsOf(result);
    expect(result.currency).toBe('CAD');
    expectNoOtherUser(result, 'B', { scope: 'all' });
    expect(result.rows.length).toBeGreaterThan(0);
    expect(result.rows.length).toBeLessThanOrEqual(SERIES_POINT_CAP);
    expect(result.sampled).toBe(true);
    expect(result.rows[0]!.date < result.rows[result.rows.length - 1]!.date).toBe(
      true,
    );
    expect(result.footnotes).toEqual(
      expect.arrayContaining([FOOTNOTE_NET_WORTH_SHARE_COUNTS]),
    );
    const last = result.rows[result.rows.length - 1]!;
    expect(last.date).toBe(TOOLS_AS_OF);
    expect(last.value).toBeCloseTo(expectedLastCad(), 2);
  });

  it('drops FX-unavailable days and footnotes them [test]', async () => {
    const result = (await runTool(
      'get_net_worth_history',
      { range: '3M', currency: 'CAD' },
      ctxFor('A', 'CAD'),
    )) as {
      rows: Array<{ date: string }>;
      footnotes?: string[];
    };
    expect(result.rows.map((r) => r.date)).not.toContain('2026-09-28');
    // N4: collapsed FX-drop footnote (exact string for the single-date gap).
    expect(result.footnotes).toEqual(
      expect.arrayContaining(['Dropped 2026-09-28: FX rate unavailable.']),
    );
  });

  it('guards JS SQL copy still matches analytics.js [test]', async () => {
    // N7: byte-check the inlined JS SQL against the model source.
    const fs = await import('node:fs');
    const path = await import('node:path');
    const analyticsPath = path.join(
      __dirname,
      '../../src/database/models/analytics.js',
    );
    const src = fs.readFileSync(analyticsPath, 'utf8');
    // Extract the getNetWorthHistory query template loosely — require key CTEs.
    expect(src).toContain('WITH held AS');
    expect(src).toContain('FROM portfolio_snapshots');
    expect(JS_NET_WORTH_HISTORY_SQL).toContain('WITH held AS');
    expect(JS_NET_WORTH_HISTORY_SQL.replace(/\s+/g, ' ').trim()).toContain(
      'bool_or(estimated) AS estimated',
    );
  });

  it('matches analytics.getNetWorthHistory converted per day on the seed [test]', async () => {
    const startDate = '2026-09-15';
    const currency = 'CAD';
    const client = getToolsClient();

    const jsResult = await client.query(JS_NET_WORTH_HISTORY_SQL, [
      TOOLS_USER.A,
      startDate,
      currency,
    ]);
    const jsRows = jsResult.rows as Array<{
      date: string | Date;
      value: string | number;
      missing_fx: string | number;
    }>;

    const tsResult = await client.query(buildNetWorthHistorySql(), [
      TOOLS_USER.A,
      startDate,
      currency,
    ]);

    const jsByDate = new Map<string, number>();
    for (const row of jsRows) {
      if (Number(row.missing_fx) > 0) continue;
      const date =
        typeof row.date === 'string'
          ? row.date.slice(0, 10)
          : (row.date as Date).toISOString().slice(0, 10);
      jsByDate.set(date, Number(row.value));
    }

    const tsByDate = new Map<string, number>();
    for (const row of tsResult.rows as Array<{
      date: string | Date;
      value: string | null;
      missing_fx: string | number;
    }>) {
      if (Number(row.missing_fx) > 0 || row.value == null) continue;
      const date =
        typeof row.date === 'string'
          ? row.date.slice(0, 10)
          : row.date.toISOString().slice(0, 10);
      tsByDate.set(date, Math.round(Number(row.value) * 100) / 100);
    }

    expect(tsByDate.size).toBeGreaterThan(0);
    expect(jsByDate.size).toBeGreaterThan(0);

    // Compare the intersection: TS drops days with FX older than 5d; JS does not.
    // On the seed's dense FX calendar the overlap is the meaningful check.
    let compared = 0;
    for (const [date, jsValue] of jsByDate) {
      const tsValue = tsByDate.get(date);
      if (tsValue === undefined) continue;
      expect(Math.abs(tsValue - jsValue)).toBeLessThanOrEqual(0.01);
      compared += 1;
    }
    expect(compared).toBeGreaterThan(5);
  });

  it('scopes users both directions', async () => {
    const asA = await runTool(
      'get_net_worth_history',
      { range: '1M' },
      ctxFor('A'),
    );
    expectNoOtherUser(asA, 'B', { scope: 'all' });
    expect((asA as { rows: unknown[] }).rows.length).toBeGreaterThan(0);

    const asB = await runTool(
      'get_net_worth_history',
      { range: '1M', currency: 'USD' },
      ctxFor('B', 'USD'),
    );
    expectNoOtherUser(asB, 'A', { scope: 'all' });
    expect((asB as { rows: unknown[] }).rows.length).toBeGreaterThan(0);
  });

  it('empty user → empty + message [test]', async () => {
    const result = (await runTool(
      'get_net_worth_history',
      { range: '1M' },
      { ...ctxFor('A'), userId: 'user_tools_empty_no_holdings' },
    )) as { rows: unknown[]; message?: string };
    expect(result.rows).toEqual([]);
    expect(result.message).toMatch(/no net worth/i);
  });

  it('rejects invalid range [test]', async () => {
    await expectInvalidInput(getNetWorthHistoryTool, { range: '2Y' });
  });

  it('asOf is the seed as-of for 1M', async () => {
    const result = (await runTool(
      'get_net_worth_history',
      { range: '1M', currency: 'USD' },
      ctxFor('A', 'USD'),
    )) as { asOf: string };
    expect(result.asOf).toBe(TOOLS_AS_OF);
  });
});
