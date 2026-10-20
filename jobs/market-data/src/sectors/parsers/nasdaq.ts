import { parse } from 'csv-parse/sync';
import {
  ParsedSectorRowSchema,
  SourceLayoutError,
  type ParsedSectorRow,
  type SectorSource,
} from '../types.js';

/**
 * Nasdaq stock / ETF screener CSV (normalized from API JSON on fetch).
 * Stock headers (verified): symbol, name, sector, industry, country, …
 * ETF snapshots use the same symbol/name columns; sector may be absent.
 */
export function parseNasdaqSectorCsv(
  csvText: string,
  source: Extract<SectorSource, 'nasdaq' | 'nasdaq_etf'> = 'nasdaq',
): ParsedSectorRow[] {
  const records = parse(csvText, {
    columns: true,
    skip_empty_lines: true,
    relax_column_count: true,
    trim: true,
    bom: true,
  }) as Record<string, string>[];

  if (records.length === 0) {
    throw new SourceLayoutError(source, 'empty file or missing header row');
  }

  const headers = Object.keys(records[0] ?? {});
  const lower = new Map(headers.map((h) => [h.toLowerCase(), h]));
  if (!lower.has('symbol')) {
    throw new SourceLayoutError(
      source,
      `missing required column "symbol" (got: ${headers.join(', ') || '(none)'})`,
    );
  }
  if (source === 'nasdaq' && !lower.has('sector')) {
    throw new SourceLayoutError(
      source,
      `missing required column "sector" (got: ${headers.join(', ') || '(none)'})`,
    );
  }

  const col = (name: string): string => lower.get(name) ?? name;

  const rows: ParsedSectorRow[] = [];
  for (const record of records) {
    const symbol = (record[col('symbol')] ?? '').trim().toUpperCase();
    if (!symbol) {
      continue;
    }
    // Empty sector is kept (not dropped): classify logs it as unmapped → Unclassified.
    const sectorRaw = (record[col('sector')] ?? '').trim();
    const rawLabel = sectorRaw || undefined;
    const countryRaw = (record[col('country')] ?? '').trim();
    const country =
      countryRaw === 'United States' || countryRaw === 'USA' || countryRaw === 'US'
        ? 'US'
        : countryRaw.length === 2
          ? countryRaw.toUpperCase()
          : undefined;
    rows.push(
      ParsedSectorRowSchema.parse({
        symbol,
        name: (record[col('name')] ?? '').trim() || undefined,
        rawLabel,
        industry: (record[col('industry')] ?? '').trim() || undefined,
        country: country ?? (source === 'nasdaq' || source === 'nasdaq_etf' ? 'US' : undefined),
      }),
    );
  }
  return rows;
}

/** Convert Nasdaq stocks screener JSON body to CSV text for snapshot storage. */
export function nasdaqStocksJsonToCsv(jsonText: string): string {
  const data = JSON.parse(jsonText) as {
    data?: { rows?: Array<Record<string, string>>; headers?: Record<string, string> };
  };
  const rows = data.data?.rows;
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new SourceLayoutError('nasdaq', 'nasdaq stocks JSON missing data.rows');
  }
  const headers = [
    'symbol',
    'name',
    'lastsale',
    'netchange',
    'pctchange',
    'marketCap',
    'country',
    'ipoyear',
    'volume',
    'sector',
    'industry',
    'url',
  ];
  return toCsv(headers, rows);
}

/** Convert Nasdaq ETF screener JSON body to CSV text. */
export function nasdaqEtfJsonToCsv(jsonText: string): string {
  const data = JSON.parse(jsonText) as {
    data?: {
      data?: { rows?: Array<Record<string, string>> };
      rows?: Array<Record<string, string>>;
    };
  };
  const rows = data.data?.data?.rows ?? data.data?.rows;
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new SourceLayoutError('nasdaq_etf', 'nasdaq ETF JSON missing rows');
  }
  const headers = ['symbol', 'name', 'lastsale', 'netchange', 'pctchange', 'volume', 'url'];
  return toCsv(headers, rows);
}

function toCsv(headers: string[], rows: Array<Record<string, string>>): string {
  const escape = (value: string): string => {
    if (/[",\n]/.test(value)) {
      return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
  };
  const lines = [headers.join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => escape(String(row[h] ?? ''))).join(','));
  }
  return `${lines.join('\n')}\n`;
}
