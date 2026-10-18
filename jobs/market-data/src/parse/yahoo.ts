import { DateTime } from 'luxon';
import type { DailyBar, YahooChart } from '../types.js';

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

const empty: YahooChart = { currency: null, exchangeTimezoneName: null, bars: [] };

export function parseYahooChart(body: unknown): YahooChart {
  if (body == null || typeof body !== 'object') {
    return empty;
  }
  const chart = (body as { chart?: { result?: unknown } }).chart;
  const result = chart?.result;
  if (!Array.isArray(result) || result[0] == null || typeof result[0] !== 'object') {
    return empty;
  }
  const row = result[0] as {
    meta?: { currency?: unknown; exchangeTimezoneName?: unknown };
    timestamp?: unknown;
    indicators?: { quote?: unknown };
  };
  const currency = typeof row.meta?.currency === 'string' ? row.meta.currency : null;
  const exchangeTimezoneName =
    typeof row.meta?.exchangeTimezoneName === 'string' ? row.meta.exchangeTimezoneName : null;
  const timestamps = Array.isArray(row.timestamp) ? row.timestamp : [];
  const quoteList = row.indicators?.quote;
  const quote = Array.isArray(quoteList) ? quoteList[0] : null;
  if (quote == null || typeof quote !== 'object') {
    return { currency, exchangeTimezoneName, bars: [] };
  }
  const q = quote as Record<string, unknown>;
  const opens = Array.isArray(q.open) ? q.open : [];
  const highs = Array.isArray(q.high) ? q.high : [];
  const lows = Array.isArray(q.low) ? q.low : [];
  const closes = Array.isArray(q.close) ? q.close : [];
  const volumes = Array.isArray(q.volume) ? q.volume : [];
  const zone = exchangeTimezoneName || 'UTC';
  const bars: DailyBar[] = [];
  for (let i = 0; i < timestamps.length; i += 1) {
    const ts = timestamps[i];
    if (typeof ts !== 'number') {
      continue;
    }
    const close = asNumber(closes[i]);
    if (close == null || close <= 0) {
      continue;
    }
    const priceDate = DateTime.fromSeconds(ts, { zone }).toISODate();
    if (!priceDate) {
      continue;
    }
    bars.push({
      priceDate,
      open: asNumber(opens[i]),
      high: asNumber(highs[i]),
      low: asNumber(lows[i]),
      close,
      volume: asNumber(volumes[i]),
      prevClose: null,
    });
  }
  return { currency, exchangeTimezoneName, bars };
}
