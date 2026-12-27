import { describe, expect, it } from 'vitest';
import { encodeHistory, parseHistory, restoreHistory } from './historySave';
import type { SimState } from './types';
import { Simulation } from './simulation';
import { run, starterSim, TEST_SEED, testSimulation } from './testing';
import { starterScenario } from './scenarios/starter';
import { SIM_CONFIG } from './config';

/** A fresh simulation loaded from `sim`'s save and history, as a reload does. */
function reloaded(sim: Simulation, history = JSON.stringify(encodeHistory(sim.getState()))): Simulation {
  const next = testSimulation({ seed: TEST_SEED, scenario: starterScenario });
  next.dispatch({ type: 'loadSave', save: sim.save() });
  const parsed = parseHistory(history);
  if (parsed) next.dispatch({ type: 'restoreHistory', history: parsed });
  return next;
}

describe('graph history across a reload (D147)', () => {
  it('comes back with the autosave, values rounded to 3 digits', () => {
    const sim = starterSim();
    run(sim, 200);
    const before = sim.getState();
    const after = reloaded(sim).getState();
    for (const key of ['vmHistory', 'nodeHistory', 'latencyHistory'] as const) {
      expect(after[key].size).toBe(before[key].size);
      for (const [id, samples] of before[key]) {
        const restored = after[key].get(id) ?? [];
        expect(restored.length).toBe(samples.length);
        restored.forEach((sample, i) => {
          const original = samples[i] as unknown as Record<string, number | null>;
          for (const [field, value] of Object.entries(sample as unknown as Record<string, number | null>)) {
            const expected = original[field] ?? null;
            if (value === null || expected === null) expect(value).toBe(expected);
            else expect(Math.abs(value - expected)).toBeLessThanOrEqual(Math.abs(expected) * 0.005 + 0.006);
          }
        });
      }
    }
  });

  it('keeps going after the reload', () => {
    const sim = starterSim();
    run(sim, 30);
    const next = reloaded(sim);
    run(next, 5);
    const history = next.getState().vmHistory.values().next().value ?? [];
    expect(history.length).toBeGreaterThanOrEqual(34);
  });

  it('is ignored when taken at another moment than the autosave', () => {
    const sim = starterSim();
    run(sim, 30);
    const stale = JSON.stringify(encodeHistory(sim.getState()));
    run(sim, 10);
    expect(reloaded(sim, stale).getState().vmHistory.size).toBe(0);
  });

  it('rejects what it does not understand', () => {
    expect(parseHistory('not json')).toBeNull();
    expect(parseHistory('{"version":1,"time":1,"series":[]}')).toBeNull();
    expect(
      parseHistory('{"version":2,"time":1,"series":[{"kind":"vm","id":"x","times":[1],"columns":[]}]}'),
    ).toBeNull();
  });

  it("stays small: the starter world's 30 minutes in about 100 kB", () => {
    const sim = starterSim();
    run(sim, SIM_CONFIG.historySeconds + 10);
    expect(JSON.stringify(encodeHistory(sim.getState())).length).toBeLessThan(150_000);
  });

  it("keeps a website's users in full, and still reads history stored without them (D183)", () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users: 2345 });
    run(sim, 5);
    const state = sim.getState() as SimState;
    const saved = JSON.parse(JSON.stringify(encodeHistory(state))) as {
      series: { kind: string; columns: unknown[] }[];
    };
    const reload = () => {
      state.latencyHistory = new Map();
      const history = parseHistory(JSON.stringify(saved));
      if (!history) throw new Error('history refused');
      restoreHistory(state, history);
      return state.latencyHistory.get('website')?.at(-1);
    };
    expect(reload()?.users).toBe(2345);
    for (const series of saved.series) if (series.kind === 'latency') series.columns.pop();
    expect(reload()?.users).toBeNull();
    expect(reload()?.servedPerSecond).toBeGreaterThanOrEqual(0);
  });
});
