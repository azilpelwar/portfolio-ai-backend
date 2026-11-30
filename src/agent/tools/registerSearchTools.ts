/**
 * Register M7 search tools. Idempotent after clearTools().
 */
import { listTools, registerTool } from './registry.js';
import { searchKnowledgeTool } from './search_knowledge.js';
import { searchTransactionsTool } from './search_transactions.js';

export function registerSearchTools(): void {
  const existing = new Set(listTools().map((tool) => tool.name));
  if (!existing.has(searchKnowledgeTool.name)) registerTool(searchKnowledgeTool);
  if (!existing.has(searchTransactionsTool.name)) registerTool(searchTransactionsTool);
}
