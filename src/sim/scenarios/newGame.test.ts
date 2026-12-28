import { describe, expect, it } from 'vitest';
import { Simulation } from '../simulation';
import { runAndCollect } from '../testing';
import { newGameScenario } from './newGame';

describe('a new game (D205)', () => {
  it('works from the start, and pays for its server', () => {
    const sim = new Simulation({ seed: 5, scenario: newGameScenario });
    const money = sim.getState().money;
    const outcomes = runAndCollect(sim, 120);
    expect(outcomes.length).toBeGreaterThan(300);
    expect(outcomes.filter((outcome) => outcome.result !== 'served')).toEqual([]);
    expect(sim.getState().money).toBeGreaterThan(money);
    expect(sim.getState().vms.size).toBe(1);
  });
});
