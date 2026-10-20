import { parse } from 'csv-parse/sync';
import {
  ParsedSectorRowSchema,
  SourceLayoutError,
  type ParsedSectorRow,
  type SectorSource,
} from '../types.js';

/**
 * TMX listed-company / listed-ETP directory CSV.
 * Documented columns: Company Name, Symbol, Exchange, Sector.
 * Live download may be .xlsx; fixtures and snapshots are CSV with these headers.
 */
const REQUIRED = ['Company Name', 'Symbol', 'Exchange', 'Sector'] as const;

export function parseTmxSectorCsv(
  csvText: string,
  source: Extract<SectorSource, 'tmx' | 'tmx_etp'> = 'tmx',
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
  for (const col of REQUIRED) {
    if (!headers.includes(col)) {
      throw new SourceLayoutError(
        source,
        `missing required column "${col}" (got: ${headers.join(', ') || '(none)'})`,
      );
    }
  }

  const rows: ParsedSectorRow[] = [];
  for (const record of records) {
    const symbol = (record.Symbol ?? '').trim().toUpperCase();
    if (!symbol) {
      continue;
    }
    const exchangeRaw = (record.Exchange ?? '').trim().toUpperCase();
    const rawLabel = (record.Sector ?? '').trim() || undefined;
    rows.push(
      ParsedSectorRowSchema.parse({
        symbol,
        name: (record['Company Name'] ?? '').trim() || undefined,
        rawLabel,
        exchange: exchangeRaw || undefined,
        country: 'CA',
      }),
    );
  }
  return rows;
}
