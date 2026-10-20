/**
 * Chat API contract types published for frontend copy.
 * Shapes that are published here must match Notion page 3 exactly.
 *
 * M0 publishes: request body, error envelope, ActionType, M0 stream events
 * (text_delta + done with stopReason including max_tokens). Full stream
 * event set / ChartPayload land in M2–M3.
 *
 * Source of truth: Notion page 3 — API Contract.
 */
import { z } from 'zod';

/** Increasing integer on every streamed event. */
export const SeqSchema = z.number().int().nonnegative();

/**
 * pending_actions.action_type / pending_action.actionType (page 3, decided 2026-10-19).
 * Proposing tool name without the `propose_` prefix.
 */
export const ActionTypeSchema = z.enum([
  'add_to_watchlist',
  'remove_from_watchlist',
  'save_memory',
  'forget_memory',
]);
export type ActionType = z.infer<typeof ActionTypeSchema>;

/**
 * done.stopReason values (page 3, decided 2026-10-19, frontend #11):
 * `end_turn` | `max_tokens` | `content_filtered` | `error`.
 *
 * - `end_turn` — normal finish (Bedrock `end_turn` / `stop_sequence`; also when
 *   the tool limit was hit and the model answered with what it had).
 * - `max_tokens` — answer cut short; backend already streamed the cut-short note.
 * - `content_filtered` — Bedrock `content_filtered` / `guardrail_intervened`.
 * - `error` — turn ended after a stream `error` event.
 *
 * `tool_use` never appears in `done` (the agent loop continues). A client Stop
 * or dropped connection produces no `done` event.
 */
export const StopReasonSchema = z.enum([
  'end_turn',
  'max_tokens',
  'content_filtered',
  'error',
]);
export type StopReason = z.infer<typeof StopReasonSchema>;

export const TextDeltaEventSchema = z.object({
  type: z.literal('text_delta'),
  seq: SeqSchema,
  text: z.string(),
});
export type TextDeltaEvent = z.infer<typeof TextDeltaEventSchema>;

export const DoneEventSchema = z.object({
  type: z.literal('done'),
  seq: SeqSchema,
  stopReason: StopReasonSchema,
});
export type DoneEvent = z.infer<typeof DoneEventSchema>;

/** M0 stream events only; remaining page-3 event types land in M2/M3. */
export const StreamEventSchema = z.discriminatedUnion('type', [
  TextDeltaEventSchema,
  DoneEventSchema,
]);
export type StreamEvent = z.infer<typeof StreamEventSchema>;

export const DisplayCurrencySchema = z.enum(['USD', 'CAD', 'INR']);
export type DisplayCurrency = z.infer<typeof DisplayCurrencySchema>;

/**
 * POST /chat request body (page 3).
 * message is trimmed; empty/whitespace-only and length over 4000 → INVALID_INPUT
 * before streaming (page 5).
 */
export const ChatRequestSchema = z.object({
  conversationId: z.string().uuid().optional(),
  message: z.string().trim().min(1).max(4000),
  displayCurrency: DisplayCurrencySchema.optional(),
});
export type ChatRequest = z.infer<typeof ChatRequestSchema>;

/**
 * Known non-stream API error codes (page 3) for reference only.
 * Not enforced on `ApiErrorSchema.error.code` (that stays `z.string()`).
 * Narrowing the envelope to this union needs its own contract-change issue.
 * Stream event codes (`TURN_TIMEOUT`, `MODEL_ERROR`, …) are separate.
 */
