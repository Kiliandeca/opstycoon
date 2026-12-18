import { describe, expect, it } from 'vitest';
import { Simulation } from '../simulation';
import { runAndCollect, TEST_SEED } from '../testing';
import { starterScenario } from './starter';

describe('starter world (Reset)', () => {
  it('serves all three websites without a single failure', () => {
    const sim = new Simulation({ seed: TEST_SEED, scenario: starterScenario });
    const outcomes = runAndCollect(sim, 40);
    expect(outcomes.filter((o) => o.result === 'failed')).toEqual([]);
    const answered = new Set(outcomes.map((o) => o.answeredBy));
    for (const id of ['pg-1', 'redis', 'my-1', 'pg-3']) expect(answered).toContain(id);
    expect([...answered].some((id) => id?.startsWith('es-'))).toBe(true);
    const state = sim.getState();
    const replica = state.nodes.get('my-2');
    expect(replica?.type === 'mysql' && replica.role).toBe('replica');
    const search = [...state.searchClusters.values()];
    expect(search).toHaveLength(1);
    expect(search[0]?.votingConfig).toHaveLength(3);
  });
});
