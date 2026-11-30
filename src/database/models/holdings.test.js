/**
 * holdings.createHolding upsert must name the partial unique index's predicate.
 */
jest.mock('../connection', () => ({
    queryOne: jest.fn(),
    queryRows: jest.fn()
}));

const db = require('../connection');
const holdings = require('./holdings');

test('createHolding ON CONFLICT matches idx_holdings_unique_manual (WHERE plaid_account_id IS NULL)', async () => {
    db.queryOne.mockResolvedValue({ id: 1 });

    await holdings.createHolding('user_1', {
        symbol: 'aapl',
        shares: 2,
        averagePrice: 100,
        currentPrice: 110,
        currency: 'usd'
    });

    const [sql, params] = db.queryOne.mock.calls[0];
    expect(sql.replace(/\s+/g, ' ')).toContain(
        'ON CONFLICT (user_id, symbol, broker_source) WHERE plaid_account_id IS NULL DO UPDATE SET'
    );
    expect(params[2]).toBe('AAPL');
    expect(params[7]).toBe('USD');
});
