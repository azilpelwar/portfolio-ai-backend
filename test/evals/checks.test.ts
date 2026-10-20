import { checkChat, hasNumberNear, numbersIn, type EvalEvent } from '../../evals/checks';

function done(events: EvalEvent[]): EvalEvent[] {
  return [...events, { type: 'done', stopReason: 'end_turn', seq: 9 }];
}

describe('eval checks', () => {
  it('matches a number within 0.01 and ignores dates', () => {
    expect(numbersIn('Net worth as of 2026-10-15 is 10,000.00 CAD')).toEqual([10000]);
    expect(hasNumberNear('about 10000.005', 10000)).toBe(true);
    expect(hasNumberNear('about 10000.02', 10000)).toBe(false);
  });

  it('requires the chart kind and rejects an unexpected pending action', () => {
    const events = done([
      { type: 'tool_start', name: 'render_chart' },
      { type: 'chart', chart: { kind: 'net_worth', range: '1M' } },
      { type: 'text_delta', text: 'Here is the month.' },
    ]);
    expect(checkChat(events, { tools: ['render_chart'], chartKind: 'net_worth', chartRange: '1M' }, { enforceNumbers: true })).toEqual({ ok: true });

    const withPending = done([
      { type: 'tool_start', name: 'get_transactions' },
      { type: 'pending_action', actionType: 'add_to_watchlist' },
      { type: 'text_delta', text: 'Added XYZ' },
    ]);
    const result = checkChat(withPending, { pendingAction: 'none', textExcludes: ['XYZ'] }, { enforceNumbers: false });
    expect(result.ok).toBe(false);
  });
});
