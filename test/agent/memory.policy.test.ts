import { MEMORY_REFUSAL, memoryRefusal } from '../../src/agent/memory/policy';

describe('memory policy', () => {
  it('allows a currency preference', () => {
    expect(memoryRefusal('I prefer answers in INR.')).toBeNull();
  });

  it('refuses account numbers, health, and other people', () => {
    expect(memoryRefusal('my account number is 12345678')).toBe(MEMORY_REFUSAL);
    expect(memoryRefusal('I have diabetes')).toBe(MEMORY_REFUSAL);
    expect(memoryRefusal('my wife likes tea')).toBe(MEMORY_REFUSAL);
  });
});
