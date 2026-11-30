import type { SourceDefinition } from './sources.js';
import { nasdaqEtfJsonToCsv, nasdaqStocksJsonToCsv } from './parsers/nasdaq.js';
import { SourceLayoutError } from './types.js';

/** Normalize a downloaded body into the snapshot payload (usually CSV). */
export function normalizeDownload(def: SourceDefinition, body: string): Buffer {
  switch (def.format) {
    case 'csv':
      return Buffer.from(body, 'utf8');
    case 'nasdaq_stocks_json':
      return Buffer.from(nasdaqStocksJsonToCsv(body), 'utf8');
    case 'nasdaq_etf_json':
      return Buffer.from(nasdaqEtfJsonToCsv(body), 'utf8');
    case 'tmx_xlsx':
      throw new SourceLayoutError(
        def.source,
        'tmx_xlsx is handled by the TMX discovery path, not normalizeDownload',
      );
    default: {
      const _exhaustive: never = def.format;
      throw new SourceLayoutError(def.source, `unknown format ${String(_exhaustive)}`);
    }
  }
}

export function contentTypeForExt(ext: string): string {
  switch (ext) {
    case 'csv':
      return 'text/csv; charset=utf-8';
    case 'json':
      return 'application/json';
    default:
      return 'application/octet-stream';
  }
}
