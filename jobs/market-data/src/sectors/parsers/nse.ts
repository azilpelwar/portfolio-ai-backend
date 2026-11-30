import { parse } from 'csv-parse/sync';
import { ParsedSectorRowSchema, SourceLayoutError, type ParsedSectorRow } from '../types.js';

const REQUIRED = ['Company Name', 'Industry', 'Symbol', 'Series', 'ISIN Code'] as const;

/** NSE Nifty Total Market constituents CSV. */
export function parseNseSectorCsv(csvText: string): ParsedSectorRow[] {
  const records = parse(csvText, {
    columns: true,
    skip_empty_lines: true,
    relax_column_count: true,
    trim: true,
    bom: true,
  }) as Record<string, string>[];

  if (records.length === 0) {
    throw new SourceLayoutError('nse', 'empty file or missing header row');
  }

  const headers = Object.keys(records[0] ?? {});
  for (const col of REQUIRED) {
    if (!headers.includes(col)) {
      throw new SourceLayoutError(
        'nse',
        `missing required column "${col}" (got: ${headers.join(', ') || '(none)'})`,
      );
    }
  }

  const rows: ParsedSectorRow[] = [];
  for (const record of records) {
    const symbol = (record.Symbol ?? '').trim().toUpperCase();
    const rawLabel = (record.Industry ?? '').trim();
    const isin = (record['ISIN Code'] ?? '').trim().toUpperCase();
    if (!symbol || !rawLabel) {
      continue;
    }
    rows.push(
      ParsedSectorRowSchema.parse({
        symbol,
        isin: isin || undefined,
        name: (record['Company Name'] ?? '').trim() || undefined,
        rawLabel,
      }),
    );
  }
  return rows;
}
