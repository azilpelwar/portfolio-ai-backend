/**
 * Model prices for cost tracking (page 2). USD per million tokens.
 * Sonnet 4.6 input 3 / output 15; Haiku 4.5 input 1 / output 5.
 */
export const DEFAULT_CHAT_MODEL_ID = 'us.anthropic.claude-sonnet-4-6';

export const HAIKU_MODEL_ID =
  'us.anthropic.claude-haiku-4-5-20251001-v1:0';

export const MODEL_PRICES = {
  [DEFAULT_CHAT_MODEL_ID]: { inputPerMillion: 3, outputPerMillion: 15 },
  [HAIKU_MODEL_ID]: { inputPerMillion: 1, outputPerMillion: 5 },
} as const;

export type PricedModelId = keyof typeof MODEL_PRICES;

export const MAX_OUTPUT_TOKENS = 2048;
export const TEMPERATURE = 0.2;

/** Max tool invocations in one user turn. The 9th is a TOOL_LIMIT tool error. */
export const MAX_TOOL_CALLS = 8;

export const TURN_TIMEOUT_MS = 90_000;
export const HEARTBEAT_MS = 15_000;
export const THROTTLE_RETRY_MS = 1_000;

export const USER_DAILY_CAP_USD = 0.5;
export const USER_MONTHLY_CAP_USD = 5;
export const GLOBAL_DAILY_CAP_USD = 5;

/** Max chat messages one user can send in a rolling minute (burst guard). */
export const USER_MESSAGES_PER_MINUTE = 6;

/** Per-minute limit; CHAT_MESSAGES_PER_MINUTE overrides it (tests raise it). */
export function userMessagesPerMinute(): number {
  const n = Number(process.env.CHAT_MESSAGES_PER_MINUTE);
  return Number.isFinite(n) && n > 0 ? n : USER_MESSAGES_PER_MINUTE;
}

export const HISTORY_LIMIT = 20;

export function chatModelId(): string {
  const fromEnv = process.env.CHAT_MODEL_ID?.trim();
  return fromEnv && fromEnv.length > 0 ? fromEnv : DEFAULT_CHAT_MODEL_ID;
}

export function pricesForModel(modelId: string): {
  inputPerMillion: number;
  outputPerMillion: number;
} {
  if (modelId === HAIKU_MODEL_ID || modelId.toLowerCase().includes('haiku')) {
    return MODEL_PRICES[HAIKU_MODEL_ID];
  }
  return MODEL_PRICES[DEFAULT_CHAT_MODEL_ID];
}

/** Round to 6 decimal places to match messages.cost_usd numeric(10,6). */
export function costUsd(
  modelId: string,
  inputTokens: number,
  outputTokens: number,
): number {
  const prices = pricesForModel(modelId);
  const raw =
    (inputTokens * prices.inputPerMillion +
      outputTokens * prices.outputPerMillion) /
    1_000_000;
  return Math.round(raw * 1_000_000) / 1_000_000;
}
