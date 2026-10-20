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

/** Non-stream error envelope (page 3). */
export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    resetAt: z.string().optional(),
  }),
  requestId: z.string(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;
