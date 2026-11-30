import { z } from 'zod';
import {
  clearTools,
  listTools,
  registerTool,
  runTool,
  toBedrockToolSpecs,
  TOOL_FAILED_MESSAGE,
} from '../../src/agent/tools/registry';
import { TOOL_LABELS } from '../../src/agent/tools/labels';
import {
  expectInvalidInput,
  makeDummyTool,
  mockCtx,
} from './harness';

describe('tool registry', () => {
  beforeEach(() => {
    clearTools();
  });

  afterEach(() => {
    clearTools();
  });

  it('ships with no real tools registered', () => {
    expect(listTools()).toEqual([]);
    expect(toBedrockToolSpecs()).toEqual([]);
  });

  it('rejects a non-strict ZodObject at registration', () => {
    const tool = makeDummyTool({
      name: '__nonstrict_tool',
      input: z.object({ q: z.string().optional() }),
    });
    expect(() => registerTool(tool)).toThrow(/\.strict\(\)|unknownKeys/i);
    expect(listTools()).toEqual([]);
  });

  it('rejects input schemas that declare userId / user_id at registration', () => {
    for (const key of ['userId', 'user_id', 'USERID', 'User_Id'] as const) {
      const tool = makeDummyTool({
        name: `__forbidden_${key}`,
        input: z
          .object({
            [key]: z.string().optional(),
            q: z.string().optional(),
          })
          .strict(),
      });
      expect(() => registerTool(tool)).toThrow(
        new RegExp(`must not declare "${key}"`, 'i'),
      );
    }
    expect(listTools()).toEqual([]);
  });

  it('rejects a nested non-strict object at registration', () => {
    const tool = makeDummyTool({
      name: '__nested_nonstrict',
      input: z
        .object({
          filter: z.object({ sector: z.string().optional() }),
        })
        .strict(),
    });
    expect(() => registerTool(tool)).toThrow(/input\.filter.*\.strict\(\)/i);
    expect(listTools()).toEqual([]);
  });

  it('rejects userId on a nested object or array element at registration', () => {
    const nested = makeDummyTool({
      name: '__nested_userid',
      input: z
        .object({
          meta: z
            .object({
              userId: z.string().optional(),
            })
            .strict(),
        })
        .strict(),
    });
    expect(() => registerTool(nested)).toThrow(/userId/i);

    const inArray = makeDummyTool({
      name: '__array_userid',
      input: z
        .object({
          items: z.array(
            z
              .object({
                user_id: z.string().optional(),
              })
              .strict(),
          ),
        })
        .strict(),
    });
    expect(() => registerTool(inArray)).toThrow(/user_id/i);

    const optionalNested = makeDummyTool({
      name: '__optional_nested_userid',
      input: z
        .object({
          meta: z
            .object({
              userId: z.string(),
            })
            .strict()
            .optional(),
        })
        .strict(),
    });
    expect(() => registerTool(optionalNested)).toThrow(/userId/i);

    expect(listTools()).toEqual([]);
  });

  it('accepts nested strict objects without userId keys', () => {
    const tool = makeDummyTool({
      name: '__nested_ok',
      input: z
        .object({
          filter: z
            .object({
              sector: z.string().optional(),
            })
            .strict()
            .optional(),
          tags: z
            .array(
              z
                .object({
                  name: z.string(),
                })
                .strict(),
            )
            .optional(),
        })
        .strict(),
    });
    expect(() => registerTool(tool)).not.toThrow();
    expect(listTools()).toHaveLength(1);
  });

  it('traverses union / discriminatedUnion / record / tuple / intersection / lazy / pipeline', () => {
    const strictObj = z.object({ n: z.number() }).strict();
    const nonStrictObj = z.object({ n: z.number() });

    // Union with a non-strict object → reject
    expect(() =>
      registerTool(
        makeDummyTool({
          name: '__union_nonstrict',
          input: z
            .object({
              u: z.union([strictObj, nonStrictObj]),
            })
            .strict(),
        }),
      ),
    ).toThrow(/\.strict\(\)/i);

    // Discriminated union with userId inside → reject
    expect(() =>
      registerTool(
        makeDummyTool({
          name: '__disc_userid',
          input: z
            .object({
              d: z.discriminatedUnion('kind', [
                z.object({ kind: z.literal('a'), v: z.string() }).strict(),
                z
                  .object({ kind: z.literal('b'), userId: z.string() })
                  .strict(),
              ]),
            })
            .strict(),
        }),
      ),
    ).toThrow(/userId/i);

    // Record value non-strict → reject
    expect(() =>
      registerTool(
        makeDummyTool({
          name: '__record_nonstrict',
          input: z
            .object({
              map: z.record(nonStrictObj),
            })
            .strict(),
        }),
      ),
    ).toThrow(/\.strict\(\)/i);

    // Tuple with non-strict → reject
    expect(() =>
      registerTool(
        makeDummyTool({
          name: '__tuple_nonstrict',
          input: z
            .object({
              pair: z.tuple([strictObj, nonStrictObj]),
            })
            .strict(),
        }),
      ),
    ).toThrow(/\.strict\(\)/i);

    // Intersection with non-strict → reject
    expect(() =>
      registerTool(
        makeDummyTool({
          name: '__intersect_nonstrict',
          input: z
            .object({
              both: z.intersection(strictObj, nonStrictObj),
            })
            .strict(),
        }),
      ),
    ).toThrow(/\.strict\(\)/i);

    // Lazy non-strict → reject
    expect(() =>
      registerTool(
        makeDummyTool({
          name: '__lazy_nonstrict',
          input: z
            .object({
              node: z.lazy(() => nonStrictObj),
            })
            .strict(),
        }),
      ),
    ).toThrow(/\.strict\(\)/i);

    // Pipeline wrapping non-strict → reject
    expect(() =>
      registerTool(
        makeDummyTool({
          name: '__pipeline_nonstrict',
          input: z
            .object({
              p: nonStrictObj.pipe(z.any()),
            })
            .strict(),
        }),
      ),
    ).toThrow(/\.strict\(\)/i);

    // Happy path: union of strict objects
    expect(() =>
      registerTool(
        makeDummyTool({
          name: '__union_ok',
          input: z
            .object({
              u: z.union([
                z.object({ a: z.string() }).strict(),
                z.object({ b: z.number() }).strict(),
              ]),
            })
            .strict(),
        }),
      ),
    ).not.toThrow();

    expect(listTools().some((t) => t.name === '__union_ok')).toBe(true);
  });

  it('returns TOOL_FAILED when a handler exceeds the timeout [test]', async () => {
    const tool = makeDummyTool({
      name: '__hung_tool',
      // Resolves later so Jest is not left with a forever-pending promise.
      handler: async () => {
        await new Promise((r) => setTimeout(r, 250));
        return { asOf: '2026-10-15', rows: [] };
      },
    });
    registerTool(tool);

    const result = await runTool('__hung_tool', {}, mockCtx(), {
      handlerTimeoutMs: 40,
    });
    expect(result).toEqual({
      error: {
        code: 'TOOL_FAILED',
        message: TOOL_FAILED_MESSAGE,
      },
    });
  });

  it('exposes name, label, Bedrock toolSpec JSON schema, and handler', async () => {
    const tool = makeDummyTool({
      name: '__spec_tool',
      label: TOOL_LABELS.get_holdings,
    });
    registerTool(tool);

    const registered = listTools();
    expect(registered).toHaveLength(1);
    expect(registered[0]?.name).toBe('__spec_tool');
    expect(registered[0]?.label).toBe('Reading your holdings');
    expect(typeof registered[0]?.handler).toBe('function');

    const specs = toBedrockToolSpecs();
    expect(specs).toHaveLength(1);
    expect(specs[0]).toEqual({
      toolSpec: {
        name: '__spec_tool',
        description: 'Reading your holdings',
        inputSchema: {
          json: expect.objectContaining({
            type: 'object',
            additionalProperties: false,
          }),
        },
      },
    });
    // Bedrock wants a plain object schema, not a $ref wrapper.
    expect(specs[0]?.toolSpec.inputSchema.json.$ref).toBeUndefined();
    expect(specs[0]?.toolSpec.inputSchema.json.$schema).toBeUndefined();

    const result = await runTool('__spec_tool', { q: 'hi' }, mockCtx());
    expect(result).toEqual({
      rows: [{ ok: true, q: 'hi' }],
      asOf: '2026-10-15',
    });
  });

  it('rejects userId / user_id via .strict() with INVALID_INPUT [test]', async () => {
    const tool = makeDummyTool({ name: '__strict_tool' });
    registerTool(tool);

    for (const bad of [
      { userId: 'user_tools_a' },
      { user_id: 'user_tools_a' },
      { q: 'ok', userId: 'x' },
    ]) {
      const result = await runTool('__strict_tool', bad, mockCtx());
      expect(result).toEqual({
        error: {
          code: 'INVALID_INPUT',
          message: expect.stringMatching(/unrecognized key/i),
        },
      });
    }
  });

  it('returns INVALID_INPUT for bad args and does not throw [test]', async () => {
    const tool = makeDummyTool({
      name: '__invalid_tool',
      input: z.object({ n: z.number() }).strict(),
    });
    await expectInvalidInput(tool, { n: 'nope' });
  });

  it('returns UNKNOWN_TOOL for an unknown name and does not throw [test]', async () => {
    const result = await runTool('not_a_real_tool', {}, mockCtx());
    expect(result).toEqual({
      error: {
        code: 'UNKNOWN_TOOL',
        message: expect.stringContaining('not_a_real_tool'),
      },
    });
  });

  it('returns TOOL_FAILED with a generic message and no SQL/stack [test]', async () => {
    const tool = makeDummyTool({
      name: '__fail_tool',
      handler: async () => {
        throw new Error(
          'relation "holdings" does not exist\n    at Client.query (/app/node_modules/pg/lib/client.js:1:1)',
        );
      },
    });
    registerTool(tool);

    const result = await runTool('__fail_tool', {}, mockCtx());
    expect(result).toEqual({
      error: {
        code: 'TOOL_FAILED',
        message: TOOL_FAILED_MESSAGE,
      },
    });
    expect(TOOL_FAILED_MESSAGE).toBe('Data is temporarily unavailable.');
    const blob = JSON.stringify(result);
    expect(blob).not.toMatch(/relation|stack|pg\/lib|SELECT|holdings/i);
    expect(blob).not.toContain('node_modules');
  });

  it('runs handlers in parallel safely (stateless) [test]', async () => {
    let concurrent = 0;
    let maxConcurrent = 0;
    const tool = makeDummyTool({
      name: '__parallel_tool',
      handler: async (input) => {
        concurrent += 1;
        maxConcurrent = Math.max(maxConcurrent, concurrent);
        await new Promise((r) => setTimeout(r, 20));
        concurrent -= 1;
        return { q: input.q ?? null, asOf: '2026-10-15' };
      },
    });
    registerTool(tool);

    const ctx = mockCtx();
    const results = await Promise.all([
      runTool('__parallel_tool', { q: 'a' }, ctx),
      runTool('__parallel_tool', { q: 'b' }, ctx),
      runTool('__parallel_tool', { q: 'c' }, ctx),
    ]);

    expect(maxConcurrent).toBeGreaterThan(1);
    expect(results).toEqual(
      expect.arrayContaining([
        { q: 'a', asOf: '2026-10-15' },
        { q: 'b', asOf: '2026-10-15' },
        { q: 'c', asOf: '2026-10-15' },
      ]),
    );
  });

  it('ToolContext fields come from the caller, not model input', async () => {
    const seen: string[] = [];
    const tool = makeDummyTool({
      name: '__ctx_tool',
      handler: async (_input, ctx) => {
        seen.push(ctx.userId);
        return { asOf: '2026-10-15', rows: [] };
      },
    });
    registerTool(tool);

    const ctx = mockCtx({ userId: 'authorizer_user_xyz' });
    // strict() rejects a smuggled userId before the handler runs.
    const rejected = await runTool(
      '__ctx_tool',
      { userId: 'model_smuggled_id' },
      ctx,
    );
    expect(rejected).toEqual({
      error: { code: 'INVALID_INPUT', message: expect.any(String) },
    });
    expect(seen).toEqual([]);

    await runTool('__ctx_tool', {}, ctx);
    expect(seen).toEqual(['authorizer_user_xyz']);
  });

});
