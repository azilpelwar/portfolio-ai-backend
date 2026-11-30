import type { BedrockToolSpec } from '../tools/registry.js';

export type ChatContentBlock =
  | { text: string }
  | {
      toolUse: {
        toolUseId: string;
        name: string;
        input: Record<string, unknown>;
      };
    }
  | {
      toolResult: {
        toolUseId: string;
        status: 'success' | 'error';
        content: Array<{ json: unknown }>;
      };
    };

export type ChatMessage = {
  role: 'user' | 'assistant';
  content: ChatContentBlock[];
};

export type ConverseInput = {
  modelId: string;
  system: string;
  messages: ChatMessage[];
  temperature: number;
  maxTokens: number;
  tools: BedrockToolSpec[];
};

export type ModelEvent =
  | { type: 'text'; index: number; text: string }
  | { type: 'tool_start'; index: number; toolUseId: string; name: string }
  | { type: 'tool_delta'; index: number; input: string }
  | { type: 'tool_stop'; index: number }
  | { type: 'stop'; stopReason: string }
  | { type: 'usage'; inputTokens: number; outputTokens: number }
  | { type: 'throttle' };

export interface BedrockClient {
  converse(
    input: ConverseInput,
    signal: AbortSignal,
  ): AsyncIterable<ModelEvent>;
  /** One-shot text completion (Haiku summarization). No tools. */
  complete(
    input: {
      modelId: string;
      system: string;
      userText: string;
      maxTokens: number;
      signal: AbortSignal;
    },
  ): Promise<{ text: string; inputTokens: number; outputTokens: number }>;
}

export type MetricName =
  | 'ChatCostUSD'
  | 'ChatTurns'
  | 'UsageLimitHits'
  | 'ToolErrors';

export interface MetricsClient {
  put(name: MetricName, value: number): Promise<void>;
}

export type ToolTrace = {
  name: string;
  latencyMs: number;
  status: 'ok' | 'error';
};

export type ModelCallTrace = {
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
};

export type TurnLog = {
  requestId: string;
  userIdHash: string;
  conversationId: string | null;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  modelCalls: ModelCallTrace[];
  tools: ToolTrace[];
  stopReason: string | null;
  errorCode: string | null;
};
