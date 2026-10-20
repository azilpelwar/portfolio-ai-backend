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

  it('asOf is newest returned row when filtered [N2]', async () => {
    const result = (await runTool(
      'get_fx_rates',
      { base: 'CAD', quote: 'INR' },
      ctxFor('A'),
    )) as { rows: Array<{ date: string }>; asOf: string };
    // Only 2026-10-15 is seeded for CAD→INR; asOf must not be a global fx max
    // from unrelated pairs when the filter returns a subset.
    expect(result.rows.length).toBeGreaterThan(0);
    const newest = result.rows.reduce(
      (max, row) => (row.date > max ? row.date : max),
      result.rows[0]!.date,
    );
    expect(result.asOf).toBe(newest);
    expect(result.asOf).toBe(TOOLS_AS_OF);
  });
});
