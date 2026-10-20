import ExcelJS from 'exceljs';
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

/** Flatten an ExcelJS cell value to a plain string/number-ish scalar. */
function cellValue(value: ExcelJS.CellValue): unknown {
  if (value == null) {
    return '';
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'object') {
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text ?? '').join('');
    }
    if ('text' in value && typeof value.text === 'string') {
      return value.text;
    }
    if ('result' in value) {
      return value.result ?? '';
    }
    if ('formula' in value) {
      return value.result ?? '';
    }
    if ('error' in value) {
      return '';
    }
  }
  return String(value);
}

function worksheetToMatrix(worksheet: ExcelJS.Worksheet): unknown[][] {
  const matrix: unknown[][] = [];
  worksheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    while (matrix.length < rowNumber) {
      matrix.push([]);
    }
    // ExcelJS row.values is 1-indexed (index 0 unused).
    const values = Array.isArray(row.values) ? row.values : [];
    const cells: unknown[] = [];
    for (let i = 1; i < values.length; i += 1) {
      cells.push(cellValue(values[i] as ExcelJS.CellValue));
    }
    matrix[rowNumber - 1] = cells;
  });
  return matrix;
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
export async function validateTmxWorkbook(buffer: Buffer): Promise<ValidatedTmxWorkbook> {
  const workbook = new ExcelJS.Workbook();
  try {
    // exceljs accepts Buffer / ArrayBuffer / Uint8Array via load().
    await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new SourceLayoutError('tmx', `unreadable spreadsheet: ${message}`);
  }

  const sheetNames = workbook.worksheets.map((ws) => ws.name);
  const primary = workbook.worksheets.find((ws) => TMX_SHEET_NAME_PATTERN.test(ws.name));
  if (!primary) {
    throw new SourceLayoutError(
      'tmx',
      `expected sheet matching ${String(TMX_SHEET_NAME_PATTERN)} (got: ${sheetNames.join(', ') || '(none)'})`,
    );
  }

  const sheetName = primary.name;
  const matrix = worksheetToMatrix(primary);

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
  for (const extra of workbook.worksheets) {
    if (extra.name === sheetName || !/^TSXV Issuers /i.test(extra.name)) {
      continue;
    }
    const extraMatrix = worksheetToMatrix(extra);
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
