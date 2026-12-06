import { describe, expect, it } from 'vitest';
import { Rng, createRngState } from './rng';

const sequence = (seed: number, length: number) => {
  const rng = new Rng(createRngState(seed));
  return Array.from({ length }, () => rng.next());
};

describe('Rng', () => {
  it('produces the same sequence for the same seed', () => {
    expect(sequence(7, 20)).toEqual(sequence(7, 20));
  });

  it('produces different sequences for different seeds', () => {
    expect(sequence(7, 20)).not.toEqual(sequence(8, 20));
  });

  it('stays within [0, 1)', () => {
    for (const value of sequence(123, 1000)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('keeps its position in the serializable state', () => {
    const state = createRngState(5);
    new Rng(state).next();
    const resumed = new Rng({ ...state }).next();
    expect(resumed).toBe(sequence(5, 2)[1]);
  });
});
