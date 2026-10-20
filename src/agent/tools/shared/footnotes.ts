/** Shared footnote strings for read tools (page 5). */
export const FOOTNOTE_COST_BASIS_UNAVAILABLE = 'cost basis unavailable' as const;

export const FOOTNOTE_NET_WORTH_SHARE_COUNTS =
  'Net worth before 2026-10-17 assumes today\'s share counts.' as const;

/** Holding row had a price but FX conversion returned null (N3). */
export const FOOTNOTE_FX_UNAVAILABLE =
  'Some holdings omitted converted value: FX rate unavailable.' as const;

export const NET_WORTH_SHARE_COUNT_CUTOFF = '2026-10-17' as const;

/** Round a numeric SQL/pg value for display (2 decimal places). */
export function roundDisplay(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) {
    return 0;
  }
  return Math.round(n * 100) / 100;
}

/** Round or null (for optional gain fields). */
export function roundDisplayOrNull(value: unknown): number | null {
  if (value == null) {
    return null;
  }
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) {
    return null;
  }
  return Math.round(n * 100) / 100;
}

/** ISO date from a pg date/timestamp/string. */
export function toIsoDate(value: unknown): string | null {
  if (value == null || value === '') {
    return null;
  }
  if (typeof value === 'string') {
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(value);
    return match ? match[1]! : null;
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  return null;
}
