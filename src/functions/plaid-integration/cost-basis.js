/**
 * Money fields for one Plaid investment holding.
 *
 * Plaid's `cost_basis` is the total original cost of the position (not per
 * share) and may be null when the institution does not report it.
 *
 * holdings.average_price is NOT NULL in the schema, so an unknown cost is
 * stored as average_price = 0 with total_invested and pnl NULL. The nightly
 * market-data job then keeps pnl NULL (shares * close - NULL), the analytics
 * SUMs skip the row for cost/P&L, and the agent's get_holdings already treats
 * average_price = 0 as "cost unavailable".
 */
function plaidHoldingMoney(holding) {
  const shares = parseFloat(holding.quantity) || 0;
  const currentPrice = parseFloat(holding.institution_price) || 0;
  const currentValue = shares * currentPrice;

  const costBasis = holding.cost_basis == null ? NaN : parseFloat(holding.cost_basis);
  const costKnown = Number.isFinite(costBasis) && shares > 0;

  if (!costKnown) {
    return {
      shares,
      currentPrice,
      currentValue,
      averagePrice: 0,
      totalInvested: null,
      pnl: null,
      costKnown: false
    };
  }

  return {
    shares,
    currentPrice,
    currentValue,
    averagePrice: costBasis / shares,
    totalInvested: costBasis,
    pnl: currentValue - costBasis,
    costKnown: true
  };
}

module.exports = { plaidHoldingMoney };
