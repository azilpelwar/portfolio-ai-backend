/**
 * get_price_history — daily closes for a symbol over a range, downsampled
 * to ≤50 points for the model (keep first/last, sampled: true).
 */
import { z } from 'zod';
import { TOOL_LABELS } from './labels.js';
import type { ToolContext, ToolDefinition } from './registry.js';
import { toolResult } from './result.js';
import { downsampleSeries } from './shared/downsample.js';
import { todayUtc } from './shared/dates.js';
import { roundDisplay, toIsoDate } from './shared/footnotes.js';
import {
  HISTORY_RANGE_VALUES,
  startDateForRange,
  type HistoryRange,
} from './shared/range.js';
import { withReadOnlyTx } from './shared/readOnly.js';
import { resolveSymbol } from './shared/symbols.js';

export const getPriceHistoryInput = z
  .object({
    symbol: z.string().min(1),
    range: z.enum(HISTORY_RANGE_VALUES),
  })
  .strict();

export type GetPriceHistoryInput = z.infer<typeof getPriceHistoryInput>;

type PriceRow = {
  price_date: string | Date;
  close: string;
};

const EMPTY_MESSAGE = 'No price history found for this symbol in the requested range.';

async function handleGetPriceHistory(
  input: GetPriceHistoryInput,
  ctx: ToolContext,
): Promise<unknown> {
  return withReadOnlyTx(ctx.db, async (db) => {
    const resolved = await resolveSymbol(db, input.symbol);
    if (!resolved.ok) {
      return { error: resolved.error };
    }

    const today = todayUtc();
    const asOfAnchor = await db.query(
      `SELECT COALESCE(
         (SELECT MAX(price_date)::text FROM security_prices WHERE security_id = $1),
         $2::text
       ) AS d`,
      [resolved.security.securityId, today],
    );
    const asOf = String(
      (asOfAnchor.rows[0] as { d: string } | undefined)?.d ?? today,
    );

    const range = input.range as HistoryRange;
    const startDate = startDateForRange(range, asOf);

    const result = await db.query(
      `SELECT price_date, close
         FROM security_prices
        WHERE security_id = $1
          AND price_date >= $2::date
          AND price_date <= $3::date
        ORDER BY price_date ASC`,
      [resolved.security.securityId, startDate, asOf],
    );

    const raw = (result.rows as PriceRow[]).map((row) => ({
      date: toIsoDate(row.price_date) ?? String(row.price_date),
      close: roundDisplay(row.close),
    }));

    if (raw.length === 0) {
      return {
        ...toolResult([], { asOf }),
        symbol: resolved.security.symbol,
        market: resolved.security.market,
        currency: resolved.security.currency,
        range,
        message: EMPTY_MESSAGE,
      };
    }

    const { points, sampled } = downsampleSeries(raw);
    return {
      ...toolResult(points, { asOf }),
      symbol: resolved.security.symbol,
      market: resolved.security.market,
      currency: resolved.security.currency,
      range,
      ...(sampled ? { sampled: true as const } : {}),
    };
  });
}

export const getPriceHistoryTool: ToolDefinition<typeof getPriceHistoryInput> = {
  name: 'get_price_history',
  label: TOOL_LABELS.get_price_history,
  input: getPriceHistoryInput,
  handler: handleGetPriceHistory,
};
