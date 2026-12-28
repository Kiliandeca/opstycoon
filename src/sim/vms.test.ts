import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from './config';
import { emptyScenario } from './scenarios/starter';
import { Simulation } from './simulation';
import { createSave, parseSave } from './save';
import { giveTechPoints, run, runAndCollect, runUntilStarted, starterSim, testSimulation } from './testing';
import type { SimState, VmSizeId } from './types';
import { vmUsage } from './resources';
import { isRunning } from './vms';

const origin = { x: 0, y: 0 };

describe('VMs (D033 to D039)', () => {
  it('lays out the starter on a realistic mix of VMs, both Postgres sharing db-1 (D039)', () => {
    const state = starterSim().getState();
    const host = (id: string) => state.vms.get(state.nodes.get(id)?.vmId ?? '')?.name;
    expect(host('lb')).toBe('lb-1');
    expect(host('app-3')).toBe('app-3');
    expect(host('redis')).toBe('app-3');
    expect(host('pg-1')).toBe('db-1');
    expect(host('pg-2')).toBe('db-1');
    expect(state.nodes.get('website')?.vmId).toBeNull();
  });

  it('places a component on the picked VM or a new one, and requires a pick (D035)', () => {
    const sim = testSimulation({ seed: 1, scenario: emptyScenario });
    expect(sim.dispatch({ type: 'addNode', componentType: 'redis', position: origin }).ok).toBe(false);
    expect(sim.dispatch({ type: 'addNode', componentType: 'redis', position: origin, host: 'new' }).ok).toBe(
      true,
    );
    const [vm] = sim.getState().vms.values();
    if (!vm) throw new Error('no vm');
    sim.dispatch({ type: 'addNode', componentType: 'postgres', position: origin, host: vm.id });
    expect(sim.getState().vms.size).toBe(1);
    expect([...sim.getState().nodes.values()].every((n) => n.vmId === vm.id)).toBe(true);
    expect(
      sim.dispatch({ type: 'addNode', componentType: 'postgres', position: origin, host: 'nope' }).ok,
    ).toBe(false);
    // A website needs no host (D039).
    expect(sim.dispatch({ type: 'addNode', componentType: 'website', position: origin }).ok).toBe(true);
  });

  it('creates a new VM with the size picked, if it is unlocked (D200)', () => {
    const sim = new Simulation({ seed: 1, scenario: emptyScenario });
    const add = (size?: VmSizeId) =>
      sim.dispatch({ type: 'addNode', componentType: 'redis', position: origin, host: 'new', size });
    expect(add('2c-8g').ok).toBe(false);
    // A refusal leaves nothing behind.
    expect(sim.getState().vms.size).toBe(0);
    expect(sim.getState().nodes.size).toBe(0);
    giveTechPoints(sim);
    sim.dispatch({ type: 'unlockTech', techId: 'vm2' });
    expect(add('2c-8g').ok).toBe(true);
    expect(add().ok).toBe(true);
    expect([...sim.getState().vms.values()].map((vm) => vm.size)).toEqual([
      '2c-8g',
      SIM_CONFIG.resources.defaultVmSize,
    ]);
  });

  describe('a new VM (D201)', () => {
    const { vmProvisionSeconds, vmBootSeconds, installSeconds, startSeconds } = SIM_CONFIG.resources;
    const placed = () => {
      const sim = testSimulation({ seed: 1, scenario: emptyScenario });
      sim.dispatch({ type: 'addNode', componentType: 'redis', position: origin, host: 'new' });
      const [vm] = sim.getState().vms.values();
      const [node] = sim.getState().nodes.values();
      if (!vm || !node) throw new Error('nothing placed');
      return { sim, vm, node };
    };

    it('is provisioned, then boots, before its component installs and starts', () => {
      const { sim, vm, node } = placed();
      expect(vm).toMatchObject({ up: false, booting: { provisioning: vmProvisionSeconds } });
      // Nothing runs on it yet, not even its OS.
      expect(vmUsage(sim.getState(), vm.id)).toMatchObject({ os: { cpuCores: 0, memoryMb: 0 } });
      run(sim, vmProvisionSeconds + 1);
      expect(vm.up).toBe(false);
      expect(vm.booting?.provisioning).toBeUndefined();
      expect(vmUsage(sim.getState(), vm.id)?.os.cpuCores).toBeGreaterThan(0);
      expect(node.starting?.installing).toBe(installSeconds);
      run(sim, vmBootSeconds);
      expect(vm.up).toBe(true);
      expect(node.starting?.installing).toBeLessThan(installSeconds);
      expect(isRunning(sim.getState(), node)).toBe(false);
      run(sim, installSeconds + startSeconds.redis + 0.5);
      expect(isRunning(sim.getState(), node)).toBe(true);
    });

    it('can be resized while provisioned, without starting over, but not stopped or killed', () => {
      const { sim, vm } = placed();
      run(sim, 2);
      const left = vm.booting?.provisioning;
      expect(sim.dispatch({ type: 'stopVm', vmId: vm.id }).ok).toBe(false);
      expect(sim.dispatch({ type: 'setVmUp', vmId: vm.id, up: false }).ok).toBe(false);
      expect(sim.dispatch({ type: 'setVmSize', vmId: vm.id, size: '2c-8g' }).ok).toBe(true);
      expect(vm.size).toBe('2c-8g');
      expect(vm.booting?.provisioning).toBe(left);
    });

    it('is not provisioned again by a reboot', () => {
      const { sim, vm } = placed();
      runUntilStarted(sim);
      sim.dispatch({ type: 'setVmUp', vmId: vm.id, up: false });
      sim.dispatch({ type: 'setVmUp', vmId: vm.id, up: true });
      expect(vm.booting).toEqual({ remaining: vmBootSeconds, total: vmBootSeconds });
    });
  });

  it('takes down everything on a killed VM, and brings it back on reboot (shared fate, D038)', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setVmUp', vmId: 'vm-app-3', up: false });
    const state = sim.getState();
    const node = (id: string) => {
      const n = state.nodes.get(id);
      if (!n) throw new Error(id);
      return n;
    };
    expect(isRunning(state, node('app-3'))).toBe(false);
    expect(isRunning(state, node('redis'))).toBe(false);
    expect(isRunning(state, node('app-1'))).toBe(true);
    // The process itself didn't crash: repairing the VM is enough.
    expect(node('redis').up).toBe(true);
    // Redis is only a cache for the starter app (D051): reads skip it while it's down.
    const outcomes = runAndCollect(sim, 5);
    expect(outcomes.some((o) => o.nodeId === 'redis')).toBe(false);

    // Reboot (D116): the VM boots first, then its components start (D109).
    sim.dispatch({ type: 'setVmUp', vmId: 'vm-app-3', up: true });
    expect(state.vms.get('vm-app-3')?.up).toBe(false);
    expect(state.vms.get('vm-app-3')?.booting?.remaining).toBe(SIM_CONFIG.resources.vmBootSeconds);
    run(sim, SIM_CONFIG.resources.vmBootSeconds + 0.1);
    expect(state.vms.get('vm-app-3')?.up).toBe(true);
    expect(isRunning(state, node('redis'))).toBe(false);
    expect(node('redis').starting?.kind).toBe('start');
    runUntilStarted(sim);
    expect(isRunning(state, node('redis'))).toBe(true);
  });

  it('keeps a component killed on its own down when its VM is repaired', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setNodeUp', nodeId: 'redis', up: false });
    sim.dispatch({ type: 'setVmUp', vmId: 'vm-app-3', up: false });
    sim.dispatch({ type: 'setVmUp', vmId: 'vm-app-3', up: true });
    runUntilStarted(sim);
    const state = sim.getState();
    expect(isRunning(state, state.nodes.get('app-3') ?? never())).toBe(true);
    expect(isRunning(state, state.nodes.get('redis') ?? never())).toBe(false);
  });

  it('loses the whole Postgres cluster when db-1 dies: no replica to promote', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setVmUp', vmId: 'vm-db', up: false });
    expect(sim.dispatch({ type: 'promote', nodeId: 'pg-2' }).ok).toBe(false);
    const outcomes = runAndCollect(sim, 5);
    expect(outcomes.filter((o) => o.result === 'served' && o.kind === 'write')).toHaveLength(0);
  });

  it('lets a load balancer route around apps on a dead VM after its health checks', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setVmUp', vmId: 'vm-app-1', up: false });
    runAndCollect(sim, 5);
    const lb = sim.getState().nodes.get('lb');
    if (lb?.type !== 'loadBalancer') throw new Error('lb');
    expect(lb.backends['app-1']?.healthy).toBe(false);
    expect(lb.backends['app-2']?.healthy).toBe(true);
  });

  it('moves a component to another VM, then it survives its old VM (D155)', () => {
    const sim = starterSim();
    expect(sim.dispatch({ type: 'setHost', nodeId: 'pg-2', vmId: 'vm-app-2' }).ok).toBe(true);
    runUntilStarted(sim);
    sim.dispatch({ type: 'setVmUp', vmId: 'vm-db', up: false });
    // pg-2 survived on its new VM: it can take over.
    expect(sim.dispatch({ type: 'promote', nodeId: 'pg-2' }).ok).toBe(true);
    expect(sim.dispatch({ type: 'setHost', nodeId: 'website', vmId: 'vm-app-2' }).ok).toBe(false);
    expect(sim.dispatch({ type: 'setHost', nodeId: 'pg-2', vmId: 'nope' }).ok).toBe(false);
  });

  it('brings a former primary back as a replica when its VM returns after a promotion', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setHost', nodeId: 'pg-2', vmId: 'vm-app-2' });
    runUntilStarted(sim);
    sim.dispatch({ type: 'setVmUp', vmId: 'vm-db', up: false });
    sim.dispatch({ type: 'promote', nodeId: 'pg-2' });
    run(sim, SIM_CONFIG.resources.promoteSeconds + 0.1);
    sim.dispatch({ type: 'setVmUp', vmId: 'vm-db', up: true });
    const pg1 = sim.getState().nodes.get('pg-1');
    expect(pg1?.type === 'postgres' && pg1.role).toBe('replica');
  });

  it('deletes a VM only when it is empty (D038)', () => {
    const sim = starterSim();
    const result = sim.dispatch({ type: 'removeVm', vmId: 'vm-db' });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('2 components') as unknown });
    sim.dispatch({ type: 'createVm' });
    const empty = [...sim.getState().vms.values()].find((vm) => vm.name === 'vm-6');
    if (!empty) throw new Error('no new vm');
    expect(sim.dispatch({ type: 'removeVm', vmId: empty.id }).ok).toBe(true);
    // Deleting a component leaves its VM.
    sim.dispatch({ type: 'removeNode', nodeId: 'lb' });
    expect(sim.getState().vms.has('vm-lb')).toBe(true);
  });

  it('renames a VM with hostname rules and unique names (D038)', () => {
    const sim = starterSim();
    expect(sim.dispatch({ type: 'renameVm', vmId: 'vm-db', name: 'Postgres-Box' }).ok).toBe(true);
    expect(sim.getState().vms.get('vm-db')?.name).toBe('postgres-box');
    expect(sim.dispatch({ type: 'renameVm', vmId: 'vm-db', name: 'lb-1' }).ok).toBe(false);
    expect(sim.dispatch({ type: 'renameVm', vmId: 'vm-db', name: '-bad' }).ok).toBe(false);
    expect(sim.dispatch({ type: 'renameVm', vmId: 'vm-db', name: 'a b' }).ok).toBe(false);
  });

  it('puts new VMs in free slots, never on top of another box', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'createVm' });
    sim.dispatch({ type: 'createVm' });
    const positions = [...sim.getState().vms.values()].map((vm) => `${vm.position.x},${vm.position.y}`);
    expect(new Set(positions).size).toBe(positions.length);
  });

  describe('Random host (D050, D200)', () => {
    const addRedis = (sim: Simulation) => {
      expect(
        sim.dispatch({ type: 'addNode', componentType: 'redis', position: origin, host: 'random' }).ok,
      ).toBe(true);
      return [...sim.getState().nodes.values()].at(-1) ?? never();
    };

    it('places on a random running VM, spreading over all of them', () => {
      const sim = starterSim();
      sim.dispatch({ type: 'setVmUp', vmId: 'vm-db', up: false });
      const vmCount = sim.getState().vms.size;
      const used = new Set<string>();
      for (let i = 0; i < 40; i++) used.add(addRedis(sim).vmId ?? never());
      expect(sim.getState().vms.size).toBe(vmCount);
      expect(used.has('vm-db')).toBe(false);
      expect(used.size).toBe(vmCount - 1);
    });

    it('creates a new VM when none is running', () => {
      const sim = starterSim();
      for (const vmId of sim.getState().vms.keys()) sim.dispatch({ type: 'setVmUp', vmId, up: false });
      const before = sim.getState().vms.size;
      const node = addRedis(sim);
      expect(sim.getState().vms.size).toBe(before + 1);
      expect(sim.getState().vms.get(node.vmId ?? never())?.booting).toBeDefined();
      // The next one goes to that VM, on its way up, not to another new one (D201).
      expect(addRedis(sim).vmId).toBe(node.vmId);
    });

    it('is deterministic for a given seed', () => {
      const picks = () => {
        const sim = starterSim();
        return Array.from({ length: 10 }, () => addRedis(sim).vmId);
      };
      expect(picks()).toEqual(picks());
    });
  });
});

