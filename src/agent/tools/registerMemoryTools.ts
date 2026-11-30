import { listTools, registerTool } from './registry.js';
import { proposeForgetMemoryTool, proposeSaveMemoryTool } from './propose_memory.js';

export function registerMemoryTools(): void {
  const existing = new Set(listTools().map((tool) => tool.name));
  if (!existing.has(proposeSaveMemoryTool.name)) {
    registerTool(proposeSaveMemoryTool);
  }
  if (!existing.has(proposeForgetMemoryTool.name)) {
    registerTool(proposeForgetMemoryTool);
  }
}
