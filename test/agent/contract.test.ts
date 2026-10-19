import {
  ActionTypeSchema,
  ChatRequestSchema,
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

  describe('ChatRequestSchema message', () => {
    it('rejects empty and whitespace-only', () => {
      expect(ChatRequestSchema.safeParse({ message: '' }).success).toBe(false);
      expect(ChatRequestSchema.safeParse({ message: '   ' }).success).toBe(
        false,
      );
      expect(ChatRequestSchema.safeParse({ message: '\n\t' }).success).toBe(
        false,
      );
    });

    it('rejects messages over 4000 characters', () => {
      expect(
        ChatRequestSchema.safeParse({ message: 'x'.repeat(4001) }).success,
      ).toBe(false);
    });

    it('accepts and trims a valid message', () => {
      const parsed = ChatRequestSchema.parse({ message: '  hello  ' });
      expect(parsed.message).toBe('hello');
    });
  });
});
