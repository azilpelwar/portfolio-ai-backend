import { shiftDays } from '../dates.js';

export const HOLDING_STATUSES = [
  'priced',
  'stale',
  'unsupported',
  'no_security',
  'no_price',
  'currency_mismatch',
] as const;

export type HoldingStatus = (typeof HOLDING_STATUSES)[number];

export interface ClassificationInput {
  securityId: number | null;
  isActive: boolean | null;
  holdingCurrency: string;
  securityCurrency: string | null;
  priceDate: string | null;
  marketLastTradingDate: string | null;
  snapshotDate: string;
}

export function classifyHolding(input: ClassificationInput): HoldingStatus {
  if (input.securityId == null) {
    return 'no_security';
  }
  if (input.isActive === false) {
    return 'unsupported';
  }
  if (input.securityCurrency != null && input.securityCurrency !== input.holdingCurrency) {
    return 'currency_mismatch';
  }
  if (input.priceDate == null) {
    return 'no_price';
  }
  const behindMarket =
    input.marketLastTradingDate != null && input.priceDate < input.marketLastTradingDate;
  const olderThanWeek = input.priceDate < shiftDays(input.snapshotDate, -7);
  if (behindMarket || olderThanWeek) {
    return 'stale';
  }
  return 'priced';
}

export function isPartialStatus(status: HoldingStatus): boolean {
  switch (status) {
    case 'stale':
    case 'no_security':
    case 'no_price':
    case 'currency_mismatch':
      return true;
    case 'priced':
    case 'unsupported':
      return false;
    default: {
      const unexpected: never = status;
      return unexpected;
    }
  }
}
