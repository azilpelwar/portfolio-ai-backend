import { fetchBuffer } from '../retry.js';
import { parseAlphaVantageDaily } from '../parse/alphavantage.js';
import type { AlphaVantageResult } from '../types.js';

export async function fetchAlphaVantage(symbol: string, apiKey: string): Promise<AlphaVantageResult> {
  const url = `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=${encodeURIComponent(symbol)}&outputsize=compact&apikey=${encodeURIComponent(apiKey)}`;
  const response = await fetchBuffer(url, {}, { retries: 1, provider: 'alphavantage', target: symbol });
  if (response.status !== 200) {
    return { ok: false, kind: 'error', message: `alphavantage http ${response.status}` };
  }
  return parseAlphaVantageDaily(JSON.parse(response.body.toString('utf8')) as unknown);
}
