import {
  ActionTypeSchema,
  ApiErrorCodeSchema,
  ApiErrorSchema,
  ChartKindSchema,
  ChartPayloadSchema,
  ChatRequestSchema,
  ConfirmOutcomeSchema,
  ConfirmResultSchema,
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

    it('rejects an unknown confirm outcome', () => {
      expect(ConfirmOutcomeSchema.options).toEqual([
        'added',
        'removed',
        'already_exists',
        'not_found',
        'saved',
        'forgotten',
        'refused',
        'limit_reached',
      ]);
      for (const outcome of ['refused', 'limit_reached'] as const) {
        expect(
          ConfirmResultSchema.parse({ outcome, summary: 'stored nothing' }).outcome,
        ).toBe(outcome);
      }
      expect(
        ConfirmResultSchema.safeParse({
          outcome: 'nope',
          summary: 'not a listed outcome',
        }).success,
      ).toBe(false);
      expect(
        ApiErrorSchema.safeParse({
          error: {
            code: 'ACTION_ALREADY_DECIDED',
            message: 'This action was already confirmed.',
            decision: 'confirmed',
            result: { outcome: 'nope', summary: 'not a listed outcome' },
          },
          requestId: 'req-unknown-outcome',
        }).success,
      ).toBe(false);
    });
  });

  describe('ChartPayload (page 3 / #35)', () => {
    it('accepts a line chart with three currency series', () => {
      const parsed = ChartPayloadSchema.parse({
        chartId: 'c1',
        kind: 'net_worth',
        type: 'line',
        title: 'Net worth',
        range: '1M',
        rangeOptions: ['1W', '1M', '3M', '6M', '1Y'],
        params: {},
        defaultCurrency: 'CAD',
        series: {
          USD: [{ x: '2026-10-15', y: 1 }],
          CAD: [{ x: '2026-10-15', y: 1.36 }],
          INR: [{ x: '2026-10-15', y: 83.5 }],
        },
        valueFormat: 'currency',
        asOf: '2026-10-15',
        footnotes: [],
      });
      expect(parsed.kind).toBe('net_worth');
      expect(ChartKindSchema.options).toContain('fx_rate');
      expect(ChartKindSchema.options).toContain('net_worth_vs_benchmark');
    });

    it('accepts one-key series for holding_price / fx_rate', () => {
      expect(
        ChartPayloadSchema.parse({
          chartId: 'c2',
          kind: 'fx_rate',
          type: 'line',
          title: 'USD/INR',
          range: '1W',
          rangeOptions: ['1W', '1M', '3M', '6M', '1Y'],
          params: { symbol: 'USD/INR' },
          defaultCurrency: 'INR',
          series: { INR: [{ x: '2026-10-15', y: 83.5 }] },
          valueFormat: 'currency',
          asOf: '2026-10-15',
          footnotes: [],
        }).series,
      ).toEqual({ INR: [{ x: '2026-10-15', y: 83.5 }] });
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
