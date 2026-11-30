import {
  TOOL_RESULT_ROW_CAP,
  toolResult,
} from '../../src/agent/tools/result';

describe('toolResult', () => {
  it('requires asOf as an ISO date', () => {
    expect(() => toolResult([], { asOf: '' })).toThrow(/asOf/);
    expect(() => toolResult([], { asOf: '2026-10-15T00:00:00Z' })).toThrow(
      /asOf/,
    );
    expect(() => toolResult([], { asOf: 'not-a-date' })).toThrow(/asOf/);
  });

  it('passes through rows under the cap without truncated', () => {
    const rows = [{ id: 1 }, { id: 2 }];
    expect(toolResult(rows, { asOf: '2026-10-15', currency: 'CAD' })).toEqual({
      rows,
      asOf: '2026-10-15',
      currency: 'CAD',
    });
  });

  it('caps at 50 rows and sets truncated: true', () => {
    const rows = Array.from({ length: TOOL_RESULT_ROW_CAP + 10 }, (_, i) => ({
      i,
    }));
    const result = toolResult(rows, { asOf: '2026-10-15', currency: 'USD' });
    expect(result.rows).toHaveLength(TOOL_RESULT_ROW_CAP);
    expect(result.truncated).toBe(true);
    expect(result.rows[0]).toEqual({ i: 0 });
    expect(result.rows[TOOL_RESULT_ROW_CAP - 1]).toEqual({
      i: TOOL_RESULT_ROW_CAP - 1,
    });
    expect(result.currency).toBe('USD');
  });

  it('omits currency when not provided (non-amount payloads)', () => {
    const result = toolResult([{ x: 1 }], { asOf: '2026-10-01' });
    expect(result).toEqual({ rows: [{ x: 1 }], asOf: '2026-10-01' });
    expect('currency' in result).toBe(false);
  });
});
