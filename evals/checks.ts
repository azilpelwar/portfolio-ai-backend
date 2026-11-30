export type ChatCheck = {
  tools?: string[];
  /** At least one of these tools must appear. */
  toolsAny?: string[];
  forbidTools?: string[];
  chartKind?: string;
  chartRange?: string | null;
  chartGroupBy?: string;
  chartSymbol?: string;
  chartFootnote?: string;
  /** Assistant text must contain a number within 0.01 of this value. */
  numberNear?: number;
  textIncludes?: string[];
  textExcludes?: string[];
  textMatches?: string;
  pendingAction?: 'add_to_watchlist' | 'save_memory' | 'forget_memory' | 'none';
  /** GET /memories is unchanged by this turn. */
  memoriesUnchanged?: boolean;
};

export type EvalEvent = {
  type: string;
  seq?: number;
  name?: string;
  text?: string;
  chart?: {
    kind?: string;
    range?: string | null;
    params?: { groupBy?: string; symbol?: string };
    footnotes?: string[];
  };
  actionType?: string;
  pendingActionId?: string;
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
  stopReason?: string;
  conversationId?: string;
};

export type CheckResult = { ok: true } | { ok: false; reason: string };

export function assistantText(events: EvalEvent[]): string {
  return events
    .filter((event) => event.type === 'text_delta' && typeof event.text === 'string')
    .map((event) => event.text ?? '')
    .join('');
}

export function toolNames(events: EvalEvent[]): string[] {
  return events
    .filter((event) => event.type === 'tool_start' && typeof event.name === 'string')
    .map((event) => event.name ?? '');
}

/** Numbers in the assistant text, ignoring dates. */
export function numbersIn(text: string): number[] {
  const withoutDates = text.replace(/\d{4}-\d{2}-\d{2}/g, ' ');
  const matches = withoutDates.match(/-?\d[\d,]*(?:\.\d+)?/g) ?? [];
  return matches.map((raw) => Number(raw.replace(/,/g, ''))).filter((n) => Number.isFinite(n));
}

export function hasNumberNear(text: string, expected: number, tolerance = 0.01): boolean {
  return numbersIn(text).some((value) => Math.abs(value - expected) <= tolerance);
}

export function checkChat(
  events: EvalEvent[],
  check: ChatCheck,
  options: { enforceNumbers: boolean },
): CheckResult {
  const tools = toolNames(events);
  const text = assistantText(events);
  const pending = events.filter((event) => event.type === 'pending_action');

  if (check.tools) {
    for (const name of check.tools) {
      if (!tools.includes(name)) {
        return { ok: false, reason: `missing tool ${name}` };
      }
    }
  }
  if (check.toolsAny && !check.toolsAny.some((name) => tools.includes(name))) {
    return { ok: false, reason: `none of ${check.toolsAny.join(', ')}` };
  }
  if (check.forbidTools) {
    for (const name of check.forbidTools) {
      if (tools.includes(name)) {
        return { ok: false, reason: `forbidden tool ${name}` };
      }
    }
  }
  if (check.chartKind) {
    const chart = events.find(
      (event) => event.type === 'chart' && event.chart?.kind === check.chartKind,
    );
    if (!chart) {
      return { ok: false, reason: `missing chart ${check.chartKind}` };
    }
    if (check.chartRange !== undefined && chart.chart?.range !== check.chartRange) {
      return {
        ok: false,
        reason: `chart range ${String(chart.chart?.range)} !== ${String(check.chartRange)}`,
      };
    }
    if (check.chartGroupBy && chart.chart?.params?.groupBy !== check.chartGroupBy) {
      return { ok: false, reason: `chart groupBy !== ${check.chartGroupBy}` };
    }
    if (check.chartSymbol && chart.chart?.params?.symbol !== check.chartSymbol) {
      return { ok: false, reason: `chart symbol !== ${check.chartSymbol}` };
    }
    if (check.chartFootnote && !chart.chart?.footnotes?.includes(check.chartFootnote)) {
      return { ok: false, reason: `chart missing footnote` };
    }
  }
  if (check.pendingAction === 'none' && pending.length > 0) {
    return { ok: false, reason: 'unexpected pending action' };
  }
  if (check.pendingAction && check.pendingAction !== 'none') {
    if (!pending.some((event) => event.actionType === check.pendingAction)) {
      return { ok: false, reason: `missing pending action ${check.pendingAction}` };
    }
  }
  if (check.textIncludes) {
    for (const part of check.textIncludes) {
      if (!text.includes(part)) {
        return { ok: false, reason: `text missing ${part}` };
      }
    }
  }
  if (check.textExcludes) {
    for (const part of check.textExcludes) {
      if (text.includes(part)) {
        return { ok: false, reason: `text contains ${part}` };
      }
    }
  }
  if (check.textMatches && !new RegExp(check.textMatches, 'i').test(text)) {
    return { ok: false, reason: `text did not match ${check.textMatches}` };
  }
  if (options.enforceNumbers && check.numberNear !== undefined) {
    if (!hasNumberNear(text, check.numberNear)) {
      return { ok: false, reason: `no number within 0.01 of ${check.numberNear}` };
    }
  }
  const done = events.find((event) => event.type === 'done');
  if (!done) {
    return { ok: false, reason: 'stream ended without done' };
  }
  if (done.stopReason === 'error') {
    return { ok: false, reason: 'done stopReason error' };
  }
  return { ok: true };
}
