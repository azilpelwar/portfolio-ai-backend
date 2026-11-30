/**
 * analytics model: summary totals are FX-converted, never summed across currencies.
 */
jest.mock('../connection', () => ({
    queryOne: jest.fn(),
    queryRows: jest.fn()
}));

const db = require('../connection');
const analytics = require('./analytics');

describe('summary queries convert every amount with fx_rates', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        db.queryOne.mockResolvedValue({ holdings_count: '0' });
    });

    test.each([
        ['getOverallSummary', ['current_value', 'total_invested', 'pnl', 'day_change']],
        ['getPerformanceSummary', ['current_value', 'total_invested', 'pnl', 'day_change']]
    ])('%s multiplies each money column by the row FX rate', async (fn, columns) => {
        await analytics[fn]('user_1', 'INR', '2026-11-27');

        const [sql, params] = db.queryOne.mock.calls[0];
        expect(params).toEqual(['user_1', 'INR', '2026-11-27']);
        expect(sql).toContain('FROM fx_rates r');
        expect(sql).toContain('missing_fx_count');
        columns.forEach((column) => {
            expect(sql).toContain(`SUM(${column} * fx)`);
            // no raw cross-currency sum left behind
            expect(sql).not.toContain(`SUM(${column})`);
        });
    });

    test('defaults to CAD and a YYYY-MM-DD Toronto date', async () => {
        await analytics.getOverallSummary('user_1');

        const params = db.queryOne.mock.calls[0][1];
        expect(params[1]).toBe('CAD');
        expect(params[2]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
});
