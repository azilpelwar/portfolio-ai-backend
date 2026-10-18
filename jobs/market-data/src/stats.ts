import type { JobStats, PriceSource } from './types.js';

export function emptyStats(): JobStats {
  const pricedBySource: Record<PriceSource, number> = {
    nse_bhavcopy: 0,
    bse_bhavcopy: 0,
    tiingo: 0,
    alphavantage: 0,
    yahoo: 0,
  };
  return {
    securitiesTotal: 0,
    newSecurities: 0,
    newSecuritiesBackfilled: 0,
    pricedBySource,
    rowsUpserted: 0,
    fxRows: 0,
    providerCalls: {
      nse: 0,
      bse: 0,
      tiingo: 0,
      alphavantage: 0,
      yahoo: 0,
      frankfurter: 0,
    },
    failed: [],
    skippedUnsupported: 0,
    durationMs: 0,
  };
}
