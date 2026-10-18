import { unixRange } from '../dates.js';
import { log } from '../logger.js';
import { parseYahooChart } from '../parse/yahoo.js';
import { fetchBuffer, sleep } from '../retry.js';
import type { YahooChart } from '../types.js';
import { YAHOO_HEADERS } from './headers.js';

const yahooLimit = { stopped: false, logged: false };

export function resetYahooRateLimit(): void {
  yahooLimit.stopped = false;
  yahooLimit.logged = false;
}

export function yahooRateLimited(): boolean {
  return yahooLimit.stopped;
}

function stopYahoo(): void {
  yahooLimit.stopped = true;
  if (yahooLimit.logged) {
    return;
  }
  yahooLimit.logged = true;
  log('warn', { event: 'yahoo_rate_limited' });
}

async function fetchYahooOnce(url: string, symbol: string) {
  return fetchBuffer(
    url,
    { headers: YAHOO_HEADERS },
    { retries: 2, retryOn429: false, provider: 'yahoo', target: symbol },
  );
}

export async function fetchYahoo(symbol: string, start: string, end: string): Promise<YahooChart> {
  if (yahooLimit.stopped) {
    throw new Error('yahoo rate limited');
  }
  const { period1, period2 } = unixRange(start, end);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${period1}&period2=${period2}&interval=1d`;
  let response = await fetchYahooOnce(url, symbol);
  if (response.status === 429) {
    await sleep(30_000);
    response = await fetchYahooOnce(url, symbol);
    if (response.status === 429) {
      stopYahoo();
      throw new Error('yahoo rate limited');
    }
  }
  if (response.status !== 200) {
    throw new Error(`yahoo ${symbol} http ${response.status}`);
  }
  return parseYahooChart(JSON.parse(response.body.toString('utf8')) as unknown);
}
