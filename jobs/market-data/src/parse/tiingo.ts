import type { DailyBar } from '../types.js';

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function parseTiingoPrices(body: unknown): DailyBar[] {
  if (!Array.isArray(body)) {
    return [];
  }
  const bars: DailyBar[] = [];
  for (const item of body) {
    if (item == null || typeof item !== 'object') {
      continue;
    }
    const row = item as Record<string, unknown>;
    const close = asNumber(row.close);
    if (close == null || close <= 0 || typeof row.date !== 'string') {
      continue;
    }
    bars.push({
      priceDate: row.date.slice(0, 10),
      open: asNumber(row.open),
      high: asNumber(row.high),
      low: asNumber(row.low),
      close,
      volume: asNumber(row.volume),
      prevClose: null,
    });
  }
  return bars;
}
