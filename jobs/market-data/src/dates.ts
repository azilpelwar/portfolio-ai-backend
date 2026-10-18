import { DateTime } from 'luxon';

const ZONE = 'America/Toronto';

export function todayToronto(now = DateTime.now()): string {
  const iso = now.setZone(ZONE).toISODate();
  if (!iso) {
    throw new Error('could not format Toronto date');
  }
  return iso;
}

export function shiftDays(iso: string, days: number): string {
  const next = DateTime.fromISO(iso, { zone: ZONE }).plus({ days });
  const formatted = next.toISODate();
  if (!formatted) {
    throw new Error(`could not shift ${iso}`);
  }
  return formatted;
}

export function windowStart(end: string, days: number): string {
  return shiftDays(end, -(days - 1));
}

export function eachDate(start: string, end: string): string[] {
  const dates: string[] = [];
  let cursor = start;
  while (cursor <= end) {
    dates.push(cursor);
    cursor = shiftDays(cursor, 1);
  }
  return dates;
}

export function weekdays(start: string, end: string): string[] {
  return eachDate(start, end).filter((iso) => {
    const weekday = DateTime.fromISO(iso, { zone: ZONE }).weekday;
    return weekday >= 1 && weekday <= 5;
  });
}

export function yyyymmdd(iso: string): string {
  return iso.replaceAll('-', '');
}

export function monthSlices(start: string, end: string): { from: string; to: string }[] {
  const slices: { from: string; to: string }[] = [];
  let cursor = DateTime.fromISO(start, { zone: ZONE });
  const last = DateTime.fromISO(end, { zone: ZONE });
  while (cursor <= last) {
    const monthEnd = cursor.endOf('month').startOf('day');
    const sliceEnd = monthEnd < last ? monthEnd : last;
    const from = cursor.toISODate();
    const to = sliceEnd.toISODate();
    if (!from || !to) {
      throw new Error('could not slice months');
    }
    slices.push({ from, to });
    cursor = sliceEnd.plus({ days: 1 });
  }
  return slices;
}

export function unixRange(start: string, end: string): { period1: number; period2: number } {
  const period1 = DateTime.fromISO(start, { zone: 'utc' }).minus({ days: 1 }).toUnixInteger();
  const period2 = DateTime.fromISO(end, { zone: 'utc' }).plus({ days: 2 }).toUnixInteger();
  return { period1, period2 };
}
