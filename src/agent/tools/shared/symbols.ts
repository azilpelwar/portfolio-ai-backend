/**
 * Resolve a user/model symbol string to a single `securities` row.
 *
 * Order (page 5): exact symbol match (with optional exchange-suffix → market
 * filter), then case-insensitive name prefix. Multiple matches →
 * AMBIGUOUS_SYMBOL with options that each carry a `retryAs` ticker the model
 * can send back (e.g. `SHOP.TO`); none → UNKNOWN_SYMBOL.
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

export type SymbolResolveOption = {
  securityId: number;
  symbol: string;
  market: string;
  exchange: string | null;
  name: string | null;
  /** Exact suffixed form the model can retry with (e.g. `SHOP.TO`). */
  retryAs: string;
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
    options?: SymbolResolveOption[];
  };
};

export type SymbolResolveResult = SymbolResolveOk | SymbolResolveError;

/**
 * Exchange / venue suffixes → market. Includes market-data suffixes plus the
 * US venue forms page 5 uses for disambiguation (`.NYSE` / `.NASDAQ`).
 */
const SUFFIX_TO_MARKET: Record<string, 'US' | 'CA' | 'IN'> = {
  TO: 'CA',
  TSX: 'CA',
  TRT: 'CA',
  V: 'CA',
  TRV: 'CA',
  NS: 'IN',
  NSE: 'IN',
  BO: 'IN',
  BSE: 'IN',
  NYSE: 'US',
  NASDAQ: 'US',
};

const EXCHANGE_SUFFIX_RE = /\.(TO|TSX|TRT|V|TRV|NS|NSE|BO|BSE|NYSE|NASDAQ)$/i;

/** Normalize raw input: trim, strip exchange suffix, derive market hint. */
export function normalizeSymbolInput(raw: string): {
  exact: string;
  base: string;
  marketHint: 'US' | 'CA' | 'IN' | null;
  suffix: string | null;
} {
  const exact = raw.trim();
  const upper = exact.toUpperCase();
  const match = EXCHANGE_SUFFIX_RE.exec(upper);
  if (!match || match.index == null) {
    return { exact, base: upper, marketHint: null, suffix: null };
  }
  const suffix = match[1]!.toUpperCase();
  const base = upper.slice(0, match.index);
  const marketHint = SUFFIX_TO_MARKET[suffix] ?? null;
  return { exact, base, marketHint, suffix };
}

/** Preferred retry suffix for an AMBIGUOUS option (exact form the model resends). */
export function retryAsForSecurity(security: ResolvedSecurity): string {
  const exchange = (security.exchange ?? '').toUpperCase();
  let suffix: string;
  switch (exchange) {
    case 'TSX':
      suffix = '.TO';
      break;
    case 'TSXV':
      suffix = '.V';
      break;
    case 'NSE':
      suffix = '.NS';
      break;
    case 'BSE':
      suffix = '.BO';
      break;
    case 'NYSE':
      suffix = '.NYSE';
      break;
    case 'NASDAQ':
      suffix = '.NASDAQ';
      break;
    default: {
      switch (security.market) {
        case 'CA':
          suffix = '.TO';
          break;
        case 'IN':
          suffix = '.NS';
          break;
        case 'US':
          suffix = '.NYSE';
          break;
        default:
          suffix = '';
          break;
      }
      break;
    }
  }
  return `${security.symbol}${suffix}`;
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

function optionsFrom(rows: ResolvedSecurity[]): SymbolResolveOption[] {
  return rows.map((s) => ({
    securityId: s.securityId,
    symbol: s.symbol,
    market: s.market,
    exchange: s.exchange,
    name: s.name,
    retryAs: retryAsForSecurity(s),
  }));
}

function ambiguousResult(
  exact: string,
  matches: ResolvedSecurity[],
): SymbolResolveError {
  const options = optionsFrom(matches);
  const examples = options
    .map((o) => o.retryAs)
    .slice(0, 3)
    .join(', ');
  return {
    ok: false,
    error: {
      code: 'AMBIGUOUS_SYMBOL',
      message: `Symbol ${JSON.stringify(exact)} matches more than one security; retry with a suffixed ticker (e.g. ${examples}).`,
      options,
    },
  };
}

/**
 * Resolve `input` against `securities`.
 * Prefers exact symbol (case-insensitive), then base ticker after stripping
 * exchange suffixes (filtered by suffix→market when present), then
 * case-insensitive name prefix.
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

  const { exact, base, marketHint } = normalizeSymbolInput(trimmed);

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

  let symbolMatches = (bySymbol.rows as Record<string, unknown>[]).map(
    rowToSecurity,
  );

  if (marketHint != null) {
    symbolMatches = symbolMatches.filter((s) => s.market === marketHint);
  }

  if (symbolMatches.length === 1) {
    return { ok: true, security: symbolMatches[0]! };
  }
  if (symbolMatches.length > 1) {
    return ambiguousResult(exact, symbolMatches);
  }

  // Name prefix (case-insensitive). Skip when a venue suffix was provided —
  // a suffixed ticker that matched nothing is UNKNOWN, not a name search.
  if (marketHint != null) {
    return {
      ok: false,
      error: {
        code: 'UNKNOWN_SYMBOL',
        message: `Unknown symbol: ${JSON.stringify(exact)}`,
      },
    };
  }

  // Exact prefix match (Tester N5): avoid ILIKE wildcards so "%" / "_" in
  // input cannot match arbitrary names.
  const byName = await db.query(
    `SELECT id, symbol, market, exchange, name, currency
       FROM securities
      WHERE is_active
        AND name IS NOT NULL
        AND left(lower(name), char_length($1::text)) = lower($1)
      ORDER BY market, symbol
      LIMIT 10`,
    [exact],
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
        message: `Name ${JSON.stringify(exact)} matches more than one security; retry with a suffixed ticker.`,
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
