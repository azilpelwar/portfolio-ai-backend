import type { AlphaVantageResult, DailyBar } from '../types.js';

function messageOf(value: unknown): string {
  const text = typeof value === 'string' ? value : 'provider message';
  return text.slice(0, 200);
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function parseAlphaVantageDaily(body: unknown): AlphaVantageResult {
  if (body == null || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, kind: 'error', message: 'unrecognized response' };
  }
  const record = body as Record<string, unknown>;
  const series = record['Time Series (Daily)'];
  if (series == null || typeof series !== 'object' || Array.isArray(series)) {
    if (typeof record.Note === 'string' || typeof record.Information === 'string') {
      return {
        ok: false,
        kind: 'rate_limit',
        message: messageOf(record.Note ?? record.Information),
      };
    }
    if (typeof record['Error Message'] === 'string') {
      return { ok: false, kind: 'error', message: messageOf(record['Error Message']) };
    }
    return { ok: false, kind: 'error', message: 'unrecognized response' };
  }

  const bars: DailyBar[] = [];
  for (const [date, raw] of Object.entries(series as Record<string, unknown>)) {
    if (raw == null || typeof raw !== 'object') {
      continue;
    }
    const row = raw as Record<string, unknown>;
    const close = asNumber(row['4. close']);
    if (close == null || close <= 0) {
      continue;
    }
    bars.push({
      priceDate: date.slice(0, 10),
      open: asNumber(row['1. open']),
      high: asNumber(row['2. high']),
      low: asNumber(row['3. low']),
      close,
      volume: asNumber(row['5. volume']),
      prevClose: null,
    });
  }
  bars.sort((a, b) => a.priceDate.localeCompare(b.priceDate));
  return { ok: true, bars };
}
