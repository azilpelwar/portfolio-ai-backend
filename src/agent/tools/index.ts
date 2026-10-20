export {
  assertStrictToolInput,
  clearTools,
  listTools,
  registerTool,
  runTool,
  toBedrockToolSpecs,
  TOOL_FAILED_MESSAGE,
  TOOL_HANDLER_TIMEOUT_MS,
  type BedrockToolSpec,
  type RunToolOptions,
  type ToolContext,
  type ToolDb,
  type ToolDefinition,
  type ToolErrorCode,
  type ToolErrorResult,
} from './registry.js';
export {
  TOOL_RESULT_ROW_CAP,
  toolResult,
  type ToolResultOptions,
  type ToolResultPayload,
} from './result.js';
export {
  labelFor,
  PROPOSE_TOOL_LABEL,
  TOOL_LABELS,
  type ToolName,
} from './labels.js';
export {
  convertAmountSql,
  DEFAULT_DISPLAY_CURRENCY,
  DEFAULT_STATEMENT_TIMEOUT_MS,
  downsampleSeries,
  FOOTNOTE_COST_BASIS_UNAVAILABLE,
  FOOTNOTE_NET_WORTH_SHARE_COUNTS,
  FX_LOOKBACK_DAYS,
  fxRateSql,
  HISTORY_RANGE_VALUES,
  NET_WORTH_SHARE_COUNT_CUTOFF,
  normalizeSymbolInput,
  resolveDisplayCurrency,
  resolveSymbol,
  retryAsForSecurity,
  roundDisplay,
  roundDisplayOrNull,
  withReadOnlyTx,
  SERIES_POINT_CAP,
  startDateForRange,
  toIsoDate,
  type DownsampleResult,
  type HistoryRange,
  type ResolvedSecurity,
  type SymbolResolveError,
  type SymbolResolveOk,
  type SymbolResolveOption,
  type SymbolResolveResult,
} from './shared/index.js';
export {
  READ_TOOL_NAMES,
  registerReadTools,
} from './registerReadTools.js';

import { registerReadTools } from './registerReadTools.js';

// Production load path: register #33 read tools when the tools package is imported.
registerReadTools();
