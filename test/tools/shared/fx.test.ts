/**
 * FX SQL helper against the seeded harness rates.
 */
import { convertAmountSql, fxRateSql } from '../../../src/agent/tools/shared/fx';
import {
  closeToolsDb,
  FX_GAP_GT_5_DATE,
  FX_GAP_LE_5_DATE,
  getToolsClient,
  seedToolsDb,
  shouldRunToolsDb,
  TOOLS_AS_OF,
} from '../harness';

if (process.env.CI === 'true' && !shouldRunToolsDb) {
  throw new Error('fx.test: CI=true but shouldRunToolsDb is false');
}

(shouldRunToolsDb ? describe : describe.skip)('fxRateSql / convertAmountSql', () => {
  beforeAll(async () => {
    await seedToolsDb();
  });

  afterAll(async () => {
    await closeToolsDb();
  });

  async function rate(
    from: string,
    to: string,
    onDate: string,
  ): Promise<number | null> {
    const client = getToolsClient();
    // Cast params: Postgres cannot infer types inside the CASE/subquery tree.
    const sql = `SELECT ${fxRateSql('$1::text', '$2::text', '$3::date')} AS rate`;
    const result = await client.query(sql, [from, to, onDate]);
    const value = (result.rows[0] as { rate: string | null }).rate;
    return value == null ? null : Number(value);
  }

  it('same-currency conversion returns 1 without needing a fx_rates row [test]', async () => {
    expect(await rate('CAD', 'CAD', TOOLS_AS_OF)).toBe(1);
    expect(await rate('USD', 'USD', '1999-01-01')).toBe(1);
  });

  it('converts using fixture rates on as-of (direct pair) [test]', async () => {
    // Seed: USD→CAD = 1.36 on 2026-10-15
    expect(await rate('USD', 'CAD', TOOLS_AS_OF)).toBeCloseTo(1.36, 8);
    // Seed: CAD→USD direct = 0.73529412
    expect(await rate('CAD', 'USD', TOOLS_AS_OF)).toBeCloseTo(0.73529412, 8);
  });

  it('uses USD cross when neither direct nor inverse pair exists', async () => {
    // No CAD→INR / INR→CAD on 2026-10-14 → cross via USD.
    const client = getToolsClient();
    const direct = await client.query(
      `SELECT 1 FROM fx_rates
        WHERE rate_date = '2026-10-14'
          AND ((base = 'CAD' AND quote = 'INR') OR (base = 'INR' AND quote = 'CAD'))`,
    );
    expect(direct.rows).toHaveLength(0);

    const cross = 83.4 / 1.358;
    expect(await rate('CAD', 'INR', '2026-10-14')).toBeCloseTo(cross, 6);
  });

  it('uses inverse (1/rate) when only the reverse pair exists [test]', async () => {
    const client = getToolsClient();
    const date = '2026-06-15';
    // N12: always clean up so a failed assert cannot skew later suites.
    try {
      await client.query(
        `DELETE FROM fx_rates
          WHERE source = 'tools_seed'
            AND rate_date BETWEEN DATE '2026-06-10' AND DATE '2026-06-15'
            AND (
              (base = 'USD' AND quote = 'CAD')
              OR (base = 'CAD' AND quote = 'USD')
            )`,
      );
      await client.query(
        `INSERT INTO fx_rates (base, quote, rate_date, rate, source)
         VALUES ('CAD', 'USD', $1::date, 0.80, 'tools_seed')`,
        [date],
      );

      expect(await rate('USD', 'CAD', date)).toBeCloseTo(1 / 0.8, 8);
    } finally {
      await client.query(
        `DELETE FROM fx_rates
          WHERE source = 'tools_seed'
            AND rate_date BETWEEN DATE '2026-06-10' AND DATE '2026-06-15'
            AND (
              (base = 'USD' AND quote = 'CAD')
              OR (base = 'CAD' AND quote = 'USD')
            )`,
      );
    }
  });

  it('looks back ≤5 days when the on-date rate is missing [test]', async () => {
    // Nearest USD→CAD before 2026-10-12 is 2026-10-10 at 1.35 (age 2)
    expect(await rate('USD', 'CAD', FX_GAP_LE_5_DATE)).toBeCloseTo(1.35, 8);
  });

  it('returns NULL when the gap is >5 days [test]', async () => {
    // Nearest USD→CAD before 2026-09-28 is 2026-09-20 (age 8)
    expect(await rate('USD', 'CAD', FX_GAP_GT_5_DATE)).toBeNull();
  });

  it('convertAmountSql multiplies amount by the rate', async () => {
    const client = getToolsClient();
    const sql = `SELECT ${convertAmountSql(
      '$1::numeric',
      '$2::text',
      '$3::text',
      '$4::date',
    )} AS v`;
    const result = await client.query(sql, [100, 'USD', 'CAD', TOOLS_AS_OF]);
    expect(Number((result.rows[0] as { v: string }).v)).toBeCloseTo(136, 8);
  });
});
