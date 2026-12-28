import { describe, expect, it } from 'vitest';
import type { Simulation } from '../../sim';
import { run, runUntilStarted, starterSim } from '../../sim/testing';
import type { UpgradeId } from '../../sim/techTree';
import { syncVmNodes } from '../diagram/vmFlowMapping';
import { arrivingOnVm, isInstalledOn, presentVmBars, presentVmUsage, VM_BARS_SECONDS } from './vmPresenter';

const TO = 'vm-app-2';

/** Move the load balancer to another VM, and list what each VM shows of it, phase by phase. */
function phases(...unlocked: UpgradeId[]): string[] {
  const sim: Simulation = starterSim();
  for (const techId of unlocked) sim.dispatch({ type: 'unlockTech', techId });
  sim.dispatch({ type: 'setHost', nodeId: 'lb', vmId: TO });
  const seen: string[] = [];
  let boxes = syncVmNodes([], sim.getState());
  for (let i = 0; i < 3000; i++) {
    const state = sim.getState();
    const lb = state.nodes.get('lb');
    if (!lb) throw new Error('missing lb');
    const ghost = arrivingOnVm(state, TO).includes(lb);
    const phase =
      lb.vmId === TO ? 'moved' : !ghost ? 'no copy' : isInstalledOn(lb, TO) ? 'installed' : 'in progress';
    const next = syncVmNodes(boxes, state);
    if (seen.at(-1) !== phase) {
      // The new VM's box is redrawn as its copy changes, without waiting for its own changes.
      const box = (list: typeof boxes) => list.find((each) => each.id === TO);
      if (seen.length > 0) expect(box(next)).not.toBe(box(boxes));
      seen.push(phase);
    }
    boxes = next;
    if (phase === 'moved') break;
    sim.step();
  }
  return seen;
}

describe('a component moving to another VM', () => {
  it('keeps its installed copy on the new VM while the old one drains and stops (D189)', () => {
    expect(phases('rolloutGraceful')).toEqual(['in progress', 'installed', 'moved']);
  });

  it('starts there beside the old one with Rollout III', () => {
    expect(phases('rolloutGraceful', 'rolloutStartFirst')).toEqual(['in progress', 'moved']);
  });

  it('has nothing there before it stops without Rollout II', () => {
    expect(phases()).toEqual(['no copy', 'moved']);
  });
});

describe('the bars of a VM box (D208)', () => {
  it('change at most once per period, to the highest of the last one', () => {
    const sim = starterSim();
    runUntilStarted(sim);
    run(sim, 20);
    let shown = '';
    let changes = 0;
    let liveChanges = 0;
    let live = '';
    const seconds = 60;
    for (let i = 0; i < seconds; i++) {
      run(sim, 1);
      const state = sim.getState();
      const bars = presentVmBars(state, TO);
      const now = presentVmUsage(state, TO);
      if (!bars || !now) throw new Error('missing usage');
      const end = Math.floor(state.time / VM_BARS_SECONDS + 1e-6) * VM_BARS_SECONDS;
      const period = (state.vmHistory.get(TO) ?? []).filter(
        ({ time }) => time > end - VM_BARS_SECONDS + 1e-6 && time <= end + 1e-6,
      );
      expect(period.length).toBeGreaterThanOrEqual(VM_BARS_SECONDS - 1);
      const peak = Math.max(...period.map(({ cpuCores, vcpus }) => (cpuCores ?? 0) / vcpus));
      expect(bars.cpuPercent).toBe(Math.round(Math.min(1, peak) * 100));
      if (`${bars.cpuPercent}:${bars.memoryPercent}` !== shown) changes++;
      if (`${now.cpuPercent}:${now.memoryPercent}` !== live) liveChanges++;
      shown = `${bars.cpuPercent}:${bars.memoryPercent}`;
      live = `${now.cpuPercent}:${now.memoryPercent}`;
    }
    expect(changes).toBeLessThanOrEqual(seconds / VM_BARS_SECONDS + 1);
    expect(liveChanges).toBeGreaterThan(changes * 2);
  });

  it('are live while it boots, and gone while it is down', () => {
    const sim = starterSim();
    runUntilStarted(sim);
    run(sim, 20);
    sim.dispatch({ type: 'setVmUp', vmId: TO, up: false });
    expect(presentVmBars(sim.getState(), TO)).toEqual(presentVmUsage(sim.getState(), TO));
    sim.dispatch({ type: 'setVmUp', vmId: TO, up: true });
    run(sim, 3);
    expect(presentVmBars(sim.getState(), TO)).toEqual(presentVmUsage(sim.getState(), TO));
  });
});
