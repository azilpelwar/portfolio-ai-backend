import { resolveDisplayCurrency } from '../../../src/agent/tools/shared/currency';

describe('resolveDisplayCurrency', () => {
  it('prefers explicit input currency', () => {
    expect(
      resolveDisplayCurrency('USD', { displayCurrency: 'CAD' }),
    ).toBe('USD');
    expect(
      resolveDisplayCurrency('INR', { displayCurrency: 'CAD' }),
    ).toBe('INR');
  });

  it('falls back to ctx.displayCurrency when input is omitted', () => {
    expect(
      resolveDisplayCurrency(undefined, { displayCurrency: 'USD' }),
    ).toBe('USD');
  });

  it('falls back to CAD when both are absent/invalid', () => {
    expect(
      resolveDisplayCurrency(undefined, {
        displayCurrency: 'CAD',
      }),
    ).toBe('CAD');
  });
});
