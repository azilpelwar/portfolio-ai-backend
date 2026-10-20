/**
 * Display-currency resolution for read tools.
 * Order: explicit tool input → ctx.displayCurrency → CAD (page 2).
 */
import type { DisplayCurrency } from '../../contract.js';
import type { ToolContext } from '../registry.js';

export const DEFAULT_DISPLAY_CURRENCY: DisplayCurrency = 'CAD';

/**
 * Resolve the currency a tool should convert amounts into.
 */
export function resolveDisplayCurrency(
  inputCurrency: string | undefined,
  ctx: Pick<ToolContext, 'displayCurrency'>,
): DisplayCurrency {
  if (inputCurrency === 'USD' || inputCurrency === 'CAD' || inputCurrency === 'INR') {
    return inputCurrency;
  }
  if (
    ctx.displayCurrency === 'USD' ||
    ctx.displayCurrency === 'CAD' ||
    ctx.displayCurrency === 'INR'
  ) {
    return ctx.displayCurrency;
  }
  return DEFAULT_DISPLAY_CURRENCY;
}
