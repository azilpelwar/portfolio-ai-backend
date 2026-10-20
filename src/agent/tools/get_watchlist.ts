/**
 * get_watchlist — the user's watchlist rows with latest price + currency.
 * No securityId in the model-facing row shape (Lead: no securityId input;
 * resolveSymbol owns id lookup for propose_*).
 */
import { z } from 'zod';
import { TOOL_LABELS } from './labels.js';
import type { ToolContext, ToolDefinition } from './registry.js';
import { TOOL_RESULT_ROW_CAP, toolResult } from './result.js';
import { withReadOnlyTx } from './shared/readOnly.js';

export const getWatchlistInput = z.object({}).strict();

export type GetWatchlistInput = z.infer<typeof getWatchlistInput>;

export type WatchlistRow = {
  symbol: string;
  name: string | null;
  market: string;
  exchange: string | null;
  note: string | null;
  price: number | null;
  currency: string;
  priceDate: string | null;
};

type WlQueryRow = {
  symbol: string;
  name: string | null;
  market: string;
  exchange: string | null;
  note: string | null;
  price: string | number | null;
  currency: string;
  price_date: string | null;
};

const EMPTY_MESSAGE = 'Your watchlist is empty.';

export async function getWatchlistHandler(
  _input: GetWatchlistInput,
  ctx: ToolContext,
): Promise<unknown> {
  return withReadOnlyTx(ctx.db, async (db) => {
    const result = await db.query(
      `
      SELECT
        s.symbol,
        s.name,
        s.market,
        s.exchange,
        w.note,
        sp.close AS price,
        s.currency,
        sp.price_date::text AS price_date
      FROM watchlist w
      INNER JOIN securities s ON s.id = w.security_id
      LEFT JOIN LATERAL (
        SELECT close, price_date
          FROM security_prices
         WHERE security_id = w.security_id
         ORDER BY price_date DESC
         LIMIT 1
      ) sp ON true
      WHERE w.user_id = $1
      ORDER BY s.symbol, s.market
      LIMIT $2
      `,
      [ctx.userId, TOOL_RESULT_ROW_CAP + 1],
    );

    const raw = result.rows as WlQueryRow[];
    const rows: WatchlistRow[] = raw.map((r) => ({
      symbol: String(r.symbol),
      name: r.name == null ? null : String(r.name),
      market: String(r.market),
      exchange: r.exchange == null ? null : String(r.exchange),
      note: r.note == null ? null : String(r.note),
      price: r.price == null ? null : Number(r.price),
      currency: String(r.currency),
      priceDate: r.price_date == null ? null : String(r.price_date),
    }));

    let asOf: string;
    const priced = rows
      .map((r) => r.priceDate)
      .filter((d): d is string => d != null);
    if (priced.length > 0) {
      asOf = priced.reduce((max, d) => (d > max ? d : max), priced[0]!);
    } else {
      const today = await db.query(`SELECT CURRENT_DATE::text AS as_of`);
      asOf = String((today.rows[0] as { as_of: string }).as_of);
    }

    const payload = toolResult(rows, { asOf });

    if (rows.length === 0) {
      return {
        ...payload,
        message: EMPTY_MESSAGE,
      };
    }

    return payload;
  });
}

export const getWatchlistTool: ToolDefinition<typeof getWatchlistInput> = {
  name: 'get_watchlist',
  label: TOOL_LABELS.get_watchlist,
  input: getWatchlistInput,
  handler: getWatchlistHandler,
};
