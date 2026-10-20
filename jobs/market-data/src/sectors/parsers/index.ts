import type { ParsedSectorRow, SectorSource } from '../types.js';
import { parseNasdaqSectorCsv } from './nasdaq.js';
import { parseNseSectorCsv } from './nse.js';
import { parseTmxSectorCsv } from './tmx.js';

export { nasdaqEtfJsonToCsv, nasdaqStocksJsonToCsv, parseNasdaqSectorCsv } from './nasdaq.js';
export { parseNseSectorCsv } from './nse.js';
export { parseTmxSectorCsv } from './tmx.js';

export function parseSectorSource(source: SectorSource, content: string): ParsedSectorRow[] {
  switch (source) {
    case 'nse':
      return parseNseSectorCsv(content);
    case 'tmx':
      return parseTmxSectorCsv(content, 'tmx');
    case 'tmx_etp':
      return parseTmxSectorCsv(content, 'tmx_etp');
    case 'nasdaq':
      return parseNasdaqSectorCsv(content, 'nasdaq');
    case 'nasdaq_etf':
      return parseNasdaqSectorCsv(content, 'nasdaq_etf');
    default: {
      const _exhaustive: never = source;
      throw new Error(`unknown sector source: ${String(_exhaustive)}`);
    }
  }
}
