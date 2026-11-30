/**
 * Calendar range helpers for history tools (1W / 1M / 3M / 6M / 1Y).
 */

export const HISTORY_RANGE_VALUES = ['1W', '1M', '3M', '6M', '1Y'] as const;
export type HistoryRange = (typeof HISTORY_RANGE_VALUES)[number];

/** Inclusive start date (YYYY-MM-DD) for a range ending on `asOf`. */
export function startDateForRange(range: HistoryRange, asOf: string): string {
  const parts = asOf.split('-').map(Number);
  const year = parts[0]!;
  const month = parts[1]!;
  const day = parts[2]!;
  const dt = new Date(Date.UTC(year, month - 1, day));

  switch (range) {
    case '1W':
      dt.setUTCDate(dt.getUTCDate() - 7);
      break;
    case '1M':
      dt.setUTCMonth(dt.getUTCMonth() - 1);
      break;
    case '3M':
      dt.setUTCMonth(dt.getUTCMonth() - 3);
      break;
    case '6M':
      dt.setUTCMonth(dt.getUTCMonth() - 6);
      break;
    case '1Y':
      dt.setUTCFullYear(dt.getUTCFullYear() - 1);
      break;
    default: {
      const _exhaustive: never = range;
      throw new Error(`Unknown history range: ${String(_exhaustive)}`);
    }
  }

  return dt.toISOString().slice(0, 10);
}
