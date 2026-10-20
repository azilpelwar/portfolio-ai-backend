/**
 * Page-3 tool trace labels (fixed strings for the UI progress line).
 * Source of truth: Notion page 3 — API Contract.
 *
 * Real tools register in sibling M2 issues (#33–#35); this map is the
 * authoritative label list every tool must use verbatim.
 */

export const TOOL_LABELS = {
  get_portfolio_summary: 'Summarizing your portfolio',
  get_holdings: 'Reading your holdings',
  get_price_history: 'Fetching price history',
  get_net_worth_history: 'Loading net worth history',
  get_fx_rates: 'Checking exchange rates',
  get_transactions: 'Reading transactions',
  get_watchlist: 'Reading your watchlist',
  propose_add_to_watchlist: 'Preparing a change for you to confirm',
  propose_remove_from_watchlist: 'Preparing a change for you to confirm',
  propose_save_memory: 'Preparing a change for you to confirm',
  propose_forget_memory: 'Preparing a change for you to confirm',
  render_chart: 'Drawing a chart',
} as const;

export type ToolName = keyof typeof TOOL_LABELS;

/** Shared label for every `propose_*` tool (page 3). */
export const PROPOSE_TOOL_LABEL = 'Preparing a change for you to confirm' as const;

export function labelFor(toolName: ToolName): string {
  return TOOL_LABELS[toolName];
}
