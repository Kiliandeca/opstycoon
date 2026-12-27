import { describe, expect, it } from 'vitest';
import { vmUsage } from '../resources';
import { ladderStage1 } from '../scenarios/ladder';
import { Simulation } from '../simulation';
import { run, TEST_SEED, testSimulation } from '../testing';

function stage1(users: number, sharedVm: boolean): Simulation {
  const sim = testSimulation({ seed: TEST_SEED, scenario: ladderStage1 });
  sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users });
  if (sharedVm) sim.dispatch({ type: 'setHost', nodeId: 'pg-1', vmId: 'vm-app-1' });
  return sim;
}

const usageOf = (sim: Simulation, nodeId: string) =>
  vmUsage(sim.getState(), 'vm-app-1')?.nodes.find((row) => row.nodeId === nodeId);

describe('CPU pressure (D152)', () => {
  it('gives each component what it wants while its VM has room', () => {
    const sim = stage1(500, true);
    run(sim, 35);
    const app = usageOf(sim, 'app-1');
    expect(app?.cpuPressure).toBe(false);
    expect(app?.cpuUsedCores).toBeCloseTo(app?.cpuCores ?? -1, 1);
    expect(sim.getState().nodeHistory.get('app-1')?.at(-1)?.vcpus).toBe(2);
  });

  it('shows what each component on a full VM got against what it wanted', () => {
    const sim = stage1(3000, true);
    run(sim, 40);
    const state = sim.getState();
    const vm = vmUsage(state, 'vm-app-1');
    const app = usageOf(sim, 'app-1');
    const db = usageOf(sim, 'pg-1');
    expect(vm?.cpuStarved).toBe(true);
    expect(app?.cpuPressure).toBe(true);
    expect(app?.cpuUsedCores ?? 0).toBeLessThan((app?.cpuCores ?? 0) * 0.9);
    // Together they got at most the VM's 2 vCPU.
    expect((app?.cpuUsedCores ?? 0) + (db?.cpuUsedCores ?? 0)).toBeLessThanOrEqual(2.01);
    const sample = state.nodeHistory.get('app-1')?.at(-1);
    expect(sample?.cpuUsedCores ?? 0).toBeLessThan(sample?.cpuCores ?? 0);
  });

  it('is not pressure for an app alone on a VM with room', () => {
    const sim = stage1(1000, false);
    run(sim, 30);
    expect(usageOf(sim, 'app-1')?.cpuPressure).toBe(false);
  });
});
