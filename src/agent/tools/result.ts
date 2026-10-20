/**
 * Shared tool result helper. Every tool that returns tabular data goes through
 * this so `asOf`, optional `currency`, and the 50-row cap live in one place.
 */

export const TOOL_RESULT_ROW_CAP = 50;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export type ToolResultOptions = {
  /** ISO calendar date (YYYY-MM-DD) of the newest data used. */
  asOf: string;
  /**
   * Display / amount currency. Required whenever the result contains monetary
   * amounts; omit only for non-amount payloads (e.g. raw FX pair lists that
   * carry per-row currencies instead).
   */
  currency?: string;
};

export type ToolResultPayload<Row> = {
  rows: Row[];
  asOf: string;
  truncated?: true;
  currency?: string;
};

/**
 * Build a tool result payload. Caps `rows` at {@link TOOL_RESULT_ROW_CAP} and
 * sets `truncated: true` when rows were cut. Throws if `asOf` is missing or
 * not an ISO date (YYYY-MM-DD) — callers must never omit it.
 */
export function toolResult<Row>(
  rows: readonly Row[],
  options: ToolResultOptions,
): ToolResultPayload<Row> {
  const { asOf, currency } = options;
  if (typeof asOf !== 'string' || !ISO_DATE_RE.test(asOf)) {
    throw new Error(
      `toolResult requires asOf as an ISO date (YYYY-MM-DD); got ${JSON.stringify(asOf)}`,
    );
  }

  const truncated = rows.length > TOOL_RESULT_ROW_CAP;
  const capped = truncated ? rows.slice(0, TOOL_RESULT_ROW_CAP) : [...rows];

  const payload: ToolResultPayload<Row> = {
    rows: capped,
    asOf,
  };

  if (currency !== undefined) {
    payload.currency = currency;
  }
  if (truncated) {
    payload.truncated = true;
  }

  return payload;
}
