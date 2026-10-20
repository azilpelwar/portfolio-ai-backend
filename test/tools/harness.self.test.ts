/**
 * Self-test: prove tools_seed.sql / cleanup / expectNoOtherUser markers.
 */
import { z } from 'zod';
import { clearTools, registerTool, runTool } from '../../src/agent/tools/registry';
import { toolResult } from '../../src/agent/tools/result';
import {
  cleanupToolsDb,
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
  TOOLS_HARNESS_SYMBOLS,
  TOOLS_USER,
  TOOLS_USER_A_MARKERS,
  TOOLS_USER_B_MARKERS,
} from './harness';

describe('expectNoOtherUser markers (unit)', () => {
  it('throws when a B-only symbol leaks into an A result', () => {
    expect(() =>
      expectNoOtherUser({ rows: [{ symbol: 'BONLY' }] }, 'B'),
    ).toThrow();
  });

  it('throws when a B transaction description leaks into an A result', () => {
    expect(() =>
      expectNoOtherUser(
        { rows: [{ description: 'Harness txn B #1' }] },
        'B',
      ),
    ).toThrow();
  });

  it('throws when an A-only symbol leaks into a B result', () => {
    expect(() =>
      expectNoOtherUser({ rows: [{ symbol: 'TAAPL' }] }, 'A'),
    ).toThrow();
  });

  it('throws when an A transaction description leaks into a B result', () => {
    expect(() =>
      expectNoOtherUser(
        { rows: [{ description: 'Harness txn A #3' }] },
        'A',
      ),
    ).toThrow();
  });

  it('passes when the other user markers are absent', () => {
    expect(() =>
      expectNoOtherUser({ rows: [{ symbol: 'TAAPL' }], asOf: TOOLS_AS_OF }, 'B'),
    ).not.toThrow();
    expect(() =>
      expectNoOtherUser({ rows: [{ symbol: 'BONLY' }], asOf: TOOLS_AS_OF }, 'A'),
    ).not.toThrow();
  });
});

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
          WHERE user_id = $1 AND symbol = 'TNOPRICE'`,
        [TOOLS_USER.A],
      );
      expect(noPrice.rows).toHaveLength(1);
      expect(noPrice.rows[0].current_price).toBeNull();
      const nopricePrices = await client.query(
        `SELECT 1 FROM security_prices sp
          JOIN holdings h ON h.security_id = sp.security_id
         WHERE h.user_id = $1 AND h.symbol = 'TNOPRICE'`,
        [TOOLS_USER.A],
      );
      expect(nopricePrices.rows).toHaveLength(0);

      const orphan = await client.query(
        `SELECT symbol, security_id FROM holdings
          WHERE user_id = $1 AND symbol = 'TORPHAN'`,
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
      expect(etf.rows[0].symbol).toBe('TVTI');

      const ine = await client.query(
        `SELECT s.symbol, s.market, s.sector, s.isin FROM holdings h
          JOIN securities s ON s.id = h.security_id
         WHERE h.user_id = $1 AND s.market = 'IN' AND s.sector = 'Unclassified'`,
        [TOOLS_USER.A],
      );
      expect(ine.rows).toHaveLength(1);
      expect(ine.rows[0].symbol).toBe('TINEUNC');
      expect(ine.rows[0].sector).toBe('Unclassified');
      expect(ine.rows[0].isin).toBe('INETOOLS0001');

      const flat = await client.query(
        `SELECT symbol, average_price, current_price FROM holdings
          WHERE user_id = $1 AND symbol = 'TFLAT'`,
        [TOOLS_USER.A],
      );
      expect(flat.rows).toHaveLength(1);
      expect(Number(flat.rows[0].average_price)).toBe(
        Number(flat.rows[0].current_price),
      );
    });

    it('has one symbol listed on two exchanges (TSHOP)', async () => {
      const client = getToolsClient();
      const result = await client.query(
        `SELECT market, exchange FROM securities
          WHERE symbol = 'TSHOP'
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

    it('exported A/B markers all exist in the seeded DB', async () => {
      const client = getToolsClient();

      const blobFor = async (userId: string): Promise<string> => {
        const [holdings, txns, accounts, portfolios, watch, users] =
          await Promise.all([
            client.query(
              `SELECT symbol, company_name FROM holdings WHERE user_id = $1`,
              [userId],
            ),
            client.query(
              `SELECT id, description FROM bank_transactions WHERE user_id = $1`,
              [userId],
            ),
            client.query(
              `SELECT id, bank_name FROM bank_accounts WHERE user_id = $1`,
              [userId],
            ),
            client.query(
              `SELECT name FROM portfolios WHERE user_id = $1`,
              [userId],
            ),
            client.query(
              `SELECT note FROM watchlist WHERE user_id = $1`,
              [userId],
            ),
            client.query(`SELECT user_id FROM users WHERE user_id = $1`, [
              userId,
            ]),
          ]);
        return JSON.stringify({
          users: users.rows,
          holdings: holdings.rows,
          txns: txns.rows,
          accounts: accounts.rows,
          portfolios: portfolios.rows,
          watch: watch.rows,
        });
      };

      const aBlob = await blobFor(TOOLS_USER.A);
      for (const marker of TOOLS_USER_A_MARKERS) {
        expect(aBlob).toContain(marker);
      }

      const bBlob = await blobFor(TOOLS_USER.B);
      for (const marker of TOOLS_USER_B_MARKERS) {
        expect(bBlob).toContain(marker);
      }

      const secs = await client.query(
        `SELECT DISTINCT symbol FROM securities WHERE symbol = ANY($1::text[])`,
        [TOOLS_HARNESS_SYMBOLS],
      );
      expect(secs.rows.map((r) => r.symbol).sort()).toEqual(
        [...TOOLS_HARNESS_SYMBOLS].sort(),
      );
      // TSHOP exists on two exchanges (ambiguous-symbol fixture).
      const tshop = await client.query(
        `SELECT COUNT(*)::int AS n FROM securities WHERE symbol = 'TSHOP'`,
      );
      expect(tshop.rows[0].n).toBe(2);
    });

    it('exports helpers: ctxFor, expectNoOtherUser, expectAsOf, expectRowCap, expectInvalidInput', async () => {
      clearTools();
      const tool = makeDummyTool({
        name: '__harness_helper_tool',
        handler: async (_input, ctx) => {
          const rows = Array.from({ length: 60 }, (_, i) => ({
            i,
            // Intentionally omit user_id-shaped fields other than scoped owner
            // that is the caller — must not include B markers.
            owner: ctx.userId === TOOLS_USER.A ? 'self' : 'self',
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

    it('cleanupToolsDb removes all harness-owned rows', async () => {
      const client = getToolsClient();
      await cleanupToolsDb();

      const users = await client.query(
        `SELECT COUNT(*)::int AS n FROM users
          WHERE user_id IN ($1, $2)`,
        [TOOLS_USER.A, TOOLS_USER.B],
      );
      expect(users.rows[0].n).toBe(0);

      const holdings = await client.query(
        `SELECT COUNT(*)::int AS n FROM holdings
          WHERE user_id IN ($1, $2)`,
        [TOOLS_USER.A, TOOLS_USER.B],
      );
      expect(holdings.rows[0].n).toBe(0);

      const accounts = await client.query(
        `SELECT COUNT(*)::int AS n FROM bank_accounts
          WHERE id IN ('ba_tools_a', 'ba_tools_b')`,
      );
      expect(accounts.rows[0].n).toBe(0);

      const txns = await client.query(
        `SELECT COUNT(*)::int AS n FROM bank_transactions
          WHERE id LIKE 'bt_tools_a_%' OR id LIKE 'bt_tools_b_%'`,
      );
      expect(txns.rows[0].n).toBe(0);

      const watch = await client.query(
        `SELECT COUNT(*)::int AS n FROM watchlist
          WHERE user_id IN ($1, $2)`,
        [TOOLS_USER.A, TOOLS_USER.B],
      );
      expect(watch.rows[0].n).toBe(0);

      const pending = await client.query(
        `SELECT COUNT(*)::int AS n FROM pending_actions
          WHERE user_id IN ($1, $2)`,
        [TOOLS_USER.A, TOOLS_USER.B],
      );
      expect(pending.rows[0].n).toBe(0);

      const secs = await client.query(
        `SELECT COUNT(*)::int AS n FROM securities
          WHERE symbol = ANY($1::text[])`,
        [TOOLS_HARNESS_SYMBOLS],
      );
      expect(secs.rows[0].n).toBe(0);

      const fx = await client.query(
        `SELECT COUNT(*)::int AS n FROM fx_rates WHERE source = 'tools_seed'`,
      );
      expect(fx.rows[0].n).toBe(0);
    });
  },
);
