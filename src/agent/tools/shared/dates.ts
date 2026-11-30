/**
 * UTC calendar-day helpers for tool date windows and asOf fallbacks.
 *
 * Lead ruling (PR #39): keep "today" in UTC (page 5 daily cap is midnight UTC).
 * All tools must use {@link todayUtc} — do not scatter `new Date()` / CURRENT_DATE.
 */

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Today's calendar date in UTC as `YYYY-MM-DD`.
 * Single shared source for tool "today" (default windows, empty asOf).
 */
export function todayUtc(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Add (or subtract) whole UTC calendar days to an ISO date string.
 * Throws if `isoDate` is not `YYYY-MM-DD`.
 */
export function addUtcDays(isoDate: string, days: number): string {
  if (!ISO_DATE_RE.test(isoDate)) {
    throw new Error(
      `addUtcDays expects YYYY-MM-DD; got ${JSON.stringify(isoDate)}`,
    );
  }
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}
