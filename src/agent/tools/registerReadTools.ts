/**
 * Register Phase-1 read tools (#33) on the shared registry.
 * Safe to call more than once (skips names already present).
 */
import { getFxRatesTool } from './get_fx_rates.js';
import { getHoldingsTool } from './get_holdings.js';
import { getNetWorthHistoryTool } from './get_net_worth_history.js';
import { getPortfolioSummaryTool } from './get_portfolio_summary.js';
import { getPriceHistoryTool } from './get_price_history.js';
import { listTools, registerTool } from './registry.js';

/** Names of the five #33 read tools. */
export const READ_TOOL_NAMES = [
  getPortfolioSummaryTool.name,
  getHoldingsTool.name,
  getPriceHistoryTool.name,
  getNetWorthHistoryTool.name,
  getFxRatesTool.name,
] as const;

/**
 * Ensure all #33 read tools are registered. Idempotent for test re-entry
 * after `clearTools()`.
 */
export function registerReadTools(): void {
  const existing = new Set(listTools().map((t) => t.name));
  if (!existing.has(getPortfolioSummaryTool.name)) {
    registerTool(getPortfolioSummaryTool);
  }
  if (!existing.has(getHoldingsTool.name)) {
    registerTool(getHoldingsTool);
  }
  if (!existing.has(getPriceHistoryTool.name)) {
    registerTool(getPriceHistoryTool);
  }
  if (!existing.has(getNetWorthHistoryTool.name)) {
    registerTool(getNetWorthHistoryTool);
  }
  if (!existing.has(getFxRatesTool.name)) {
    registerTool(getFxRatesTool);
  }
}
