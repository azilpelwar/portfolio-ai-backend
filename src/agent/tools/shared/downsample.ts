/**
 * Downsample a daily series for model tool results.
 * Cap at 50 points, always keep the first and last, set `sampled: true`
 * when points were dropped (Lead ruling on #33).
 */

export const SERIES_POINT_CAP = 50;

export type DownsampleResult<T> = {
  points: T[];
  /** True when the series was thinned to fit {@link SERIES_POINT_CAP}. */
  sampled: boolean;
};

/**
 * Return ≤ {@link SERIES_POINT_CAP} points, always including the first and
 * last elements of `points` (when non-empty). Evenly samples interiors.
 */
export function downsampleSeries<T>(
  points: readonly T[],
  cap: number = SERIES_POINT_CAP,
): DownsampleResult<T> {
  if (cap < 2) {
    throw new Error(`downsampleSeries cap must be >= 2; got ${cap}`);
  }
  if (points.length <= cap) {
    return { points: [...points], sampled: false };
  }

  const lastIndex = points.length - 1;
  const innerSlots = cap - 2;
  const selected = new Set<number>([0, lastIndex]);

  for (let i = 1; i <= innerSlots; i += 1) {
    const idx = Math.round((i * lastIndex) / (innerSlots + 1));
    selected.add(idx);
  }

  // If rounding collided, fill gaps from unused indices deterministically.
  if (selected.size < cap) {
    for (let idx = 1; idx < lastIndex && selected.size < cap; idx += 1) {
      selected.add(idx);
    }
  }

  const ordered = [...selected].sort((a, b) => a - b);
  return {
    points: ordered.map((i) => points[i]!),
    sampled: true,
  };
}
