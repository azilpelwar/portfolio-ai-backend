/**
 * fx-sql: JS port of the agent's fx_rates SQL helper.
 */
const { fxRateSql, parseDisplayCurrency, FX_LOOKBACK_DAYS } = require('./fx-sql');

describe('parseDisplayCurrency', () => {
    test('defaults to CAD like the agent', () => {
        expect(parseDisplayCurrency(undefined)).toBe('CAD');
        expect(parseDisplayCurrency('')).toBe('CAD');
    });

    test('accepts USD, CAD, INR case-insensitively', () => {
        expect(parseDisplayCurrency('usd')).toBe('USD');
        expect(parseDisplayCurrency(' inr ')).toBe('INR');
    });

    test('rejects anything else', () => {
        expect(parseDisplayCurrency('EUR')).toBeNull();
        expect(parseDisplayCurrency('JPY')).toBeNull();
    });
});

describe('fxRateSql', () => {
    const sql = fxRateSql('h.currency', '$2::text', '$3::date');

    test('short-circuits same currency to 1', () => {
        expect(sql).toMatch(/WHEN \(h\.currency\) = \(\$2::text\) THEN 1::numeric/);
    });

    test('reads fx_rates with the 5-day lookback, direct then inverse then USD cross', () => {
        expect(FX_LOOKBACK_DAYS).toBe(5);
        expect(sql).toContain('FROM fx_rates r');
        expect(sql).toMatch(/<= 5/);
        expect(sql).toContain("r.base = 'USD'");
        expect(sql).toMatch(/COALESCE\(/);
        expect(sql).toContain('(1::numeric / r.rate)');
    });
});
