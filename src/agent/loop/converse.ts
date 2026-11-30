/**
 * Turn stored chat rows into a Bedrock Converse message list.
 * A fixed-size history window can start mid tool-call; Converse rejects
 * that list. normalizeForConverse repairs the list before the model sees it.
 */
import { splitChartForModel } from './chartStrip.js';
import { blocksFromContent, type StoredRow } from './store.js';
import type { ChatContentBlock, ChatMessage } from './types.js';

function hasPlainText(message: ChatMessage): boolean {
  return message.content.some((block) => 'text' in block);
}

function toolUseIds(message: ChatMessage | undefined): Set<string> {
  const ids = new Set<string>();
  if (!message) return ids;
  for (const block of message.content) {
    if ('toolUse' in block) ids.add(block.toolUse.toolUseId);
  }
  return ids;
}

function toolResultIds(message: ChatMessage | undefined): Set<string> {
  const ids = new Set<string>();
  if (!message) return ids;
  for (const block of message.content) {
    if ('toolResult' in block) ids.add(block.toolResult.toolUseId);
  }
  return ids;
}

function mergeSameRole(messages: ChatMessage[]): ChatMessage[] {
  const merged: ChatMessage[] = [];
  for (const message of messages) {
    const last = merged[merged.length - 1];
    if (last && last.role === message.role) {
      last.content = last.content.concat(message.content);
      continue;
    }
    merged.push({ role: message.role, content: [...message.content] });
  }
  return merged;
}

/**
 * Make a message list acceptable to Bedrock Converse:
 * 1. Drop a leading prefix until the first user message that has a text block.
 * 2. Drop toolResults whose toolUse is not on the previous assistant message,
 *    and toolUses whose toolResult is not on the next user message.
 * 3. Drop messages that have no content left, then merge adjacent same-role messages.
 */
export function normalizeForConverse(messages: readonly ChatMessage[]): ChatMessage[] {
  const start = messages.findIndex(
    (message) => message.role === 'user' && hasPlainText(message),
  );
  if (start < 0) return [];

  const window = messages.slice(start);
  const paired: ChatMessage[] = window.map((message, index) => {
    switch (message.role) {
      case 'assistant': {
        const next = window[index + 1];
        const resultIds = toolResultIds(next?.role === 'user' ? next : undefined);
        return {
          role: 'assistant',
          content: message.content.filter(
            (block) => !('toolUse' in block) || resultIds.has(block.toolUse.toolUseId),
          ),
        };
      }
      case 'user': {
        const prev = window[index - 1];
        const useIds = toolUseIds(prev?.role === 'assistant' ? prev : undefined);
        return {
          role: 'user',
          content: message.content.filter(
            (block) =>
              !('toolResult' in block) || useIds.has(block.toolResult.toolUseId),
          ),
        };
      }
      default: {
        const exhaustive: never = message.role;
        throw new Error(`Unexpected chat role: ${String(exhaustive)}`);
      }
    }
  });

  return mergeSameRole(paired.filter((message) => message.content.length > 0));
}

export function prependSummary(
  messages: ChatMessage[],
  summary: string | null,
): ChatMessage[] {
  if (!summary) return messages;
  const block: ChatContentBlock = {
    text: `Summary of earlier messages:\n${summary}`,
  };
  const first = messages[0];
  if (first?.role === 'user') {
    return [
      { role: 'user', content: [block, ...first.content] },
      ...messages.slice(1),
    ];
  }
  return [{ role: 'user', content: [block] }, ...messages];
}

/** Push a user turn, folding it into the previous message when that one is also user. */
export function appendUserMessage(
  messages: ChatMessage[],
  content: ChatContentBlock[],
): void {
  const last = messages[messages.length - 1];
  if (last?.role === 'user') {
    last.content.push(...content);
    return;
  }
  messages.push({ role: 'user', content });
}

function stripForModel(blocks: ChatContentBlock[]): ChatContentBlock[] {
  return blocks.map((block) => {
    if (!('toolResult' in block)) return block;
    return {
      toolResult: {
        ...block.toolResult,
        content: block.toolResult.content.map((item) => ({
          json: splitChartForModel(item.json).forModel,
        })),
      },
    };
  });
}

export function rowsToMessages(rows: StoredRow[]): ChatMessage[] {
  const messages: ChatMessage[] = [];
  for (const row of rows) {
    const blocks = blocksFromContent(row.content);
    if (!blocks) continue;
    const visible = stripForModel(blocks);
    if (row.role === 'assistant') {
      messages.push({ role: 'assistant', content: visible });
      continue;
    }
    if (row.role === 'tool') {
      const last = messages[messages.length - 1];
      const lastIsToolResult =
        last?.role === 'user' &&
        last.content.length > 0 &&
        last.content.every((block) => 'toolResult' in block);
      if (last && lastIsToolResult) {
        last.content.push(...visible);
      } else {
        messages.push({ role: 'user', content: visible });
      }
      continue;
    }
    messages.push({ role: 'user', content: visible });
  }
  return messages;
}
