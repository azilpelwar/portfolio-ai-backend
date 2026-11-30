/**
 * SQL FX helpers for agent tools. All conversion happens in Postgres via
 * `fx_rates` — never in application code.
 *
 * Rules (page 5):
 * - same currency → 1 with no lookup
 * - else latest rate with rate_date <= on_date and age ≤ 5 days
 * - try direct pair, then inverse (1/rate), then cross through USD
 * - beyond 5 days → NULL (caller drops the point and adds a footnote)
 * - keep numeric in SQL; round only at display
 */

/** Max lookback age (inclusive) for an FX rate on a valuation date. */
export const FX_LOOKBACK_DAYS = 5;

/**
 * SQL expression: FX rate from `fromExpr` to `toExpr` on `onDateExpr`.
 * Each argument is a SQL expression (column, parameter, or literal).
 * Returns NULL when no usable rate exists within {@link FX_LOOKBACK_DAYS}.
 */
export function fxRateSql(
  fromExpr: string,
  toExpr: string,
  onDateExpr: string,
): string {
  const from = `(${fromExpr})`;
  const to = `(${toExpr})`;
  const onDate = `(${onDateExpr})::date`;
  const maxAge = String(FX_LOOKBACK_DAYS);

  // Direct: base=from, quote=to
  const direct = `
    (SELECT r.rate
       FROM fx_rates r
      WHERE r.base = ${from}
        AND r.quote = ${to}
        AND r.rate_date <= ${onDate}
        AND (${onDate} - r.rate_date) <= ${maxAge}
      ORDER BY r.rate_date DESC
      LIMIT 1)`;

  // Inverse: base=to, quote=from → 1/rate
  const inverse = `
    (SELECT (1::numeric / r.rate)
       FROM fx_rates r
      WHERE r.base = ${to}
        AND r.quote = ${from}
        AND r.rate_date <= ${onDate}
        AND (${onDate} - r.rate_date) <= ${maxAge}
      ORDER BY r.rate_date DESC
      LIMIT 1)`;

  // Cross via USD: (USD→to) / (USD→from), each leg within the lookback window.
  const usdToTarget = `
    (SELECT r.rate
       FROM fx_rates r
      WHERE r.base = 'USD'
        AND r.quote = ${to}
        AND r.rate_date <= ${onDate}
        AND (${onDate} - r.rate_date) <= ${maxAge}
      ORDER BY r.rate_date DESC
      LIMIT 1)`;

  const usdToSource = `
    (SELECT r.rate
       FROM fx_rates r
      WHERE r.base = 'USD'
        AND r.quote = ${from}
        AND r.rate_date <= ${onDate}
        AND (${onDate} - r.rate_date) <= ${maxAge}
      ORDER BY r.rate_date DESC
      LIMIT 1)`;

  const cross = `
    (SELECT CASE
       WHEN ${from} = 'USD' THEN ${usdToTarget}
       WHEN ${to} = 'USD' THEN (1::numeric / NULLIF(${usdToSource}, 0))
       ELSE (${usdToTarget}) / NULLIF(${usdToSource}, 0)
     END)`;

  return `(
    CASE
      WHEN ${from} IS NULL OR ${to} IS NULL OR ${onDate} IS NULL THEN NULL
      WHEN ${from} = ${to} THEN 1::numeric
      ELSE COALESCE(${direct}, ${inverse}, ${cross})
    END
  )`;
}

/**
 * SQL expression: `amountExpr * fxRate(from, to, onDate)`.
 * NULL when the rate is missing (caller should drop / footnote).
 */
export function convertAmountSql(
  amountExpr: string,
  fromExpr: string,
  toExpr: string,
  onDateExpr: string,
): string {
  return `((${amountExpr}) * ${fxRateSql(fromExpr, toExpr, onDateExpr)})`;
}
