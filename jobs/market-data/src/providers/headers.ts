export const YAHOO_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.5',
  'Accept-Encoding': 'gzip, deflate',
};

export const NSE_HEADERS: Record<string, string> = {
  'User-Agent': YAHOO_HEADERS['User-Agent'] ?? 'Mozilla/5.0',
  Accept: '*/*',
  'Accept-Language': 'en-US,en;q=0.9',
  Referer: 'https://www.nseindia.com/',
};

export const BSE_HEADERS: Record<string, string> = {
  ...NSE_HEADERS,
  Accept: 'text/csv,application/octet-stream,*/*',
  Referer: 'https://www.bseindia.com/',
};
