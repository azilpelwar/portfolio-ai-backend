import * as XLSX from 'xlsx';
import {
  TMX_MIN_DATA_ROWS,
  TMX_REQUIRED_HEADERS,
  TMX_SHEET_NAME_PATTERN,
} from './tmx-source.js';
import { SourceLayoutError } from './types.js';

export interface TmxSheetRows {
  sheetName: string;
  /** Normalized header cells for the detected header row. */
  headers: string[];
  /** Data rows as parallel arrays aligned to headers. */
  rows: string[][];
}

export interface ValidatedTmxWorkbook {
  sheet: TmxSheetRows;
  /** CSV snapshot for stock list (excludes Sector === ETP). */
  equitiesCsv: string;
  /** CSV snapshot for ETF list (Sector === ETP only). */
  etpCsv: string;
  equitiesRowCount: number;
  etpRowCount: number;
}

function normalizeHeader(cell: unknown): string {
  return String(cell ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cellString(cell: unknown): string {
  if (cell == null) {
    return '';
  }
  return String(cell).replace(/\r?\n/g, ' ').trim();
}

function findHeaderRow(matrix: unknown[][]): { index: number; headers: string[] } | null {
  for (let i = 0; i < Math.min(matrix.length, 40); i += 1) {
    const headers = (matrix[i] ?? []).map(normalizeHeader);
    const hasAll = TMX_REQUIRED_HEADERS.every((required) => headers.includes(required));
    if (hasAll) {
      return { index: i, headers };
    }
  }
  return null;
}

/**
 * Validate a TMX listed-issuers workbook before any S3 write.
 * Fails closed: missing sheet, missing headers, or < 1000 data rows → throw, save nothing.
 */
export function validateTmxWorkbook(buffer: Buffer): ValidatedTmxWorkbook {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new SourceLayoutError('tmx', `unreadable spreadsheet: ${message}`);
  }

  const sheetName = workbook.SheetNames.find((name) => TMX_SHEET_NAME_PATTERN.test(name));
  if (!sheetName) {
    throw new SourceLayoutError(
      'tmx',
      `expected sheet matching ${String(TMX_SHEET_NAME_PATTERN)} (got: ${workbook.SheetNames.join(', ') || '(none)'})`,
    );
  }

  const worksheet = workbook.Sheets[sheetName];
  if (!worksheet) {
    throw new SourceLayoutError('tmx', `sheet "${sheetName}" missing from workbook`);
  }

  const matrix = XLSX.utils.sheet_to_json(worksheet, {
    header: 1,
    defval: '',
    raw: false,
  }) as unknown[][];

  const headerHit = findHeaderRow(matrix);
  if (!headerHit) {
    throw new SourceLayoutError(
      'tmx',
      `missing required headers [${TMX_REQUIRED_HEADERS.join(', ')}] on sheet "${sheetName}"`,
    );
  }

  const { index: headerIndex, headers } = headerHit;
  const dataRows: string[][] = [];
  for (let i = headerIndex + 1; i < matrix.length; i += 1) {
    const raw = matrix[i] ?? [];
    const cells = headers.map((_, col) => cellString(raw[col]));
    if (!cells.some((c) => c.length > 0)) {
      continue;
    }
    dataRows.push(cells);
  }

  if (dataRows.length < TMX_MIN_DATA_ROWS) {
    throw new SourceLayoutError(
      'tmx',
      `sheet "${sheetName}" has ${dataRows.length} data rows (need ≥ ${TMX_MIN_DATA_ROWS}); keeping previous snapshot`,
    );
  }

  const exchangeIdx = headers.indexOf('Exchange');
  const nameIdx = headers.indexOf('Name');
  const tickerIdx = headers.indexOf('Root Ticker');
  const sectorIdx = headers.indexOf('Sector');

  // Also fold in TSXV Issuers rows when present (same headers) — not required for the 1000 check.
  const extraSheets = workbook.SheetNames.filter(
    (name) => name !== sheetName && /^TSXV Issuers /i.test(name),
  );
  for (const extraName of extraSheets) {
    const extraSheet = workbook.Sheets[extraName];
    if (!extraSheet) {
      continue;
    }
    const extraMatrix = XLSX.utils.sheet_to_json(extraSheet, {
      header: 1,
      defval: '',
      raw: false,
    }) as unknown[][];
    const extraHeader = findHeaderRow(extraMatrix);
    if (!extraHeader) {
      continue;
    }
    const eh = extraHeader.headers;
    const eEx = eh.indexOf('Exchange');
    const eName = eh.indexOf('Name');
    const eTick = eh.indexOf('Root Ticker');
    const eSec = eh.indexOf('Sector');
    if (eEx < 0 || eName < 0 || eTick < 0 || eSec < 0) {
      continue;
    }
    for (let i = extraHeader.index + 1; i < extraMatrix.length; i += 1) {
      const raw = extraMatrix[i] ?? [];
      const cells = [
        cellString(raw[eEx]),
        cellString(raw[eName]),
        cellString(raw[eTick]),
        cellString(raw[eSec]),
      ];
      if (!cells.some((c) => c.length > 0)) {
        continue;
      }
      // Align to primary header column order for a unified row list.
      const aligned = headers.map(() => '');
      aligned[exchangeIdx] = cells[0] ?? '';
      aligned[nameIdx] = cells[1] ?? '';
      aligned[tickerIdx] = cells[2] ?? '';
      aligned[sectorIdx] = cells[3] ?? '';
      dataRows.push(aligned);
    }
  }

  const csvHeader = 'Company Name,Symbol,Exchange,Sector';
  const equityLines: string[] = [csvHeader];
  const etpLines: string[] = [csvHeader];
  let equitiesRowCount = 0;
  let etpRowCount = 0;

  for (const row of dataRows) {
    const symbol = (row[tickerIdx] ?? '').toUpperCase();
    if (!symbol) {
      continue;
    }
    const name = row[nameIdx] ?? '';
    const exchange = (row[exchangeIdx] ?? '').toUpperCase();
    const sector = row[sectorIdx] ?? '';
    const line = [csvEscape(name), csvEscape(symbol), csvEscape(exchange), csvEscape(sector)].join(
      ',',
    );
    if (sector.toUpperCase() === 'ETP') {
      etpLines.push(line);
      etpRowCount += 1;
    } else {
      equityLines.push(line);
      equitiesRowCount += 1;
    }
  }

  return {
    sheet: { sheetName, headers, rows: dataRows },
    equitiesCsv: `${equityLines.join('\n')}\n`,
    etpCsv: `${etpLines.join('\n')}\n`,
    equitiesRowCount,
    etpRowCount,
  };
}

function csvEscape(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}
