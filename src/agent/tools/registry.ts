/**
 * Zod-validated tool registry for the chat agent.
 *
 * Tools are registered by sibling M2 issues (#33–#35). This module ships with
 * an empty registry; tests register a dummy tool locally.
 *
 * `ToolContext` is built by the caller from the authorizer — never from model
 * input. Handlers must be stateless and safe to run in parallel.
 */
import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import type { DisplayCurrency } from '../contract.js';

/** Minimal DB surface used by tool handlers (Pool or Client). */
export type ToolDb = {
  query: (
    queryText: string,
    values?: unknown[],
  ) => Promise<{ rows: unknown[] }>;
};

/**
 * Auth-derived context injected into every handler.
 * Never accept these fields from model tool input.
 */
export type ToolContext = {
  userId: string;
  conversationId: string;
  displayCurrency: DisplayCurrency;
  db: ToolDb;
};

export type ToolDefinition<I extends z.ZodTypeAny = z.ZodTypeAny> = {
  name: string;
  /** Page-3 UI progress label (see `labels.ts`). */
  label: string;
  /** Zod input schema; must be `.strict()` so unknown keys (e.g. userId) fail. */
  input: I;
  handler: (input: z.infer<I>, ctx: ToolContext) => Promise<unknown>;
};

export type BedrockToolSpec = {
  toolSpec: {
    name: string;
    description: string;
    inputSchema: { json: Record<string, unknown> };
  };
};

export type ToolErrorCode = 'UNKNOWN_TOOL' | 'INVALID_INPUT' | 'TOOL_FAILED';

export type ToolErrorResult = {
  error: {
    code: ToolErrorCode;
    message: string;
  };
};

export const TOOL_FAILED_MESSAGE = 'Data is temporarily unavailable.' as const;

const tools = new Map<string, ToolDefinition>();

/**
 * Register a tool. Throws if a tool with the same name is already registered.
 * Production tools register at module load; tests register a dummy then clear.
 */
export function registerTool<I extends z.ZodTypeAny>(
  tool: ToolDefinition<I>,
): void {
  if (tools.has(tool.name)) {
    throw new Error(`Tool already registered: ${tool.name}`);
  }
  tools.set(tool.name, tool as unknown as ToolDefinition);
}

/** Remove all registered tools (test helper). */
export function clearTools(): void {
  tools.clear();
}

/** Snapshot of currently registered tools (test helper). */
export function listTools(): readonly ToolDefinition[] {
  return [...tools.values()];
}

/**
 * Map registered tools to Bedrock Converse `toolConfig.tools` entries.
 * Uses `zod-to-json-schema` with `$refStrategy: 'none'` so the schema is a
 * plain object (Bedrock requires top-level `type: "object"`).
 */
export function toBedrockToolSpecs(): BedrockToolSpec[] {
  return [...tools.values()].map((tool) => {
    const jsonSchema = zodToJsonSchema(tool.input, {
      $refStrategy: 'none',
      target: 'jsonSchema7',
    }) as Record<string, unknown>;

    // Bedrock does not need the draft meta-schema URI.
    const { $schema: _schema, ...json } = jsonSchema;

    return {
      toolSpec: {
        name: tool.name,
        description: tool.label,
        inputSchema: { json },
      },
    };
  });
}

/**
 * Look up a tool, validate input, run the handler.
 * Never throws: failures become structured `{ error: { code, message } }`.
 */
export async function runTool(
  name: string,
  rawInput: unknown,
  ctx: ToolContext,
): Promise<unknown> {
  const tool = tools.get(name);
  if (!tool) {
    return {
      error: {
        code: 'UNKNOWN_TOOL',
        message: `Unknown tool: ${name}`,
      },
    } satisfies ToolErrorResult;
  }

  const parsed = tool.input.safeParse(rawInput ?? {});
  if (!parsed.success) {
    return {
      error: {
        code: 'INVALID_INPUT',
        message: parsed.error.issues
          .map((issue) => {
            const path = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
            return `${path}${issue.message}`;
          })
          .join('; '),
      },
    } satisfies ToolErrorResult;
  }

  try {
    return await tool.handler(parsed.data, ctx);
  } catch {
    // Never leak SQL, stack traces, or driver text to the model.
    return {
      error: {
        code: 'TOOL_FAILED',
        message: TOOL_FAILED_MESSAGE,
      },
    } satisfies ToolErrorResult;
  }
}
