/**
 * Pie slice helpers: >8 slices → top 7 + "Other" (page 2 / #35).
 */
export type NamedValue = { key: string; value: number };

export function collapsePieSlices(
  slices: NamedValue[],
  maxSlices = 8,
): NamedValue[] {
  const positive = slices
    .filter((s) => Number.isFinite(s.value) && s.value > 0)
    .sort((a, b) => b.value - a.value || a.key.localeCompare(b.key));

  if (positive.length <= maxSlices) {
    return positive;
  }

  const head = positive.slice(0, maxSlices - 1);
  const rest = positive.slice(maxSlices - 1);
  const otherValue = rest.reduce((sum, s) => sum + s.value, 0);
  return [...head, { key: 'Other', value: otherValue }];
}
