import { addUtcDays, todayUtc } from '../../../src/agent/tools/shared/dates';

describe('todayUtc', () => {
  it('returns YYYY-MM-DD for the UTC calendar day of `now` [test]', () => {
    expect(todayUtc(new Date('2026-10-20T00:00:00.000Z'))).toBe('2026-10-20');
    expect(todayUtc(new Date('2026-10-20T23:59:59.999Z'))).toBe('2026-10-20');
    // Near midnight in Americas: still the UTC day.
    expect(todayUtc(new Date('2026-10-21T00:30:00.000-04:00'))).toBe(
      '2026-10-21',
    );
    expect(todayUtc(new Date('2026-10-20T23:30:00.000-04:00'))).toBe(
      '2026-10-21',
    );
  });

  it('matches Date#toISOString day slice for wall-clock now', () => {
    const now = new Date();
    expect(todayUtc(now)).toBe(now.toISOString().slice(0, 10));
    expect(todayUtc()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('addUtcDays', () => {
  it('adds and subtracts whole UTC days across month boundaries', () => {
    expect(addUtcDays('2026-10-20', -30)).toBe('2026-09-20');
    expect(addUtcDays('2026-10-20', -31)).toBe('2026-09-19');
    expect(addUtcDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addUtcDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('rejects non-ISO dates', () => {
    expect(() => addUtcDays('10/20/2026', 1)).toThrow(/YYYY-MM-DD/);
  });
});