describe('VM reboot (D116)', () => {
  it('a resize stops the VM for 1 s, then boots it; Kill during the stop leaves it down (D123)', () => {
    const sim = starterSim();
    runUntilStarted(sim);
    const vmId = [...sim.getState().vms.keys()][0] ?? '';
    const vm = () => sim.getState().vms.get(vmId);
    const size = vm()?.size === '4c-8g' ? '2c-8g' : '4c-8g';
    sim.dispatch({ type: 'setVmSize', vmId, size });
    expect(vm()).toMatchObject({ up: false, stopping: { remaining: SIM_CONFIG.resources.vmStopSeconds } });
    expect(vm()?.booting).toBeUndefined();
    // Reboot while stopping changes nothing: it boots on its own.
    sim.dispatch({ type: 'setVmUp', vmId, up: true });
    expect(vm()?.booting).toBeUndefined();

    run(sim, SIM_CONFIG.resources.vmStopSeconds + 0.05);
    expect(vm()?.stopping).toBeUndefined();
    expect(vm()?.booting?.remaining).toBeGreaterThan(SIM_CONFIG.resources.vmBootSeconds - 0.1);

    runUntilStarted(sim);
    expect(vm()?.up).toBe(true);

    sim.dispatch({ type: 'setVmSize', vmId, size: '1c-2g' });
    sim.dispatch({ type: 'setVmUp', vmId, up: false });
    run(sim, 3);
    expect(vm()).toMatchObject({ up: false });
    expect(vm()?.stopping ?? vm()?.booting).toBeUndefined();
  });

  it('a resize while booting starts the boot over (D118)', () => {
    const sim = starterSim();
    runUntilStarted(sim);
    const vmId = [...sim.getState().vms.keys()][0] ?? '';
    sim.dispatch({ type: 'setVmUp', vmId, up: false });
    sim.dispatch({ type: 'setVmUp', vmId, up: true });
    run(sim, 6);
    expect(sim.getState().vms.get(vmId)?.booting?.remaining).toBeCloseTo(4, 1);

    const size = sim.getState().vms.get(vmId)?.size === '4c-8g' ? '2c-8g' : '4c-8g';
    sim.dispatch({ type: 'setVmSize', vmId, size });
    const booting = sim.getState().vms.get(vmId)?.booting;
    expect(booting?.remaining).toBe(SIM_CONFIG.resources.vmBootSeconds);
    expect(sim.getState().vms.get(vmId)?.up).toBe(false);
  });

  it('keeps a VM booting across a save, and lets a kill cancel the boot', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setVmUp', vmId: 'vm-app-3', up: false });
    sim.dispatch({ type: 'setVmUp', vmId: 'vm-app-3', up: true });
    run(sim, 4);
    const parsed = parseSave(JSON.stringify(createSave(sim.getState() as SimState)));
    if (!parsed.ok) throw new Error(parsed.error);
    const loaded = starterSim();
    loaded.dispatch({ type: 'loadSave', save: parsed.save });
    expect(loaded.getState().vms.get('vm-app-3')?.booting?.remaining).toBeCloseTo(6, 1);

    sim.dispatch({ type: 'setVmUp', vmId: 'vm-app-3', up: false });
    expect(sim.getState().vms.get('vm-app-3')?.booting).toBeUndefined();
    run(sim, SIM_CONFIG.resources.vmBootSeconds);
    expect(sim.getState().vms.get('vm-app-3')?.up).toBe(false);
  });
});

