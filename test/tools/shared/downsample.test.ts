import {
  downsampleSeries,
  SERIES_POINT_CAP,
} from '../../../src/agent/tools/shared/downsample';

describe('downsampleSeries', () => {
  it('returns the same points when length ≤ cap', () => {
    const points = [1, 2, 3, 4, 5];
    expect(downsampleSeries(points, 10)).toEqual({
      points: [1, 2, 3, 4, 5],
      sampled: false,
    });
    expect(downsampleSeries(points, 5).sampled).toBe(false);
  });

  it('keeps first and last and sets sampled when thinning', () => {
    const points = Array.from({ length: 100 }, (_, i) => i);
    const result = downsampleSeries(points, 50);
    expect(result.sampled).toBe(true);
    expect(result.points).toHaveLength(50);
    expect(result.points[0]).toBe(0);
    expect(result.points[result.points.length - 1]).toBe(99);
    // Monotonic order preserved.
    for (let i = 1; i < result.points.length; i += 1) {
      expect(result.points[i]!).toBeGreaterThan(result.points[i - 1]!);
    }
  });

  it('default cap is 50', () => {
    const points = Array.from({ length: 250 }, (_, i) => i);
    const result = downsampleSeries(points);
    expect(SERIES_POINT_CAP).toBe(50);
    expect(result.points).toHaveLength(50);
    expect(result.sampled).toBe(true);
    expect(result.points[0]).toBe(0);
    expect(result.points[49]).toBe(249);
  });

  it('handles empty and single-point series', () => {
    expect(downsampleSeries([])).toEqual({ points: [], sampled: false });
    expect(downsampleSeries(['only'])).toEqual({
      points: ['only'],
      sampled: false,
    });
  });
});
