/**
 * SQL FX helpers for the legacy JS models.
 *
 * JS port of src/agent/tools/shared/fx.ts so the dashboard and the AI agent
 * convert with the same rules and the same source of truth (`fx_rates`,
 * written nightly by jobs/market-data). Keep the two files in step.
 *
 * Rules:
 * - same currency -> 1 with no lookup
 * - else latest rate with rate_date <= on_date and age <= 5 days
 * - try direct pair, then inverse (1/rate), then cross through USD
 * - beyond 5 days -> NULL (caller excludes the row and reports it)
 */

const FX_LOOKBACK_DAYS = 5;

/** Display currencies the summary endpoints accept (matches the agent). */
const DISPLAY_CURRENCIES = ['USD', 'CAD', 'INR'];
const DEFAULT_DISPLAY_CURRENCY = 'CAD';

/**
 * SQL expression: FX rate from `fromExpr` to `toExpr` on `onDateExpr`.
 * Each argument is a SQL expression (column, parameter, or literal).
 */
function fxRateSql(fromExpr, toExpr, onDateExpr) {
    const from = `(${fromExpr})`;
    const to = `(${toExpr})`;
    const onDate = `(${onDateExpr})::date`;
    const maxAge = String(FX_LOOKBACK_DAYS);

    const latest = (base, quote, select) => `
    (SELECT ${select}
       FROM fx_rates r
      WHERE r.base = ${base}
        AND r.quote = ${quote}
        AND r.rate_date <= ${onDate}
        AND (${onDate} - r.rate_date) <= ${maxAge}
      ORDER BY r.rate_date DESC
      LIMIT 1)`;

    const direct = latest(from, to, 'r.rate');
    const inverse = latest(to, from, '(1::numeric / r.rate)');
    const usdToTarget = latest(`'USD'`, to, 'r.rate');
    const usdToSource = latest(`'USD'`, from, 'r.rate');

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
 * Normalise a requested display currency. Returns null for an unsupported value.
 */
function parseDisplayCurrency(value) {
    if (value == null || value === '') {
        return DEFAULT_DISPLAY_CURRENCY;
    }
    const currency = String(value).trim().toUpperCase();
    return DISPLAY_CURRENCIES.indexOf(currency) === -1 ? null : currency;
}

module.exports = {
    FX_LOOKBACK_DAYS,
    DISPLAY_CURRENCIES,
    DEFAULT_DISPLAY_CURRENCY,
    fxRateSql,
    parseDisplayCurrency
};
