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

  describe('done.stopReason (#11)', () => {
    it('accepts exactly the four page-3 values', () => {
      expect(StopReasonSchema.options).toEqual([
        'end_turn',
        'max_tokens',
        'content_filtered',
        'error',
      ]);
      for (const stopReason of StopReasonSchema.options) {
        expect(StopReasonSchema.parse(stopReason)).toBe(stopReason);
        expect(
          DoneEventSchema.parse({
            type: 'done',
            seq: 1,
            stopReason,
          }),
        ).toEqual({ type: 'done', seq: 1, stopReason });
      }
    });

    it('rejects tool_use (never a done value)', () => {
      expect(StopReasonSchema.safeParse('tool_use').success).toBe(false);
      expect(
        DoneEventSchema.safeParse({
          type: 'done',
          seq: 1,
          stopReason: 'tool_use',
        }).success,
      ).toBe(false);
    });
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