describe('Auto reboot (D167)', () => {
  const { vmAutoRebootSeconds, vmBootSeconds } = SIM_CONFIG.resources;
  const vmId = 'vm-app-1';
  const unlock = (sim: Simulation) => sim.dispatch({ type: 'unlockTech', techId: 'vmAutoReboot' });
  const kill = (sim: Simulation) => sim.dispatch({ type: 'setVmUp', vmId, up: false });
  const vmOf = (sim: Simulation) => sim.getState().vms.get(vmId) ?? never();

  it('leaves a dead VM down until it is unlocked', () => {
    const sim = starterSim();
    kill(sim);
    run(sim, vmAutoRebootSeconds + vmBootSeconds + 5);
    expect(vmOf(sim)).toMatchObject({ up: false });
    expect(vmOf(sim).autoReboot).toBeUndefined();
    // Unlocked while it's already down: it waits from now.
    expect(unlock(sim).ok).toBe(true);
    run(sim, 1);
    expect(vmOf(sim).autoReboot?.remaining).toBeCloseTo(vmAutoRebootSeconds - 1, 5);
  });

  it('leaves a VM the player stopped down, until they start it (D187)', () => {
    const sim = starterSim();
    unlock(sim);
    expect(sim.dispatch({ type: 'stopVm', vmId })).toEqual({ ok: true });
    expect(sim.dispatch({ type: 'stopVm', vmId }).ok).toBe(false);
    run(sim, vmAutoRebootSeconds + vmBootSeconds + 5);
    expect(vmOf(sim)).toMatchObject({ up: false, stopped: true });
    sim.dispatch({ type: 'setVmUp', vmId, up: true });
    expect(vmOf(sim).stopped).toBeUndefined();
    runUntilStarted(sim);
    expect(vmOf(sim).up).toBe(true);
    // Killed after that, it's a failure again: it reboots on its own.
    kill(sim);
    run(sim, 1);
    expect(vmOf(sim).autoReboot).toBeDefined();
  });

  it('boots a dead VM after the wait, then starts what ran on it', () => {
    const sim = starterSim();
    unlock(sim);
    kill(sim);
    run(sim, vmAutoRebootSeconds - 0.5);
    expect(vmOf(sim).booting).toBeUndefined();
    run(sim, 1);
    expect(vmOf(sim).autoReboot).toBeUndefined();
    expect(vmOf(sim).booting?.remaining).toBeCloseTo(vmBootSeconds - 0.5, 1);
    runUntilStarted(sim);
    expect(isRunning(sim.getState(), sim.getState().nodes.get('app-1') ?? never())).toBe(true);
  });

  it('starts a new wait each time it dies, even while booting', () => {
    const sim = starterSim();
    unlock(sim);
    kill(sim);
    run(sim, vmAutoRebootSeconds + 3);
    expect(vmOf(sim).booting).toBeDefined();
    kill(sim);
    run(sim, 1);
    expect(vmOf(sim).autoReboot?.remaining).toBeCloseTo(vmAutoRebootSeconds - 1, 5);
  });

  it('lets the player reboot it sooner, and leaves a resize alone', () => {
    const sim = starterSim();
    unlock(sim);
    kill(sim);
    run(sim, 1);
    sim.dispatch({ type: 'setVmUp', vmId, up: true });
    expect(vmOf(sim).autoReboot).toBeUndefined();
    expect(vmOf(sim).booting).toBeDefined();
    runUntilStarted(sim);
    sim.dispatch({ type: 'setVmSize', vmId, size: '4c-16g' });
    run(sim, 0.5);
    expect(vmOf(sim).stopping).toBeDefined();
    expect(vmOf(sim).autoReboot).toBeUndefined();
  });

  it('leaves a waiting VM down when it is unlearned (D168)', () => {
    const sim = starterSim();
    unlock(sim);
    kill(sim);
    run(sim, 2);
    sim.dispatch({ type: 'unlearnTech', techId: 'vmAutoReboot' });
    run(sim, vmAutoRebootSeconds + 1);
    expect(vmOf(sim).autoReboot).toBeUndefined();
    expect(vmOf(sim).booting).toBeUndefined();
    expect(vmOf(sim).up).toBe(false);
  });

  it('keeps the wait and the unlock across a save', () => {
    const sim = starterSim();
    unlock(sim);
    kill(sim);
    run(sim, 2);
    const parsed = parseSave(JSON.stringify(createSave(sim.getState() as SimState)));
    if (!parsed.ok) throw new Error(parsed.error);
    const loaded = starterSim();
    loaded.dispatch({ type: 'loadSave', save: parsed.save });
    expect(vmOf(loaded).autoReboot?.remaining).toBeCloseTo(vmAutoRebootSeconds - 2, 5);
    runUntilStarted(loaded);
    expect(vmOf(loaded).up).toBe(true);
  });
});

function never(): never {
  throw new Error('missing');
}
