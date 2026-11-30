/**
 * Plaid holding money fields: average from cost_basis, never from current price.
 */
const { plaidHoldingMoney } = require('./cost-basis');

test('derives per-share average from total cost_basis', () => {
    const m = plaidHoldingMoney({ quantity: 4, institution_price: 150, cost_basis: 480 });

    expect(m.averagePrice).toBe(120);
    expect(m.totalInvested).toBe(480);
    expect(m.currentValue).toBe(600);
    expect(m.pnl).toBe(120);
    expect(m.costKnown).toBe(true);
});

test('null cost_basis leaves cost and P&L unknown instead of 0', () => {
    const m = plaidHoldingMoney({ quantity: 4, institution_price: 150, cost_basis: null });

    expect(m.averagePrice).toBe(0); // NOT NULL column placeholder; agent reads 0 as "cost unavailable"
    expect(m.totalInvested).toBeNull();
    expect(m.pnl).toBeNull();
    expect(m.currentValue).toBe(600);
    expect(m.costKnown).toBe(false);
});

test('zero quantity does not divide by zero', () => {
    const m = plaidHoldingMoney({ quantity: 0, institution_price: 10, cost_basis: 50 });

    expect(m.costKnown).toBe(false);
    expect(m.totalInvested).toBeNull();
});

test('a real zero cost_basis is kept (e.g. gifted shares)', () => {
    const m = plaidHoldingMoney({ quantity: 10, institution_price: 5, cost_basis: 0 });

    expect(m.averagePrice).toBe(0);
    expect(m.totalInvested).toBe(0);
    expect(m.pnl).toBe(50);
});
