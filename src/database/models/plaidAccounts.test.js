/**
 * plaidAccounts holdings totals read holdings.shares (there is no quantity column).
 */
const PlaidAccounts = require('./plaidAccounts');

test.each(['findWithHoldingsCount', 'findWithDetails'])('%s sums shares * current_price', async (fn) => {
    const client = { query: jest.fn().mockResolvedValue({ rows: [] }) };

    await PlaidAccounts[fn](client, 1);

    const sql = client.query.mock.calls[0][0];
    expect(sql).toContain('SUM(h.shares * h.current_price)');
    expect(sql).not.toContain('quantity');
});
