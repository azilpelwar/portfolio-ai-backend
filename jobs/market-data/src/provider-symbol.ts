import type { ProviderId, SecurityRef } from './types.js';

function override(security: SecurityRef, provider: ProviderId): string | null {
  const value = security.symbolOverrides[provider];
  if (typeof value === 'string' && value.trim()) {
    return value.trim();
  }
  return null;
}

function dash(symbol: string): string {
  return symbol.replaceAll('.', '-');
}

export function providerSymbol(security: SecurityRef, provider: ProviderId): string | null {
  const forced = override(security, provider);
  if (forced) {
    return forced;
  }

  switch (provider) {
    case 'tiingo':
      return security.market === 'US' ? dash(security.symbol) : null;
    case 'alphavantage':
      if (security.market !== 'CA') {
        return null;
      }
      return security.exchange === 'TSXV' ? `${security.symbol}.TRV` : `${security.symbol}.TRT`;
    case 'yahoo':
      switch (security.market) {
        case 'US':
          return dash(security.symbol);
        case 'CA':
          return security.exchange === 'TSXV' ? `${security.symbol}.V` : `${security.symbol}.TO`;
        case 'IN':
          return security.exchange === 'BSE' ? `${security.symbol}.BO` : `${security.symbol}.NS`;
        default: {
          const neverMarket: never = security.market;
          return neverMarket;
        }
      }
    case 'nse':
    case 'bse':
      return security.market === 'IN' ? security.symbol : null;
    default: {
      const neverProvider: never = provider;
      return neverProvider;
    }
  }
}
