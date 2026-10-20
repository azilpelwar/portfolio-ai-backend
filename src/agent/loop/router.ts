/**
 * Haiku/Sonnet router (page 2, M9). Off unless ROUTER_ENABLED=true.
 * Haiku is the default. Sonnet is used for harder turns.
 */
import { chatModelId, DEFAULT_CHAT_MODEL_ID, HAIKU_MODEL_ID } from './cost.js';

const ESCALATE_WORD = /\b(why|compare|explain|impact|trend)\b/i;
const SYMBOL = /\b[A-Z]{2,5}(?:\.[A-Z]{1,5})?\b/g;
const RANGE =
  /\b(1W|1M|3M|6M|1Y)\b|\b(last|this)\s+(week|month|year)\b|\b\d{4}-\d{2}-\d{2}\b/i;
const CURRENCY = /\b(USD|CAD|INR)\b|₹|\$/;

export function routerEnabled(): boolean {
  const raw = process.env.ROUTER_ENABLED?.trim().toLowerCase();
  return raw === 'true' || raw === '1';
}

export function sonnetModelId(): string {
  const configured = chatModelId();
  if (configured.toLowerCase().includes('haiku')) return DEFAULT_CHAT_MODEL_ID;
  return configured;
}

export function shouldEscalateMessage(message: string): boolean {
  if (ESCALATE_WORD.test(message)) return true;
  const symbols = message.match(SYMBOL) ?? [];
  if (new Set(symbols).size >= 2) return true;
  if (RANGE.test(message) && CURRENCY.test(message)) return true;
  return false;
}

export function selectChatModel(args: {
  enabled: boolean;
  message: string;
  previousEscalated: boolean;
}): string {
  if (!args.enabled) return chatModelId();
  if (args.previousEscalated || shouldEscalateMessage(args.message)) {
    return sonnetModelId();
  }
  return HAIKU_MODEL_ID;
}

export function isHaikuModel(modelId: string): boolean {
  return modelId.toLowerCase().includes('haiku');
}
