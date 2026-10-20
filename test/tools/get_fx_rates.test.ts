import { clearTools, runTool } from '../../src/agent/tools/registry';
import { registerReadTools } from '../../src/agent/tools/registerReadTools';
import { getFxRatesTool } from '../../src/agent/tools/get_fx_rates';
import { fxRateSql } from '../../src/agent/tools/shared/fx';
import {
  closeToolsDb,
  ctxFor,
  expectAsOf,
  expectInvalidInput,
  expectRowCap,
  FX_GAP_GT_5_DATE,
  FX_GAP_LE_5_DATE,
  getToolsClient,
  seedToolsDb,
  shouldRunToolsDb,
  TOOLS_AS_OF,
} from './harness';

if (process.env.CI === 'true' && !shouldRunToolsDb) {
  throw new Error('get_fx_rates.test: CI=true but shouldRunToolsDb is false');
}

(shouldRunToolsDb ? describe : describe.skip)('get_fx_rates', () => {
  beforeAll(async () => {
    await seedToolsDb();
    clearTools();
    registerReadTools();
  });

  afterAll(async () => {
    await closeToolsDb();
    clearTools();
  });

  it('returns fixture rates with asOf and truncated row cap [test]', async () => {
    const result = (await runTool(
      'get_fx_rates',
      { base: 'USD', quote: 'CAD' },
      ctxFor('A'),
    )) as {
      rows: Array<{ base: string; quote: string; date: string; rate: number }>;
      asOf: string;
      truncated?: boolean;
    };

    expectAsOf(result);
    expectRowCap(result);
    expect(result.truncated).toBe(true);
    expect(result.rows).toHaveLength(50);
    expect(result.rows.every((r) => r.base === 'USD' && r.quote === 'CAD')).toBe(
      true,
    );
    const onAsOf = result.rows.find((r) => r.date === TOOLS_AS_OF);
    expect(onAsOf?.rate).toBeCloseTo(1.36, 8);
  });

  it('FX helper matches ≤5d lookback and null >5d [test]', async () => {
    const client = getToolsClient();
    const le5 = await client.query(
      `SELECT ${fxRateSql('$1::text', '$2::text', '$3::date')} AS rate`,
      ['USD', 'CAD', FX_GAP_LE_5_DATE],
    );
    expect(Number((le5.rows[0] as { rate: string }).rate)).toBeCloseTo(1.35, 8);

    const gt5 = await client.query(
      `SELECT ${fxRateSql('$1::text', '$2::text', '$3::date')} AS rate`,
      ['USD', 'CAD', FX_GAP_GT_5_DATE],
    );
    expect((gt5.rows[0] as { rate: string | null }).rate).toBeNull();
  });

  it('rejects invalid base [test]', async () => {
    await expectInvalidInput(getFxRatesTool, { base: 'EUR' });
  });

  it('filters by range', async () => {
    const result = (await runTool(
      'get_fx_rates',
      { base: 'USD', quote: 'CAD', range: '1W' },
      ctxFor('A'),
    )) as { rows: Array<{ date: string }> };
    expect(result.rows.length).toBeGreaterThan(0);
    for (const row of result.rows) {
      expect(row.date <= TOOLS_AS_OF).toBe(true);
    }
  });

  it('asOf is newest returned row when filtered, not global max [B8/N2]', async () => {
    const client = getToolsClient();
    try {
      // Newer unrelated pair — old code (global MAX) would report 2026-10-16.
      await client.query(
        `INSERT INTO fx_rates (base, quote, rate_date, rate, source)
         VALUES ('USD', 'CAD', '2026-10-16', 1.37000000, 'tools_seed')`,
      );
      const globalMax = await client.query<{ d: string }>(
        `SELECT MAX(rate_date)::text AS d FROM fx_rates`,
      );
      expect(globalMax.rows[0]!.d).toBe('2026-10-16');

      const result = (await runTool(
        'get_fx_rates',
        { base: 'CAD', quote: 'INR' },
        ctxFor('A'),
      )) as { rows: Array<{ date: string }>; asOf: string };
      expect(result.rows.length).toBeGreaterThan(0);
      expect(result.asOf).toBe('2026-10-15');
      expect(result.asOf).toBe(TOOLS_AS_OF);
      expect(result.asOf).not.toBe('2026-10-16');
    } finally {
      await client.query(
        `DELETE FROM fx_rates
          WHERE source = 'tools_seed'
            AND base = 'USD' AND quote = 'CAD' AND rate_date = '2026-10-16'`,
      );
    }
  });
});
