export function currencyMismatch(expected: string, got: string | null): string | null {
  if (got == null || got.trim() === '') {
    return null;
  }
  if (got.toUpperCase() !== expected.toUpperCase()) {
    return `currency mismatch: expected ${expected} got ${got}`;
  }
  return null;
}
