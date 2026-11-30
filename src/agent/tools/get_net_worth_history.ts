/**
 * get_net_worth_history — port of analytics.getNetWorthHistory to TypeScript
 * with per-day FX via the shared 5-day fx_rates helper. JS model is untouched.
 */
import { z } from 'zod';
import { DisplayCurrencySchema } from '../contract.js';
import { TOOL_LABELS } from './labels.js';
import type { ToolContext, ToolDefinition } from './registry.js';
import { toolResult } from './result.js';
import { resolveDisplayCurrency } from './shared/currency.js';
import { todayUtc } from './shared/dates.js';
import { downsampleSeries } from './shared/downsample.js';
import { collapseFxDropFootnotes } from '../charts/footnotes.js';
import {
  FOOTNOTE_NET_WORTH_SHARE_COUNTS,
  NET_WORTH_SHARE_COUNT_CUTOFF,
  roundDisplay,
  toIsoDate,
} from './shared/footnotes.js';
import { fxRateSql } from './shared/fx.js';
import {
  HISTORY_RANGE_VALUES,
  startDateForRange,
  type HistoryRange,
} from './shared/range.js';
import { withReadOnlyTx } from './shared/readOnly.js';

export const getNetWorthHistoryInput = z
  .object({
    range: z.enum(HISTORY_RANGE_VALUES),
    currency: DisplayCurrencySchema.optional(),
  })
  .strict();

export type GetNetWorthHistoryInput = z.infer<typeof getNetWorthHistoryInput>;

type NetWorthSqlRow = {
  date: string | Date;
  value: string | null;
  estimated: boolean | string;
  missing_fx: string | number;
};

const EMPTY_MESSAGE = 'No net worth history found for this account.';

/**
 * Core SQL port of analytics.getNetWorthHistory, with FX via fxRateSql
 * (same-currency=1, ≤5-day lookback, else NULL → dropped).
 */
export function buildNetWorthHistorySql(): string {
  // Rate from holding currency → target on day d (NULL when unavailable).
  // Cast $3: Postgres cannot infer types inside the CASE/subquery tree.
  const rateToTarget = fxRateSql('m.currency', '$3::text', 'm.d');

  return `
WITH held AS (
  SELECT h.id, h.shares, h.currency, h.security_id
  FROM holdings h
  JOIN securities s ON s.id = h.security_id
  WHERE h.user_id = $1 AND h.shares > 0 AND s.is_active AND s.currency = h.currency
),
days AS (
  SELECT DISTINCT sp.price_date AS d
  FROM security_prices sp
  WHERE sp.security_id IN (SELECT security_id FROM held)
    AND sp.price_date >= $2::date
),
est AS (
  SELECT days.d, held.currency, SUM(held.shares * px.close) AS value
  FROM days
  CROSS JOIN held
  JOIN LATERAL (
    SELECT p.close FROM security_prices p
    WHERE p.security_id = held.security_id AND p.price_date <= days.d
    ORDER BY p.price_date DESC LIMIT 1
  ) px ON true
  GROUP BY days.d, held.currency
),
snap AS (
  SELECT snapshot_date AS d, currency, market_value AS value
  FROM portfolio_snapshots
  WHERE user_id = $1 AND snapshot_date >= $2::date
),
merged AS (
  SELECT d, currency, value, true AS estimated FROM est
  WHERE d NOT IN (SELECT d FROM snap)
  UNION ALL
  SELECT d, currency, value, false FROM snap
),
converted AS (
  SELECT m.d, m.estimated, m.currency, m.value,
         ${rateToTarget} AS fx_rate
  FROM merged m
)
SELECT d AS date,
       SUM(value * fx_rate) AS value,
       bool_or(estimated) AS estimated,
       count(*) FILTER (WHERE fx_rate IS NULL) AS missing_fx
FROM converted
GROUP BY d
ORDER BY d
`;
}

async function handleGetNetWorthHistory(
  input: GetNetWorthHistoryInput,
  ctx: ToolContext,
): Promise<unknown> {
  const currency = resolveDisplayCurrency(input.currency, ctx);

  return withReadOnlyTx(ctx.db, async (db) => {
    const today = todayUtc();
    const asOfAnchor = await db.query(
      `SELECT COALESCE(
         (SELECT MAX(sp.price_date)::text
            FROM security_prices sp
            JOIN holdings h ON h.security_id = sp.security_id
           WHERE h.user_id = $1 AND h.shares > 0),
         (SELECT MAX(snapshot_date)::text
            FROM portfolio_snapshots WHERE user_id = $1),
         $2::text
       ) AS d`,
      [ctx.userId, today],
    );
    const asOf = String(
      (asOfAnchor.rows[0] as { d: string } | undefined)?.d ?? today,
    );

    const range = input.range as HistoryRange;
    const startDate = startDateForRange(range, asOf);

    const result = await db.query(buildNetWorthHistorySql(), [
      ctx.userId,
      startDate,
      currency,
    ]);

    const footnotes: string[] = [];
    const droppedFxDates: string[] = [];
    const points: Array<{ date: string; value: number; estimated: boolean }> =
      [];

    for (const row of result.rows as NetWorthSqlRow[]) {
      const date = toIsoDate(row.date);
      if (!date) continue;
      const missingFx = Number(row.missing_fx) || 0;
      if (missingFx > 0 || row.value == null) {
        droppedFxDates.push(date);
        continue;
      }
      const value = Number(row.value);
      if (!Number.isFinite(value)) {
        continue;
      }
      const estimated =
        row.estimated === true ||
        row.estimated === 't' ||
        row.estimated === 'true';
      points.push({ date, value: roundDisplay(value), estimated });
    }

    const collapsed = collapseFxDropFootnotes(droppedFxDates);
    if (collapsed) {
      footnotes.push(collapsed);
    }

    if (
      points.some((p) => p.date < NET_WORTH_SHARE_COUNT_CUTOFF) ||
      startDate < NET_WORTH_SHARE_COUNT_CUTOFF
    ) {
      footnotes.push(FOOTNOTE_NET_WORTH_SHARE_COUNTS);
    }

    if (points.length === 0) {
      return {
        ...toolResult([], { asOf, currency }),
        range,
        message: EMPTY_MESSAGE,
        ...(footnotes.length > 0 ? { footnotes } : {}),
      };
    }

    const { points: sampledPoints, sampled } = downsampleSeries(points);
    return {
      ...toolResult(sampledPoints, { asOf, currency }),
      range,
      ...(sampled ? { sampled: true as const } : {}),
      ...(footnotes.length > 0 ? { footnotes: [...new Set(footnotes)] } : {}),
    };
  });
}

export const getNetWorthHistoryTool: ToolDefinition<
  typeof getNetWorthHistoryInput
> = {
  name: 'get_net_worth_history',
  label: TOOL_LABELS.get_net_worth_history,
  input: getNetWorthHistoryInput,
  handler: handleGetNetWorthHistory,
};
