import {
  ActionTypeSchema,
  ApiErrorCodeSchema,
  ApiErrorSchema,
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

  describe('ApiErrorSchema error.code', () => {
    it('accepts an unknown error.code (code stays z.string())', () => {
      const parsed = ApiErrorSchema.parse({
        error: {
          code: 'SOME_FUTURE_CODE_NOT_IN_REFERENCE_LIST',
          message: 'forward-compatible envelope',
        },
        requestId: 'req-unknown-code',
      });
      expect(parsed.error.code).toBe(
        'SOME_FUTURE_CODE_NOT_IN_REFERENCE_LIST',
      );
    });

    it('reference list includes UNKNOWN_SYMBOL and AMBIGUOUS_SYMBOL', () => {
      expect(ApiErrorCodeSchema.options).toEqual(
        expect.arrayContaining(['UNKNOWN_SYMBOL', 'AMBIGUOUS_SYMBOL']),
      );
    });
  });

  describe('ACTION_ALREADY_DECIDED 409 shape (#26)', () => {
    it('parses with result null (original was cancelled)', () => {
      expect(
        ApiErrorSchema.parse({
          error: {
            code: 'ACTION_ALREADY_DECIDED',
            message: 'This action was already cancelled.',
            decision: 'cancelled',
            result: null,
          },
          requestId: 'req-1',
        }),
      ).toEqual({
        error: {
          code: 'ACTION_ALREADY_DECIDED',
          message: 'This action was already cancelled.',
          decision: 'cancelled',
          result: null,
        },
        requestId: 'req-1',
      });
    });

    it('parses with result object (original was confirmed)', () => {
      expect(
        ApiErrorSchema.parse({
          error: {
            code: 'ACTION_ALREADY_DECIDED',
            message: 'This action was already confirmed.',
            decision: 'confirmed',
            result: {
              outcome: 'added',
              summary: 'AAPL added to your watchlist.',
            },
          },
          requestId: 'req-2',
        }),
      ).toEqual({
        error: {
          code: 'ACTION_ALREADY_DECIDED',
          message: 'This action was already confirmed.',
          decision: 'confirmed',
          result: {
            outcome: 'added',
            summary: 'AAPL added to your watchlist.',
          },
        },
        requestId: 'req-2',
      });
    });

    it('rejects decision values other than confirmed or cancelled', () => {
      for (const decision of ['pending', '', 123] as const) {
        expect(
          ApiErrorSchema.safeParse({
            error: {
              code: 'ACTION_ALREADY_DECIDED',
              message: 'This action was already confirmed.',
              decision,
              result: null,
            },
            requestId: 'req-3',
          }).success,
        ).toBe(false);
      }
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
