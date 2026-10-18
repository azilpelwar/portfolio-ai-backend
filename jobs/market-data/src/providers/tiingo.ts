import { fetchBuffer } from '../retry.js';
import { parseTiingoPrices } from '../parse/tiingo.js';
import type { DailyBar } from '../types.js';

export async function fetchTiingo(
  ticker: string,
  start: string,
  end: string,
  apiKey: string,
): Promise<'not_found' | DailyBar[]> {
  const url = `https://api.tiingo.com/tiingo/daily/${encodeURIComponent(ticker)}/prices?startDate=${start}&endDate=${end}`;
  const response = await fetchBuffer(
    url,
    { headers: { Authorization: `Token ${apiKey}`, 'Content-Type': 'application/json' } },
    { retries: 2, provider: 'tiingo', target: ticker },
  );
  if (response.status === 404) {
    return 'not_found';
  }
  if (response.status !== 200) {
    throw new Error(`tiingo ${ticker} http ${response.status}`);
  }
  return parseTiingoPrices(JSON.parse(response.body.toString('utf8')) as unknown);
}
