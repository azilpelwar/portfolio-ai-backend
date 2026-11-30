/**
 * DB-backed checks for the money fixes: real SQL against the disposable CI
 * Postgres (schema.sql + migrations). Skipped outside CI unless RUN_DB_SMOKE=1.
 */
const shouldRun = process.env.CI === 'true' || process.env.RUN_DB_SMOKE === '1';

(shouldRun ? describe : describe.skip)('money fixes (Postgres)', () => {
    const db = require('../../src/database/connection');
    const holdings = require('../../src/database/models/holdings');
    const analytics = require('../../src/database/models/analytics');
    const userId = 'user_money_fixes_test';
    const fxDate = '2001-01-02';

    beforeAll(async () => {
        await db.query(`DELETE FROM users WHERE user_id = $1`, [userId]);
        await db.query(
            `INSERT INTO users (user_id, email, first_name, last_name)
             VALUES ($1, $2, 'Test', 'User')`,
            [userId, `${userId}@example.test`]
        );
        await db.query(
            `INSERT INTO fx_rates (base, quote, rate_date, rate, source) VALUES
               ('USD', 'CAD', $1, 1.4, 'test'),
               ('USD', 'INR', $1, 84, 'test')
             ON CONFLICT (base, quote, rate_date) DO NOTHING`,
            [fxDate]
        );
    });

    afterAll(async () => {
        await db.query(`DELETE FROM users WHERE user_id = $1`, [userId]);
        await db.query(`DELETE FROM fx_rates WHERE rate_date = $1 AND source = 'test'`, [fxDate]);
        await db.closePool();
    });

    test('createHolding upserts against the partial unique index', async () => {
        await holdings.createHolding(userId, {
            symbol: 'MSFT', shares: 1, averagePrice: 100, currentPrice: 100, currency: 'USD'
        });
        const merged = await holdings.createHolding(userId, {
            symbol: 'MSFT', shares: 1, averagePrice: 200, currentPrice: 100, currency: 'USD'
        });

        expect(parseFloat(merged.shares)).toBe(2);
        expect(parseFloat(merged.average_price)).toBe(150);
        await db.query(`DELETE FROM holdings WHERE user_id = $1`, [userId]);
    });

    test('overall summary converts USD + INR into CAD and counts missing FX', async () => {
        await db.query(
            `INSERT INTO holdings
               (user_id, symbol, shares, average_price, current_price, currency, broker_source,
                total_invested, current_value, pnl, day_change)
             VALUES
               ($1, 'AAA', 1, 80, 100, 'USD', 'manual', 80, 100, 20, 5),
               ($1, 'BBB', 1, 4200, 8400, 'INR', 'kite', 4200, 8400, 4200, 84),
               ($1, 'CCC', 1, 10, 10, 'GBP', 'manual', 10, 10, 0, 0)`,
            [userId]
        );

        const row = await analytics.getOverallSummary(userId, 'CAD', fxDate);

        expect(parseFloat(row.total_value)).toBeCloseTo(280, 6);
        expect(parseFloat(row.total_invested)).toBeCloseTo(182, 6);
        expect(parseFloat(row.total_pnl)).toBeCloseTo(98, 6);
        expect(parseFloat(row.day_change)).toBeCloseTo(8.4, 6);
        expect(parseInt(row.holdings_count, 10)).toBe(3);
        expect(parseInt(row.missing_fx_count, 10)).toBe(1);

        const perf = await analytics.getPerformanceSummary(userId, 'USD', fxDate);
        expect(parseFloat(perf.total_value)).toBeCloseTo(200, 6);
    });
});