export const ApiErrorCodeSchema = z.enum([
  'INVALID_INPUT',
  'UNAUTHORIZED',
  'CONVERSATION_NOT_FOUND',
  'USAGE_LIMIT',
  'CHAT_DISABLED',
  'ACTION_NOT_FOUND',
  'ACTION_EXPIRED',
  'ACTION_ALREADY_DECIDED',
  'UNKNOWN_SYMBOL',
  'AMBIGUOUS_SYMBOL',
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

/** Confirm/cancel outcome payload on POST /chat/confirm (page 3). */
export const ConfirmResultSchema = z.object({
  outcome: z.string(),
  summary: z.string(),
});
export type ConfirmResult = z.infer<typeof ConfirmResultSchema>;

/**
 * Non-stream error envelope (page 3).
 *
 * Optional fields (same pattern as `resetAt` for `USAGE_LIMIT`):
 * - `resetAt` — only for `USAGE_LIMIT`
 * - `decision` / `result` — only for `ACTION_ALREADY_DECIDED` (backend #26)
 *
 * Repeat decisions on POST /chat/confirm (page 3, decided 2026-10-19):
 * - Same decision again → **200** with the stored `{ status, result }` body
 *   (idempotent; no side effect runs twice).
 * - Opposite decision → **409** `ACTION_ALREADY_DECIDED` with `decision` and
 *   `result` (`result` is `null` when the original decision was `cancelled`).
 *
 * Handler implementation is M3; this file only publishes the types.
 */
export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    resetAt: z.string().optional(),
    decision: z.enum(['confirmed', 'cancelled']).optional(),
    result: ConfirmResultSchema.nullable().optional(),
  }),
  requestId: z.string(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

/** Chart kinds (page 3). `net_worth_vs_benchmark` is M10 — builder rejects it in M2. */
export const ChartKindSchema = z.enum([
  'net_worth',
  'holding_price',
  'holding_value',
  'allocation',
  'holdings_bar',
  'fx_rate',
  'net_worth_vs_benchmark',
]);
export type ChartKind = z.infer<typeof ChartKindSchema>;

export const ChartTypeSchema = z.enum(['line', 'bar', 'pie']);
export type ChartType = z.infer<typeof ChartTypeSchema>;

export const ChartRangeSchema = z.enum(['1W', '1M', '3M', '6M', '1Y']);
export type ChartRange = z.infer<typeof ChartRangeSchema>;

export const ChartGroupBySchema = z.enum([
  'currency',
  'sector',
  'account_type',
  'holding',
]);
export type ChartGroupBy = z.infer<typeof ChartGroupBySchema>;

export const ChartPointSchema = z.object({
  x: z.string(),
  y: z.number(),
  /** Benchmark % — only for `net_worth_vs_benchmark` (M10). */
  b: z.number().optional(),
});
export type ChartPoint = z.infer<typeof ChartPointSchema>;

/**
 * ChartPayload (page 3). Series usually has USD/CAD/INR keys; `holding_price`
 * and `fx_rate` have a single native/quote key (currency dropdown hidden).
 */
export const ChartPayloadSchema = z.object({
  chartId: z.string(),
  kind: ChartKindSchema,
  type: ChartTypeSchema,
  title: z.string(),
  range: ChartRangeSchema.nullable(),
  rangeOptions: z.array(ChartRangeSchema),
  params: z.object({
    symbol: z.string().optional(),
    groupBy: ChartGroupBySchema.optional(),
  }),
  defaultCurrency: DisplayCurrencySchema,
  series: z.record(z.string(), z.array(ChartPointSchema)),
  valueFormat: z.enum(['currency', 'percent']),
  asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  footnotes: z.array(z.string()),
});
export type ChartPayload = z.infer<typeof ChartPayloadSchema>;

/** GET /chart query (page 3). */
export const ChartQuerySchema = z
  .object({
    kind: ChartKindSchema,
    range: ChartRangeSchema.optional(),
    symbol: z.string().min(1).optional(),
    groupBy: ChartGroupBySchema.optional(),
  })
  .strict();
export type ChartQuery = z.infer<typeof ChartQuerySchema>;

/** GET /chart success body. */
export const ChartResponseSchema = z.object({
  chart: ChartPayloadSchema,
});
export type ChartResponse = z.infer<typeof ChartResponseSchema>;
