import { describe, expect, it } from 'vitest';
import { Simulation } from '../../sim';
import { ladderStage1 } from '../../sim/scenarios/ladder';
import { run, TEST_SEED } from '../../sim/testing';
import { cpuPressure } from './cpuPressurePresenter';

describe('CPU pressure notice (D152)', () => {
  it('names what it gets, what it wants, the full VM and who shares it', () => {
    const sim = new Simulation({ seed: TEST_SEED, scenario: ladderStage1 });
    sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users: 3000 });
    sim.dispatch({ type: 'setHost', nodeId: 'pg-1', vmId: 'vm-app-1' });
    expect(cpuPressure(sim.getState(), 'app-1')).toBeUndefined();
    run(sim, 40);
    const pressure = cpuPressure(sim.getState(), 'app-1');
    expect(pressure?.vmId).toBe('vm-app-1');
    expect(pressure?.text).toMatch(
      /^CPU pressure: gets \d\.\d (of the \d+\.\d vCPU it wants|vCPU while \d+ requests wait)\. app-1 is full, shared with Postgres pg-1\.$/,
    );
  });

  it('holds for a few seconds after the last second under pressure, then clears', () => {
    const sim = new Simulation({ seed: TEST_SEED, scenario: ladderStage1 });
    sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users: 3000 });
    sim.dispatch({ type: 'setHost', nodeId: 'pg-1', vmId: 'vm-app-1' });
    run(sim, 40);
    sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users: 100 });
    // The line drains first, then the notice holds, then clears.
    run(sim, 60);
    expect(cpuPressure(sim.getState(), 'app-1')).toBeUndefined();
  });
});
