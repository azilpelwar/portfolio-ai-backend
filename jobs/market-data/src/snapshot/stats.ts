import { HOLDING_STATUSES, type HoldingStatus } from './classify.js';

export interface UnpricedHolding {
  symbol: string;
  currency: string;
  status: HoldingStatus;
}

export interface SnapshotStats {
  snapshotDate: string;
  users: number;
  holdingsTotal: number;
  holdingsUpdated: number;
  byStatus: Record<HoldingStatus, number>;
  unpriced: UnpricedHolding[];
  skippedUnsupported: string[];
  holdingSnapshotRows: number;
  portfolioSnapshotRows: number;
  forced: boolean;
  durationMs: number;
}

export function emptySnapshotStats(snapshotDate: string, forced: boolean): SnapshotStats {
  const byStatus = {} as Record<HoldingStatus, number>;
  for (const status of HOLDING_STATUSES) {
    byStatus[status] = 0;
  }
  return {
    snapshotDate,
    users: 0,
    holdingsTotal: 0,
    holdingsUpdated: 0,
    byStatus,
    unpriced: [],
    skippedUnsupported: [],
    holdingSnapshotRows: 0,
    portfolioSnapshotRows: 0,
    forced,
    durationMs: 0,
  };
}
