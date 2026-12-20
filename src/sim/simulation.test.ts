import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from './config';
import { emptyScenario } from './scenarios/starter';
import { Simulation } from './simulation';
import { run, starterSim, testSimulation } from './testing';

/** A comparable fingerprint of everything random-dependent in the state. */
const fingerprint = (sim: Simulation) => {
  const { packets, outcomes, metrics, tick } = sim.getState();
  return JSON.stringify({ packets, outcomes, metrics, tick });
};

const scriptedRun = (seed: number) => {
  const sim = starterSim(seed);
  run(sim, 3);
  sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: false });
  sim.dispatch({ type: 'setNodeUp', nodeId: 'pg-1', up: false });
  run(sim, 7);
  return fingerprint(sim);
};

describe('Simulation', () => {
  it('is deterministic: same seed and commands give the same world', () => {
    expect(scriptedRun(99)).toBe(scriptedRun(99));
  });

  it('diverges with a different seed', () => {
    expect(scriptedRun(99)).not.toBe(scriptedRun(100));
  });

  it('runs fixed ticks and carries leftover time to the next advance', () => {
    const sim = testSimulation({ seed: 1 });
    const half = SIM_CONFIG.tickSeconds / 2;
    expect(sim.advance(half)).toBe(0);
    expect(sim.advance(half)).toBe(1);
    expect(sim.advance(SIM_CONFIG.tickSeconds * 10)).toBe(10);
  });

  it('caps the ticks of a single advance and drops the backlog', () => {
    const sim = testSimulation({ seed: 1 });
    expect(sim.advance(3600)).toBe(SIM_CONFIG.maxTicksPerAdvance);
    expect(sim.advance(0)).toBe(0);
  });

  it('notifies subscribers only when something visible changed', () => {
    const sim = testSimulation({ seed: 1, scenario: emptyScenario });
    let calls = 0;
    const unsubscribe = sim.subscribe(() => calls++);
    sim.step();
    expect(calls).toBe(0);
    sim.dispatch({ type: 'addNode', componentType: 'redis', position: { x: 0, y: 0 }, host: 'new' });
    expect(calls).toBe(1);
    unsubscribe();
    sim.dispatch({ type: 'addNode', componentType: 'redis', position: { x: 0, y: 0 }, host: 'new' });
    expect(calls).toBe(1);
  });

  it('reports command errors without changing the world', () => {
    const sim = starterSim();
    const revision = sim.revision;
    expect(sim.dispatch({ type: 'connect', source: 'website', target: 'pg-1' }).ok).toBe(false);
    expect(sim.revision).toBe(revision);
  });
});
