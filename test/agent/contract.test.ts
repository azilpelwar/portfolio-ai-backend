import {
  ActionTypeSchema,
  DoneEventSchema,
  StopReasonSchema,
} from '../../src/agent/contract';

describe('contract (page 3)', () => {
  it('ActionType is the page-3 string union', () => {
    expect(ActionTypeSchema.options).toEqual([
      'add_to_watchlist',
      'remove_from_watchlist',
      'save_memory',
      'forget_memory',
    ]);
  });

  it('done.stopReason allows max_tokens (page 5)', () => {
    expect(StopReasonSchema.parse('max_tokens')).toBe('max_tokens');
    expect(StopReasonSchema.parse('end_turn')).toBe('end_turn');
    expect(
      DoneEventSchema.parse({
        type: 'done',
        seq: 1,
        stopReason: 'max_tokens',
      }),
    ).toEqual({ type: 'done', seq: 1, stopReason: 'max_tokens' });
  });
});
