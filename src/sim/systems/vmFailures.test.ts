import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../config';
import { parseSave } from '../save';
import type { Simulation } from '../simulation';
import { run, starterSim } from '../testing';
import type { SimState, Vm } from '../types';
import { advanceVmFailures } from './vmFailures';

const { everySeconds, fromVms } = SIM_CONFIG.vmFailures;
const { vmBootSeconds, vmAutoRebootSeconds } = SIM_CONFIG.resources;

const world = (sim: Simulation) => sim.getState() as SimState;
const vms = (sim: Simulation): Vm[] => [...world(sim).vms.values()];

/** The starter world, 5 VMs, where VMs may fail. */
function failingSim(seed?: number): Simulation {
  const sim = starterSim(seed);
  world(sim).vmsNeverFail = false;
  return sim;
}

/** Seconds until a VM fails, running only this step, or null if none does within `max`. */
function untilFailure(sim: Simulation, max = everySeconds * 10): { vm: Vm; seconds: number } | null {
  for (let seconds = 1; seconds <= max; seconds++) {
    advanceVmFailures(world(sim), 1);
    const vm = vms(sim).find((each) => !each.up && each.failed);
    if (vm) return { vm, seconds };
  }
  return null;
}

function failOne(sim: Simulation): Vm {
  const failure = untilFailure(sim);
  if (!failure) throw new Error('No VM failed');
  return failure.vm;
}

/** Up again at once, without the boot. */
function revive(vm: Vm): void {
  vm.up = true;
  delete vm.failed;
}

describe('VM failures (D204)', () => {
  it('hit each VM about once an hour', () => {
    const sim = failingSim();
    const count = vms(sim).length;
    const hits = new Map<string, number>();
    let seconds = 0;
    for (let i = 0; i < 300; i++) {
      const failure = untilFailure(sim);
      if (!failure) throw new Error('No VM failed');
      seconds += failure.seconds;
      hits.set(failure.vm.id, (hits.get(failure.vm.id) ?? 0) + 1);
      revive(failure.vm);
    }
    const perVm = (seconds * count) / 300;
    expect(perVm / everySeconds).toBeGreaterThan(0.8);
    expect(perVm / everySeconds).toBeLessThan(1.2);
    expect(hits.size).toBe(count);
  });

  it('begin at 3 running VMs, and stay on with fewer', () => {
    const sim = failingSim();
    const [first, second, ...others] = vms(sim);
    if (!first || !second) throw new Error('No VMs');
    for (const vm of others) vm.up = false;
    expect(untilFailure(sim)).toBeNull();
    expect(world(sim).vmFailures).toBe(false);

    for (const vm of others.slice(0, fromVms - 2)) vm.up = true;
    advanceVmFailures(world(sim), 0);
    expect(world(sim).vmFailures).toBe(true);
    for (const vm of others) vm.up = false;
    expect(untilFailure(sim)).not.toBeNull();
  });

  it('can hit several VMs at once, whatever the state of the others', () => {
    const sim = failingSim();
    const first = failOne(sim);
    for (let i = 0; i < everySeconds * 10; i++) advanceVmFailures(world(sim), 1);
    expect(vms(sim).filter((vm) => vm.failed).length).toBeGreaterThan(1);
    expect(first.up).toBe(false);

    const together = failingSim();
    advanceVmFailures(world(together), everySeconds);
    expect(vms(together).every((vm) => vm.failed && !vm.up)).toBe(true);
  });

  it('take down everything on the VM until the player reboots it', () => {
    const sim = failingSim();
    const failed = failOne(sim);
    world(sim).vmsNeverFail = true;
    run(sim, 60);
    expect(failed).toMatchObject({ up: false, failed: true });
    sim.dispatch({ type: 'setVmUp', vmId: failed.id, up: true });
    run(sim, vmBootSeconds + 1);
    expect(failed.up).toBe(true);
    expect(failed.failed).toBeUndefined();
  });

  it('are repaired by Auto reboot', () => {
    const sim = failingSim();
    sim.dispatch({ type: 'unlockTech', techId: 'vmAutoReboot' });
    const failed = failOne(sim);
    world(sim).vmsNeverFail = true;
    run(sim, vmAutoRebootSeconds + vmBootSeconds + 1);
    expect(failed.up).toBe(true);
    expect(failed.failed).toBeUndefined();
  });

  it('happen in a running world, and the same way for the same seed', () => {
    const play = () => {
      const sim = failingSim(7);
      // Make one likely within the few seconds played.
      for (let i = 0; i < 20; i++) {
        run(sim, 1);
        advanceVmFailures(world(sim), everySeconds / 20);
      }
      return vms(sim).map((vm) => vm.failed ?? false);
    };
    expect(play()).toContain(true);
    expect(play()).toEqual(play());
  });

  it('survive a save, and older saves begin like a new world', () => {
    const sim = failingSim();
    const failed = failOne(sim);
    const other = starterSim();
    other.dispatch({ type: 'loadSave', save: sim.save() });
    expect(world(other).vmFailures).toBe(true);
    expect(world(other).vms.get(failed.id)).toMatchObject({ up: false, failed: true });

    const old = JSON.parse(JSON.stringify(sim.save())) as { world: { vmFailures?: boolean } };
    delete old.world.vmFailures;
    const parsed = parseSave(JSON.stringify(old));
    if (!parsed.ok) throw new Error(parsed.error);
    other.dispatch({ type: 'loadSave', save: parsed.save });
    expect(world(other).vmFailures).toBe(false);
  });
});
