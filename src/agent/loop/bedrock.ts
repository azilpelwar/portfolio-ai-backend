/**
 * Bedrock ConverseStream adapter. Tests inject a fake via setBedrockClientForTests.
 * NODE_ENV=test refuses the real client so a missing stub cannot call AWS.
 */
import {
  BedrockRuntimeClient,
  ConverseCommand,
  ConverseStreamCommand,
  type ConverseStreamOutput,
  type Message,
  type Tool,
} from '@aws-sdk/client-bedrock-runtime';
import type { BedrockClient, ConverseInput, ModelEvent } from './types.js';

let override: BedrockClient | null = null;
let sdk: BedrockRuntimeClient | null = null;

export function setBedrockClientForTests(client: BedrockClient | null): void {
  override = client;
}

export function isThrottleError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = 'name' in err ? String(err.name) : '';
  return name === 'ThrottlingException' || name === 'Throttling';
}

function sdkClient(): BedrockRuntimeClient {
  if (!sdk) {
    sdk = new BedrockRuntimeClient({
      region: process.env.REGION || process.env.AWS_REGION || 'us-east-1',
    });
  }
  return sdk;
}

function mapStreamEvent(event: ConverseStreamOutput): ModelEvent | null {
  if (event.throttlingException) {
    return { type: 'throttle' };
  }
  if (
    event.modelStreamErrorException ||
    event.internalServerException ||
    event.serviceUnavailableException ||
    event.validationException
  ) {
    return { type: 'stop', stopReason: 'model_error' };
  }
  const delta = event.contentBlockDelta;
  if (delta?.delta && 'text' in delta.delta && typeof delta.delta.text === 'string') {
    return {
      type: 'text',
      index: delta.contentBlockIndex ?? 0,
      text: delta.delta.text,
    };
  }
  if (
    delta?.delta &&
    'toolUse' in delta.delta &&
    delta.delta.toolUse &&
    typeof delta.delta.toolUse.input === 'string'
  ) {
    return {
      type: 'tool_delta',
      index: delta.contentBlockIndex ?? 0,
      input: delta.delta.toolUse.input,
    };
  }
  const start = event.contentBlockStart;
  if (start?.start && 'toolUse' in start.start && start.start.toolUse) {
    return {
      type: 'tool_start',
      index: start.contentBlockIndex ?? 0,
      toolUseId: start.start.toolUse.toolUseId ?? '',
      name: start.start.toolUse.name ?? '',
    };
  }
  if (event.contentBlockStop) {
    return {
      type: 'tool_stop',
      index: event.contentBlockStop.contentBlockIndex ?? 0,
    };
  }
  if (event.messageStop?.stopReason) {
    return { type: 'stop', stopReason: event.messageStop.stopReason };
  }
  if (event.metadata?.usage) {
    return {
      type: 'usage',
      inputTokens: event.metadata.usage.inputTokens ?? 0,
      outputTokens: event.metadata.usage.outputTokens ?? 0,
    };
  }
  return null;
}

function createRealClient(): BedrockClient {
  return {
    async *converse(input: ConverseInput, signal: AbortSignal) {
      const command = new ConverseStreamCommand({
        modelId: input.modelId,
        system: [{ text: input.system }],
        messages: input.messages.map((message) => ({
          role: message.role,
          content: message.content,
        })) as Message[],
        inferenceConfig: {
          temperature: input.temperature,
          maxTokens: input.maxTokens,
        },
        toolConfig: { tools: input.tools as Tool[] },
      });
      let response;
      try {
        response = await sdkClient().send(command, { abortSignal: signal });
      } catch (err) {
        if (isThrottleError(err)) {
          yield { type: 'throttle' };
          return;
        }
        throw err;
      }
      if (!response.stream) return;
      for await (const event of response.stream) {
        if (signal.aborted) return;
        const mapped = mapStreamEvent(event);
        if (mapped) yield mapped;
      }
    },
    async complete(input) {
      const response = await sdkClient().send(
        new ConverseCommand({
          modelId: input.modelId,
          system: [{ text: input.system }],
          messages: [
            { role: 'user', content: [{ text: input.userText }] },
          ],
          inferenceConfig: { maxTokens: input.maxTokens, temperature: 0.2 },
        }),
        { abortSignal: input.signal },
      );
      const text = (response.output?.message?.content ?? [])
        .map((block) => ('text' in block ? block.text ?? '' : ''))
        .join('');
      return {
        text,
        inputTokens: response.usage?.inputTokens ?? 0,
        outputTokens: response.usage?.outputTokens ?? 0,
      };
    },
  };
}

export function getBedrockClient(): BedrockClient {
  if (override) return override;
  if (process.env.NODE_ENV === 'test') {
    throw new Error('Bedrock client is not stubbed in tests');
  }
  return createRealClient();
}
