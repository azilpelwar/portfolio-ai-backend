/**
 * What propose_save_memory is allowed to store.
 * Health, account numbers, and other people's details are refused
 * before a pending_actions row is inserted.
 */

export const MEMORY_MAX_CHARS = 200;
export const MEMORY_MAX_PER_USER = 30;

const ACCOUNT_NUMBER = /\d{6,}/;
const HEALTH =
  /\b(diabetes|cancer|diagnos(?:is|ed)|medication|prescription|pregnant|hiv|depression|anxiety|illness|disease|medical|symptom|hospital|disability|therapy|blood pressure)\b/i;
const OTHER_PERSON =
  /\b(wife|husband|spouse|partner|girlfriend|boyfriend|son|daughter|child|children|kids|mother|father|mom|dad|brother|sister)\b/i;

export const MEMORY_REFUSAL =
  "I can't save health information, account numbers, or other people's personal details.";

/** Null when the text may be proposed. Otherwise the refusal the model should repeat. */
export function memoryRefusal(text: string): string | null {
  if (ACCOUNT_NUMBER.test(text) || HEALTH.test(text) || OTHER_PERSON.test(text)) {
    return MEMORY_REFUSAL;
  }
  return null;
}
