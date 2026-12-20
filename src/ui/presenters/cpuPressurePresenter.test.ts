import { describe, expect, it } from 'vitest';

import { ladderStage1 } from '../../sim/scenarios/ladder';
import { run, TEST_SEED, testSimulation } from '../../sim/testing';
import { cpuPressure, groupPressureTooltip, liveCpu, pressureTooltip } from './cpuPressurePresenter';
import { groupLineTooltip } from './linePresenter';

describe('CPU pressure notice (D152)', () => {
  it('names what it gets, what it wants, the full VM and who shares it', () => {
    const sim = testSimulation({ seed: TEST_SEED, scenario: ladderStage1 });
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
    const sim = testSimulation({ seed: TEST_SEED, scenario: ladderStage1 });
    sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users: 3000 });
    sim.dispatch({ type: 'setHost', nodeId: 'pg-1', vmId: 'vm-app-1' });
    run(sim, 40);
    sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users: 100 });
    // The line drains first, then the notice holds, then clears.
    run(sim, 60);
    expect(cpuPressure(sim.getState(), 'app-1')).toBeUndefined();
  });
});

describe('CPU pressure bar, live (D166)', () => {
  it('blends the last second with the current one, and gives only its CPU on hover', () => {
    const sim = testSimulation({ seed: TEST_SEED, scenario: ladderStage1 });
    sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users: 3000 });
    sim.dispatch({ type: 'setHost', nodeId: 'pg-1', vmId: 'vm-app-1' });
    run(sim, 40.5);
    const { got, wanted } = liveCpu(sim.getState(), 'app-1');
    expect(got).toBeGreaterThan(0);
    expect(got).toBeLessThanOrEqual(wanted);
    // Its VM has 2 vCPUs: the app can't get more.
    expect(got).toBeLessThanOrEqual(2 + 1e-9);
    expect(pressureTooltip(sim.getState(), 'app-1')).toMatch(/^CPU pressure: gets \d\.\d of \d+\.\d vCPU$/);
  });
});

describe('collapsed group tooltips (D166)', () => {
  it('give only the count', () => {
    expect(groupPressureTooltip({ affected: 2, members: 4 })).toBe('CPU pressure: 2 of 4 starving');
    expect(groupLineTooltip({ affected: 1, members: 3 })).toBe('Waiting lines: 1 of 3 at least half full');
  });
});
