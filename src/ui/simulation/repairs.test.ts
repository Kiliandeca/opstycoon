import { describe, expect, it } from 'vitest';
import { starterSim } from '../../sim/testing';
import { REPAIR_DURATION_MS, REPAIRED_FLASH_MS, RepairQueue, type RepairClock } from './repairs';

/** Clock driven by the test: `advance(ms)` fires the timers that are due. */
function manualClock() {
  let now = 0;
  let nextHandle = 1;
  const timers = new Map<number, { at: number; callback: () => void }>();
  const clock: RepairClock = {
    now: () => now,
    setTimeout: (callback, ms) => {
      const handle = nextHandle++;
      timers.set(handle, { at: now + ms, callback });
      return handle;
    },
    clearTimeout: (handle) => timers.delete(handle as number),
  };
  const advance = (ms: number) => {
    now += ms;
    for (const [handle, timer] of [...timers]) {
      if (timer.at > now) continue;
      timers.delete(handle);
      timer.callback();
    }
  };
  return { clock, advance };
}

describe('RepairQueue (D095)', () => {
  it('brings a node back only after the repair duration', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: false });
    const { clock, advance } = manualClock();
    const repairs = new RepairQueue(sim, clock);

    expect(repairs.start({ kind: 'node', id: 'app-1' })).toBe(true);
    advance(REPAIR_DURATION_MS - 1);
    expect(sim.getState().nodes.get('app-1')?.up).toBe(false);
    expect(repairs.startedAt({ kind: 'node', id: 'app-1' })).toBe(0);

    advance(1);
    expect(sim.getState().nodes.get('app-1')?.up).toBe(true);
    expect(repairs.startedAt({ kind: 'node', id: 'app-1' })).toBeNull();
  });

  it("can't be restarted or cancelled while running", () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: false });
    const { clock, advance } = manualClock();
    const repairs = new RepairQueue(sim, clock);

    repairs.start({ kind: 'node', id: 'app-1' });
    advance(3000);
    expect(repairs.start({ kind: 'node', id: 'app-1' })).toBe(false);
    advance(REPAIR_DURATION_MS - 3000);
    expect(sim.getState().nodes.get('app-1')?.up).toBe(true);
  });

  it('repairs a VM', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setVmUp', vmId: 'vm-app-3', up: false });
    const { clock, advance } = manualClock();
    const repairs = new RepairQueue(sim, clock);

    repairs.start({ kind: 'vm', id: 'vm-app-3' });
    advance(REPAIR_DURATION_MS);
    expect(sim.getState().vms.get('vm-app-3')?.up).toBe(true);
  });

  it('drops a repair when another world is loaded', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: false });
    const save = sim.save();
    const { clock, advance } = manualClock();
    const repairs = new RepairQueue(sim, clock);

    repairs.start({ kind: 'node', id: 'app-1' });
    sim.dispatch({ type: 'loadSave', save });
    expect(repairs.startedAt({ kind: 'node', id: 'app-1' })).toBeNull();
    advance(REPAIR_DURATION_MS);
    expect(sim.getState().nodes.get('app-1')?.up).toBe(false);
  });
});

describe('RepairQueue flash (D095)', () => {
  it('flashes a repaired target for REPAIRED_FLASH_MS', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: false });
    const { clock, advance } = manualClock();
    const repairs = new RepairQueue(sim, clock);
    const target = { kind: 'node', id: 'app-1' } as const;

    repairs.start(target);
    expect(repairs.justRepaired(target)).toBe(false);
    advance(REPAIR_DURATION_MS);
    expect(repairs.justRepaired(target)).toBe(true);
    advance(REPAIRED_FLASH_MS);
    expect(repairs.justRepaired(target)).toBe(false);
  });
});
