/** Shared User-Agent for exchange downloads (Nasdaq requires a browser-like UA). */
export const SECTOR_FETCH_USER_AGENT =
  'Mozilla/5.0 (compatible; CapitalPulseSectorFetch/1.0; +https://github.com/azilpelwar/portfolio-ai-backend)';

export type FetchTextFn = (url: string) => Promise<string>;

export async function fetchText(url: string): Promise<string> {
  const response = await fetch(url, {
    headers: {
      'User-Agent': SECTOR_FETCH_USER_AGENT,
      Accept: 'text/csv,application/json,*/*',
      'Accept-Language': 'en-US,en;q=0.9',
    },
    redirect: 'follow',
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} for ${url}`);
  }
  return response.text();
}
