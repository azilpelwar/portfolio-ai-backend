export function log(level: string, fields: Record<string, unknown>): void {
  console.log(JSON.stringify({ time: new Date().toISOString(), level, ...fields }));
}

export function safeError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return message
    .replace(/apikey=[^&\s]+/gi, 'apikey=***')
    .replace(/token=[^&\s]+/gi, 'token=***')
    .slice(0, 180);
}
