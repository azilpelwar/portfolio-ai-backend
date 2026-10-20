/**
 * Self-test: prove tools_seed.sql contains every case listed in #32.
 */
import { z } from 'zod';
import { clearTools, registerTool, runTool } from '../../src/agent/tools/registry';
import { toolResult } from '../../src/agent/tools/result';
import {
  closeToolsDb,
  ctxFor,
  expectAsOf,
  expectInvalidInput,
  expectNoOtherUser,
  expectRowCap,
  FX_GAP_GT_5_DATE,
  FX_GAP_LE_5_DATE,
  getToolsClient,
  makeDummyTool,
  seedToolsDb,
  shouldRunToolsDb,
  TOOLS_AS_OF,
  TOOLS_USER,
} from './harness';

// In CI the disposable Postgres must be available — never silently skip there.
if (process.env.CI === 'true' && !shouldRunToolsDb) {
  throw new Error(
    'tools harness self-test: CI=true but shouldRunToolsDb is false',
  );
}

(shouldRunToolsDb ? describe : describe.skip)(
  'tools harness seed self-test',
  () => {
    beforeAll(async () => {
      await seedToolsDb();
    });

    afterAll(async () => {
      await closeToolsDb();
    });

    it('has users A and B', async () => {
      const client = getToolsClient();
      const result = await client.query(
        `SELECT user_id FROM users
          WHERE user_id IN ($1, $2)
          ORDER BY user_id`,
        [TOOLS_USER.A, TOOLS_USER.B],
      );
      expect(result.rows.map((r) => r.user_id)).toEqual([
        TOOLS_USER.A,
        TOOLS_USER.B,
      ]);
    });

    it('has holdings in USD, CAD, and INR for user A', async () => {
      const client = getToolsClient();
      const result = await client.query(
        `SELECT DISTINCT currency FROM holdings WHERE user_id = $1 ORDER BY 1`,
        [TOOLS_USER.A],
      );
      expect(result.rows.map((r) => r.currency)).toEqual(['CAD', 'INR', 'USD']);
    });

    it('has fx_rates for every USD/CAD/INR pair on as-of', async () => {
      const client = getToolsClient();
      const result = await client.query(
        `SELECT base, quote FROM fx_rates
          WHERE source = 'tools_seed' AND rate_date = $1
          ORDER BY base, quote`,
        [TOOLS_AS_OF],
      );
      const pairs = result.rows.map((r) => `${r.base}->${r.quote}`);
      expect(pairs).toEqual(
        expect.arrayContaining([
          'USD->CAD',
          'USD->INR',
          'CAD->USD',
          'INR->USD',
          'CAD->INR',
          'INR->CAD',
        ]),
      );
      expect(pairs).toHaveLength(6);
    });

    it('has a ≤5-day FX gap and a >5-day FX gap for USD→CAD', async () => {
      const client = getToolsClient();

      const onGapLe5 = await client.query(
        `SELECT 1 FROM fx_rates
          WHERE base = 'USD' AND quote = 'CAD' AND rate_date = $1`,
        [FX_GAP_LE_5_DATE],
      );
      expect(onGapLe5.rows).toHaveLength(0);

      const lookbackLe5 = await client.query(
        `SELECT rate_date::text AS d, ($1::date - rate_date) AS age
           FROM fx_rates
          WHERE base = 'USD' AND quote = 'CAD' AND rate_date < $1::date
          ORDER BY rate_date DESC
          LIMIT 1`,
        [FX_GAP_LE_5_DATE],
      );
      expect(Number(lookbackLe5.rows[0].age)).toBeLessThanOrEqual(5);
      expect(Number(lookbackLe5.rows[0].age)).toBeGreaterThan(0);

      const onGapGt5 = await client.query(
        `SELECT 1 FROM fx_rates
          WHERE base = 'USD' AND quote = 'CAD' AND rate_date = $1`,
        [FX_GAP_GT_5_DATE],
      );
      expect(onGapGt5.rows).toHaveLength(0);

      const lookbackGt5 = await client.query(
        `SELECT rate_date::text AS d, ($1::date - rate_date) AS age
           FROM fx_rates
          WHERE base = 'USD' AND quote = 'CAD' AND rate_date < $1::date
          ORDER BY rate_date DESC
          LIMIT 1`,
        [FX_GAP_GT_5_DATE],
      );
      expect(Number(lookbackGt5.rows[0].age)).toBeGreaterThan(5);
    });

    it('has holding edge cases: no price, null security_id, ETF, INE Unclassified, cost=price', async () => {
      const client = getToolsClient();

      const noPrice = await client.query(
        `SELECT symbol, current_price, security_id FROM holdings
          WHERE user_id = $1 AND symbol = 'NOPRICE'`,
        [TOOLS_USER.A],
      );
      expect(noPrice.rows).toHaveLength(1);
      expect(noPrice.rows[0].current_price).toBeNull();
      const nopricePrices = await client.query(
        `SELECT 1 FROM security_prices sp
          JOIN holdings h ON h.security_id = sp.security_id
         WHERE h.user_id = $1 AND h.symbol = 'NOPRICE'`,
        [TOOLS_USER.A],
      );
      expect(nopricePrices.rows).toHaveLength(0);

      const orphan = await client.query(
        `SELECT symbol, security_id FROM holdings
          WHERE user_id = $1 AND symbol = 'ORPHAN'`,
        [TOOLS_USER.A],
      );
      expect(orphan.rows).toHaveLength(1);
      expect(orphan.rows[0].security_id).toBeNull();

      const etf = await client.query(
        `SELECT s.symbol, s.asset_type FROM holdings h
          JOIN securities s ON s.id = h.security_id
         WHERE h.user_id = $1 AND s.asset_type = 'ETF'`,
        [TOOLS_USER.A],
      );
      expect(etf.rows.length).toBeGreaterThanOrEqual(1);
      expect(etf.rows[0].symbol).toBe('VTI');

      const ine = await client.query(
        `SELECT s.symbol, s.market, s.sector FROM holdings h
          JOIN securities s ON s.id = h.security_id
         WHERE h.user_id = $1 AND s.market = 'IN' AND s.sector = 'Unclassified'`,
        [TOOLS_USER.A],
      );
      expect(ine.rows).toHaveLength(1);
      expect(ine.rows[0].symbol).toBe('INEUNC');
      expect(ine.rows[0].sector).toBe('Unclassified');

      const flat = await client.query(
        `SELECT symbol, average_price, current_price FROM holdings
          WHERE user_id = $1 AND symbol = 'FLAT'`,
        [TOOLS_USER.A],
      );
      expect(flat.rows).toHaveLength(1);
      expect(Number(flat.rows[0].average_price)).toBe(
        Number(flat.rows[0].current_price),
      );
    });

    it('has one symbol listed on two exchanges', async () => {
      const client = getToolsClient();
      const result = await client.query(
        `SELECT market, exchange FROM securities
          WHERE symbol = 'SHOP'
          ORDER BY market`,
      );
      expect(result.rows).toEqual([
        { market: 'CA', exchange: 'TSX' },
        { market: 'US', exchange: 'NYSE' },
      ]);
    });

    it('has about 20 bank transactions and watchlist rows', async () => {
      const client = getToolsClient();
      const tx = await client.query(
        `SELECT COUNT(*)::int AS n FROM bank_transactions WHERE user_id = $1`,
        [TOOLS_USER.A],
      );
      expect(tx.rows[0].n).toBe(20);

      const wl = await client.query(
        `SELECT COUNT(*)::int AS n FROM watchlist WHERE user_id = $1`,
        [TOOLS_USER.A],
      );
      expect(wl.rows[0].n).toBeGreaterThanOrEqual(2);

      const wlB = await client.query(
        `SELECT COUNT(*)::int AS n FROM watchlist WHERE user_id = $1`,
        [TOOLS_USER.B],
      );
      expect(wlB.rows[0].n).toBeGreaterThanOrEqual(1);
    });

    it('exports helpers: ctxFor, expectNoOtherUser, expectAsOf, expectRowCap, expectInvalidInput', async () => {
      clearTools();
      const tool = makeDummyTool({
        name: '__harness_helper_tool',
        handler: async (_input, ctx) => {
          const rows = Array.from({ length: 60 }, (_, i) => ({
            i,
            owner: ctx.userId,
          }));
          return toolResult(rows, { asOf: TOOLS_AS_OF, currency: 'CAD' });
        },
      });
      registerTool(tool);

      const ctx = ctxFor('A');
      expect(ctx.userId).toBe(TOOLS_USER.A);
      expect(ctx.displayCurrency).toBe('CAD');

      const result = await runTool('__harness_helper_tool', {}, ctx);
      expectNoOtherUser(result, 'B');
      expectAsOf(result);
      expectRowCap(result);
      expect((result as { rows: unknown[] }).rows).toHaveLength(50);
      expect((result as { truncated?: boolean }).truncated).toBe(true);

      await expectInvalidInput(
        makeDummyTool({
          name: '__harness_bad_input',
          input: z.object({ must: z.string() }).strict(),
        }),
        {},
      );

      clearTools();
    });
  },
);
