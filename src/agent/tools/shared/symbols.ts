/**
 * Resolve a user/model symbol string to a single `securities` row.
 *
 * Order (page 5): exact symbol match, then case-insensitive name prefix.
 * Multiple matches → AMBIGUOUS_SYMBOL with options; none → UNKNOWN_SYMBOL.
 */
import type { ToolDb } from '../registry.js';

export type ResolvedSecurity = {
  securityId: number;
  symbol: string;
  market: string;
  exchange: string | null;
  name: string | null;
  currency: string;
};

export type SymbolResolveOk = {
  ok: true;
  security: ResolvedSecurity;
};

export type SymbolResolveError = {
  ok: false;
  error: {
    code: 'AMBIGUOUS_SYMBOL' | 'UNKNOWN_SYMBOL';
    message: string;
    options?: Array<{
      securityId: number;
      symbol: string;
      market: string;
      exchange: string | null;
      name: string | null;
    }>;
  };
};

export type SymbolResolveResult = SymbolResolveOk | SymbolResolveError;

const EXCHANGE_SUFFIX_RE = /\.(TO|TSX|NYSE|NASDAQ|NS|BO|BSE|NSE)$/i;

/** Normalize raw input: trim, strip common exchange suffixes for symbol lookup. */
export function normalizeSymbolInput(raw: string): {
  exact: string;
  base: string;
} {
  const exact = raw.trim();
  const upper = exact.toUpperCase();
  const base = upper.replace(EXCHANGE_SUFFIX_RE, '');
  return { exact, base };
}

function rowToSecurity(row: Record<string, unknown>): ResolvedSecurity {
  return {
    securityId: Number(row.id),
    symbol: String(row.symbol),
    market: String(row.market),
    exchange: row.exchange == null ? null : String(row.exchange),
    name: row.name == null ? null : String(row.name),
    currency: String(row.currency),
  };
}

function optionsFrom(rows: ResolvedSecurity[]) {
  return rows.map((s) => ({
    securityId: s.securityId,
    symbol: s.symbol,
    market: s.market,
    exchange: s.exchange,
    name: s.name,
  }));
}

/**
 * Resolve `input` against `securities`.
 * Prefers exact symbol (case-insensitive), then base ticker after stripping
 * exchange suffixes, then case-insensitive name prefix.
 */
export async function resolveSymbol(
  db: ToolDb,
  input: string,
): Promise<SymbolResolveResult> {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return {
      ok: false,
      error: {
        code: 'UNKNOWN_SYMBOL',
        message: `Unknown symbol: ${JSON.stringify(input)}`,
      },
    };
  }

  const { exact, base } = normalizeSymbolInput(trimmed);

  const bySymbol = await db.query(
    `SELECT id, symbol, market, exchange, name, currency
       FROM securities
      WHERE is_active
        AND (
          symbol = $1
          OR upper(symbol) = upper($1)
          OR upper(symbol) = $2
        )
      ORDER BY market, symbol`,
    [exact, base],
  );

  const symbolMatches = (bySymbol.rows as Record<string, unknown>[]).map(
    rowToSecurity,
  );

  if (symbolMatches.length === 1) {
    return { ok: true, security: symbolMatches[0]! };
  }
  if (symbolMatches.length > 1) {
    return {
      ok: false,
      error: {
        code: 'AMBIGUOUS_SYMBOL',
        message: `Symbol ${JSON.stringify(exact)} matches more than one security; specify market or exchange.`,
        options: optionsFrom(symbolMatches),
      },
    };
  }

  // Name prefix (case-insensitive).
  const byName = await db.query(
    `SELECT id, symbol, market, exchange, name, currency
       FROM securities
      WHERE is_active
        AND name ILIKE $1
      ORDER BY market, symbol
      LIMIT 10`,
    [`${exact}%`],
  );

  const nameMatches = (byName.rows as Record<string, unknown>[]).map(
    rowToSecurity,
  );

  if (nameMatches.length === 1) {
    return { ok: true, security: nameMatches[0]! };
  }
  if (nameMatches.length > 1) {
    return {
      ok: false,
      error: {
        code: 'AMBIGUOUS_SYMBOL',
        message: `Name ${JSON.stringify(exact)} matches more than one security; specify the ticker.`,
        options: optionsFrom(nameMatches),
      },
    };
  }

  return {
    ok: false,
    error: {
      code: 'UNKNOWN_SYMBOL',
      message: `Unknown symbol: ${JSON.stringify(exact)}`,
    },
  };
}
