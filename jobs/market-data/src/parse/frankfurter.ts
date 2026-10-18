import type { FxObservation } from '../types.js';

export function parseFrankfurter(body: unknown): FxObservation[] {
  if (!Array.isArray(body)) {
    return [];
  }
  const rows: FxObservation[] = [];
  for (const item of body) {
    if (item == null || typeof item !== 'object') {
      continue;
    }
    const row = item as Record<string, unknown>;
    const rate = typeof row.rate === 'number' ? row.rate : Number(row.rate);
    if (
      typeof row.date !== 'string' ||
      typeof row.base !== 'string' ||
      typeof row.quote !== 'string' ||
      !Number.isFinite(rate) ||
      rate <= 0
    ) {
      continue;
    }
    rows.push({
      base: row.base,
      quote: row.quote,
      rateDate: row.date.slice(0, 10),
      rate,
    });
  }
  return rows;
}
