/**
 * Chat stream event contract (M0 subset).
 * Full page-3 shapes land in later milestones; keep these two exact.
 *
 * Source of truth: Notion page 3 — API Contract.
 */
import { z } from 'zod';

/** Increasing integer on every streamed event. */
export const SeqSchema = z.number().int().nonnegative();

export const TextDeltaEventSchema = z.object({
  type: z.literal('text_delta'),
  seq: SeqSchema,
  text: z.string(),
});
export type TextDeltaEvent = z.infer<typeof TextDeltaEventSchema>;

export const DoneEventSchema = z.object({
  type: z.literal('done'),
  seq: SeqSchema,
  stopReason: z.string(),
});
export type DoneEvent = z.infer<typeof DoneEventSchema>;

/** M0 stream events only. */
export const StreamEventSchema = z.discriminatedUnion('type', [
  TextDeltaEventSchema,
  DoneEventSchema,
]);
export type StreamEvent = z.infer<typeof StreamEventSchema>;

export const DisplayCurrencySchema = z.enum(['USD', 'CAD', 'INR']);
export type DisplayCurrency = z.infer<typeof DisplayCurrencySchema>;

/** POST /chat request body (page 3). */
export const ChatRequestSchema = z.object({
  conversationId: z.string().uuid().optional(),
  message: z.string().min(1).max(4000),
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
