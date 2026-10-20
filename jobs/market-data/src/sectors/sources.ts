import type { SectorSource } from './types.js';
import { TMX_SOURCE } from './tmx-source.js';

/**
 * Catalog of sector download URLs.
 * Bucket name comes from SECTOR_SNAPSHOT_BUCKET (created by market-data-jobs.yml).
 *
 * TMX: discover the current xlsx from {@link TMX_SOURCE.directoryPageUrl} via
 * {@link TMX_SOURCE.linkPattern}. No env-var URL. Manual fallback:
 * `yarn classify:fetch -- --source tmx --file <path>`.
 */
export interface SourceDefinition {
  source: SectorSource;
  /** Primary download URL; null → skip HTTP unless a custom fetch path handles it. */
  url: string | null;
  /** File extension stored under sector-sources/<source>/<YYYY-MM>.<ext> */
  ext: 'csv' | 'json';
  /** How the HTTP body is normalized before S3 write. */
  format: 'csv' | 'nasdaq_stocks_json' | 'nasdaq_etf_json' | 'tmx_xlsx';
  /**
   * True only after checkpoint 1b proves AWS cannot reach the source but the
   * laptop can (page 2).
   */
  laptopFetch: boolean;
}

const NSE_URL =
  'https://www.niftyindices.com/IndexConstituent/ind_niftytotalmarket_list.csv';
const NASDAQ_STOCKS_URL =
  'https://api.nasdaq.com/api/screener/stocks?tableonly=true&limit=25&offset=0&download=true';
const NASDAQ_ETF_URL =
  'https://api.nasdaq.com/api/screener/etf?tableonly=true&limit=25&offset=0&download=true';

export const SOURCE_DEFINITIONS: readonly SourceDefinition[] = [
  {
    source: 'nse',
    url: NSE_URL,
    ext: 'csv',
    format: 'csv',
    laptopFetch: false,
  },
  {
    source: 'tmx',
    url: null,
    ext: 'csv',
    format: 'tmx_xlsx',
    laptopFetch: false,
  },
  {
    source: 'tmx_etp',
    url: null,
    ext: 'csv',
    format: 'tmx_xlsx',
    laptopFetch: false,
  },
  {
    source: 'nasdaq',
    url: NASDAQ_STOCKS_URL,
    ext: 'csv',
    format: 'nasdaq_stocks_json',
    laptopFetch: false,
  },
  {
    source: 'nasdaq_etf',
    url: NASDAQ_ETF_URL,
    ext: 'csv',
    format: 'nasdaq_etf_json',
    laptopFetch: false,
  },
];

export { TMX_SOURCE };

export function snapshotKey(source: SectorSource, yyyyMm: string, ext: string): string {
  return `sector-sources/${source}/${yyyyMm}.${ext}`;
}

export function currentYearMonth(date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/** Age in whole days from an S3 LastModified (or null if unknown). */
export function ageDays(lastModified: Date | undefined, now = new Date()): number | null {
  if (!lastModified) {
    return null;
  }
  const ms = now.getTime() - lastModified.getTime();
  return Math.floor(ms / (24 * 60 * 60 * 1000));
}

export const STALE_SNAPSHOT_DAYS = 45;

/** Env var for the sector snapshot bucket (IaC: capitalpulse-market-data-${AccountId}). */
export const SECTOR_SNAPSHOT_BUCKET_ENV = 'SECTOR_SNAPSHOT_BUCKET';

export function requireSectorBucket(env: NodeJS.ProcessEnv = process.env): string {
  const bucket = env[SECTOR_SNAPSHOT_BUCKET_ENV]?.trim();
  if (!bucket) {
    throw new Error(`missing env: ${SECTOR_SNAPSHOT_BUCKET_ENV}`);
  }
  return bucket;
}
