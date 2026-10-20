/**
 * get_fx_rates — rows from fx_rates with optional base/quote/range filters.
 */
import { z } from 'zod';
import { DisplayCurrencySchema } from '../contract.js';
import { TOOL_LABELS } from './labels.js';
import type { ToolContext, ToolDefinition } from './registry.js';
import { toolResult } from './result.js';
import { todayUtc } from './shared/dates.js';
import { roundDisplay, toIsoDate } from './shared/footnotes.js';
import {
  HISTORY_RANGE_VALUES,
  startDateForRange,
  type HistoryRange,
} from './shared/range.js';
import { withReadOnlyTx } from './shared/readOnly.js';

export const getFxRatesInput = z
  .object({
    base: DisplayCurrencySchema.optional(),
    quote: DisplayCurrencySchema.optional(),
    range: z.enum(HISTORY_RANGE_VALUES).optional(),
  })
  .strict();

export type GetFxRatesInput = z.infer<typeof getFxRatesInput>;

type FxRow = {
  base: string;
  quote: string;
  rate_date: string | Date;
  rate: string;
};

const EMPTY_MESSAGE = 'No FX rates found for the requested filters.';

async function handleGetFxRates(
  input: GetFxRatesInput,
  ctx: ToolContext,
): Promise<unknown> {
  return withReadOnlyTx(ctx.db, async (db) => {
    const today = todayUtc();
    const asOfAnchor = await db.query(
      `SELECT COALESCE(
         (SELECT MAX(rate_date)::text FROM fx_rates),
         $1::text
       ) AS d`,
      [today],
    );
    const asOf = String(
      (asOfAnchor.rows[0] as { d: string } | undefined)?.d ?? today,
    );

    const params: unknown[] = [];
    const filters: string[] = [];

    if (input.base !== undefined) {
      params.push(input.base);
      filters.push(`base = $${params.length}`);
    }
    if (input.quote !== undefined) {
      params.push(input.quote);
      filters.push(`quote = $${params.length}`);
    }
    if (input.range !== undefined) {
      const startDate = startDateForRange(input.range as HistoryRange, asOf);
      params.push(startDate);
      filters.push(`rate_date >= $${params.length}::date`);
      params.push(asOf);
      filters.push(`rate_date <= $${params.length}::date`);
    }

    const where =
      filters.length > 0 ? `WHERE ${filters.join(' AND ')}` : '';

    const result = await db.query(
      `SELECT base, quote, rate_date, rate
         FROM fx_rates
         ${where}
        ORDER BY rate_date DESC, base, quote`,
      params,
    );

    const rows = (result.rows as FxRow[]).map((row) => ({
      base: row.base,
      quote: row.quote,
      date: toIsoDate(row.rate_date) ?? String(row.rate_date),
      rate: Number(row.rate),
      rateDisplay: roundDisplay(row.rate),
    }));

    if (rows.length === 0) {
      return {
        ...toolResult([], { asOf }),
        message: EMPTY_MESSAGE,
      };
    }

    // Newest asOf among *returned* rows when filtered (N2) — not the global max.
    let rowAsOf = rows[0]!.date;
    for (const row of rows) {
      if (row.date > rowAsOf) {
        rowAsOf = row.date;
      }
    }

    return toolResult(rows, { asOf: rowAsOf });
  });
}

export const getFxRatesTool: ToolDefinition<typeof getFxRatesInput> = {
  name: 'get_fx_rates',
  label: TOOL_LABELS.get_fx_rates,
  input: getFxRatesInput,
  handler: handleGetFxRates,
};
