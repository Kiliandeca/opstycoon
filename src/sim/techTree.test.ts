import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from './config';
import { parseSave } from './save';
import { basicScenario, emptyScenario } from './scenarios/starter';
import { vmUsage } from './resources';
import { VM_SIZES } from './resources';
import { Simulation } from './simulation';
import {
  canUnlock,
  isSizeUnlocked,
  isUnlocked,
  rolloutMode,
  sizeTechId,
  TECH_ROOT,
  TECH_TREE,
} from './techTree';
import { giveTechPoints, run, runUntilStarted, starterSim } from './testing';
import { isRunning } from './vms';

const { installSeconds, moveStopSeconds, startSeconds } = SIM_CONFIG.resources;

const nodeOf = (sim: ReturnType<typeof starterSim>, id: string) => {
  const node = sim.getState().nodes.get(id);
  if (!node) throw new Error(`missing ${id}`);
  return node;
};
const rowOf = (sim: ReturnType<typeof starterSim>, vmId: string, nodeId: string) =>
  vmUsage(sim.getState(), vmId)?.nodes.find((row) => row.nodeId === nodeId);

describe('the tech tree (D161 to D163)', () => {
  it('is one tree: one root, every other entry has exactly one parent in it', () => {
    const ids = new Set(TECH_TREE.map((tech) => tech.id));
    expect(ids.size).toBe(TECH_TREE.length);
    expect(TECH_TREE.filter((tech) => tech.parent === null).map((tech) => tech.id)).toEqual([TECH_ROOT]);
    for (const tech of TECH_TREE) if (tech.parent !== null) expect(ids.has(tech.parent)).toBe(true);
    // A built entry never sits under something not built: what's in the game is reachable.
    for (const tech of TECH_TREE) {
      const parent = TECH_TREE.find((other) => other.id === tech.parent);
      if (tech.status === 'built' && parent) expect(parent.status).toBe('built');
    }
  });

  it('unlocks an upgrade once its parent is unlocked; planned ones never', () => {
    const sim = starterSim();
    const state = () => sim.getState();
    expect(isUnlocked(state(), 'loadBalancer')).toBe(true);
    expect(canUnlock(state(), 'rolloutStartFirst').ok).toBe(false);
    expect(sim.dispatch({ type: 'unlockTech', techId: 'rolloutStartFirst' }).ok).toBe(false);
    expect(sim.dispatch({ type: 'unlockTech', techId: 'rolloutGraceful' }).ok).toBe(true);
    expect(isUnlocked(state(), 'rolloutGraceful')).toBe(true);
    expect(sim.dispatch({ type: 'unlockTech', techId: 'rolloutGraceful' }).ok).toBe(false);
    expect(sim.dispatch({ type: 'unlockTech', techId: 'rolloutStartFirst' }).ok).toBe(true);
    expect(sim.dispatch({ type: 'unlockTech', techId: 'tracing' }).ok).toBe(false);
    expect(sim.dispatch({ type: 'unlockTech', techId: 'nope' }).ok).toBe(false);
    expect(rolloutMode(state())).toBe('startFirst');
  });

  it('unlearns an upgrade with those after it, and nothing else (debug, D168)', () => {
    const sim = new Simulation({ seed: 1, scenario: basicScenario });
    giveTechPoints(sim);
    const unlearn = (techId: string) => sim.dispatch({ type: 'unlearnTech', techId }).ok;
    for (const techId of ['vm2', 'vm3', 'vm4', 'vmMemory1', 'rolloutGraceful']) {
      expect(sim.dispatch({ type: 'unlockTech', techId }).ok).toBe(true);
    }
    expect(unlearn('vm3')).toBe(true);
    expect([...sim.getState().unlocked].sort()).toEqual(['rolloutGraceful', 'vm2', 'vmMemory1']);
    expect(unlearn('vm2')).toBe(true);
    expect([...sim.getState().unlocked]).toEqual(['rolloutGraceful']);
    // Not unlocked, unlocked from the start, planned, unknown: refused.
    for (const techId of ['vm2', 'vms', 'tracing', 'nope']) expect(unlearn(techId)).toBe(false);
    expect(sim.dispatch({ type: 'unlockTech', techId: 'vm2' }).ok).toBe(true);
  });

  it('keeps what is unlocked in a save, and loses it on Clear', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'unlockTech', techId: 'rolloutGraceful' });
    const parsed = parseSave(JSON.stringify(sim.save()));
    expect(parsed.ok && parsed.save.world.unlocked).toContain('rolloutGraceful');
    const other = starterSim();
    if (parsed.ok) other.dispatch({ type: 'loadSave', save: parsed.save });
    expect(isUnlocked(other.getState(), 'rolloutGraceful')).toBe(true);
    other.dispatch({ type: 'loadScenario', scenario: emptyScenario });
    expect(isUnlocked(other.getState(), 'rolloutGraceful')).toBe(false);
  });

  it('reads saves from before the tree with nothing unlocked', () => {
    const save = JSON.parse(JSON.stringify(starterSim().save())) as { world: Record<string, unknown> };
    delete save.world.unlocked;
    const parsed = parseSave(JSON.stringify(save));
    expect(parsed.ok && parsed.save.world.unlocked).toEqual([]);
  });
});

describe('the VM branch (D164)', () => {
  it('unlocks general purpose II to V, and memory and compute optimized from VM II', () => {
    const parentOf = (id: string) => TECH_TREE.find((tech) => tech.id === id)?.parent;
    expect(['vm2', 'vm3', 'vm4', 'vm5', 'vm6'].map(parentOf)).toEqual(['vms', 'vm2', 'vm3', 'vm4', 'vm5']);
    expect(TECH_TREE.find((tech) => tech.id === 'vm6')?.name).toBe('Virtual Machine VI');
    expect(parentOf('vmCompute4')).toBe('vmCompute3');
    expect(TECH_TREE.find((tech) => tech.id === 'vmCompute4')?.name).toBe('Compute optimized IV');
    expect(['vmMemory1', 'vmMemory2', 'vmMemory3', 'vmMemory4'].map(parentOf)).toEqual([
      'vm2',
      'vmMemory1',
      'vmMemory2',
      'vmMemory3',
    ]);
    expect(parentOf('vmCompute1')).toBe('vm2');
    // Rings: both first tiers on VM III's ring, each next tier one ring further.
    const tierOf = (id: string) => TECH_TREE.find((tech) => tech.id === id)?.tier;
    expect(['vms', 'vm2', 'vm3', 'vmMemory1', 'vmCompute1', 'vm4', 'vmMemory2'].map(tierOf)).toEqual([
      1, 2, 3, 3, 3, 4, 4,
    ]);
    // Memory optimized starts at 2 vCPU, compute optimized at 4.
    expect(
      VM_SIZES.filter((size) => size.tier === 1 && size.family !== 'general').map((size) => size.id),
    ).toEqual(['2c-16g', '4c-8g']);
    expect(TECH_TREE.find((tech) => tech.id === 'vm5')?.name).toBe('Virtual Machine V');
    expect(TECH_TREE.find((tech) => tech.id === 'vmMemory2')?.name).toBe('Memory optimized II');
    // Every size has its entry, and only the first is there from the start.
    for (const size of VM_SIZES) expect(TECH_TREE.some((tech) => tech.id === sizeTechId(size))).toBe(true);
    const sim = new Simulation({ seed: 1, scenario: emptyScenario });
    expect(VM_SIZES.filter((size) => isSizeUnlocked(sim.getState(), size.id)).map((size) => size.id)).toEqual(
      ['1c-2g'],
    );
  });
});

describe('moving with install first (D155, D163)', () => {
  it('keeps serving while it installs on the new VM, then stops there and starts', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'unlockTech', techId: 'rolloutGraceful' });
    sim.dispatch({ type: 'setHost', nodeId: 'app-1', vmId: 'vm-app-2' });
    const app = () => nodeOf(sim, 'app-1');

    // Installing on the new VM: still answering on the old one, nothing used on the new one.
    expect(app().relocating).toMatchObject({ to: 'vm-app-2', mode: 'installFirst' });
    run(sim, installSeconds - 0.5);
    expect(isRunning(sim.getState(), app())).toBe(true);
    expect(app().vmId).toBe('vm-app-1');
    expect(rowOf(sim, 'vm-app-2', 'app-1')).toBeUndefined();
    expect(sim.dispatch({ type: 'setHost', nodeId: 'app-1', vmId: 'vm-app-3' }).ok).toBe(false);

    // Installed: down for the stop and the start only, with no install after the stop.
    run(sim, 0.6);
    expect(app().relocating).toBeUndefined();
    // It finishes its requests first (D189), still answering them.
    expect(app().draining?.then).toEqual({ kind: 'move', to: 'vm-app-2' });
    expect(isRunning(sim.getState(), app())).toBe(true);
    for (let i = 0; i < 1000 && app().draining; i++) sim.step();
    expect(app().starting).toMatchObject({
      kind: 'move',
      moveTo: 'vm-app-2',
      beforeStart: installSeconds + moveStopSeconds,
    });
    expect(app().starting?.installing).toBeUndefined();
    expect(isRunning(sim.getState(), app())).toBe(false);
    run(sim, moveStopSeconds + 0.1);
    expect(app().vmId).toBe('vm-app-2');
    run(sim, startSeconds.app + 0.2);
    expect(isRunning(sim.getState(), app())).toBe(true);
  });

  it('is cancelled by a kill: it stays where it was', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'unlockTech', techId: 'rolloutGraceful' });
    sim.dispatch({ type: 'setHost', nodeId: 'app-1', vmId: 'vm-app-2' });
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: false });
    expect(nodeOf(sim, 'app-1').relocating).toBeUndefined();
    run(sim, installSeconds + 1);
    expect(nodeOf(sim, 'app-1').vmId).toBe('vm-app-1');
  });
});

describe('moving with start first (D155, D163)', () => {
  const unlocked = () => {
    const sim = starterSim();
    sim.dispatch({ type: 'unlockTech', techId: 'rolloutGraceful' });
    sim.dispatch({ type: 'unlockTech', techId: 'rolloutStartFirst' });
    return sim;
  };

  it('installs and starts on the new VM while serving, then switches without downtime', () => {
    const sim = unlocked();
    sim.dispatch({ type: 'setHost', nodeId: 'app-1', vmId: 'vm-app-2' });
    const app = () => nodeOf(sim, 'app-1');

    run(sim, installSeconds + 0.1);
    expect(app().relocating?.starting).toBeDefined();
    // The new copy starts on the new VM, its memory rising there, while the old copy serves.
    run(sim, startSeconds.app / 2);
    expect(isRunning(sim.getState(), app())).toBe(true);
    expect(app().vmId).toBe('vm-app-1');
    const incoming = rowOf(sim, 'vm-app-2', 'app-1');
    expect(incoming?.incoming).toBe(true);
    expect(incoming?.memoryMb).toBeGreaterThan(0);
    expect(rowOf(sim, 'vm-app-1', 'app-1')?.memoryMb).toBeGreaterThan(0);

    // Started: it runs on the new VM, and never stopped answering.
    let down = false;
    for (let t = 0; t < startSeconds.app; t += SIM_CONFIG.tickSeconds) {
      sim.step();
      if (!isRunning(sim.getState(), app())) down = true;
    }
    expect(down).toBe(false);
    expect(app().vmId).toBe('vm-app-2');
    expect(app().relocating).toBeUndefined();
    expect(rowOf(sim, 'vm-app-1', 'app-1')).toBeUndefined();
  });

  it('is cancelled when its new VM goes away, and waits while it is down', () => {
    const sim = unlocked();
    sim.dispatch({ type: 'setVmUp', vmId: 'vm-app-2', up: false });
    sim.dispatch({ type: 'setHost', nodeId: 'app-1', vmId: 'vm-app-2' });
    run(sim, installSeconds + 1);
    expect(nodeOf(sim, 'app-1').relocating?.installing).toBe(installSeconds);

    sim.dispatch({ type: 'createVm' });
    const vmId = [...sim.getState().vms.keys()].at(-1) ?? '';
    sim.dispatch({ type: 'setHost', nodeId: 'app-3', vmId });
    sim.dispatch({ type: 'removeVm', vmId });
    run(sim, 0.2);
    expect(nodeOf(sim, 'app-3').relocating).toBeUndefined();
    expect(nodeOf(sim, 'app-3').vmId).toBe('vm-app-3');
  });

  it('a component still starting moves the default way: nothing serves yet', () => {
    const sim = unlocked();
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: false });
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: true });
    sim.dispatch({ type: 'setHost', nodeId: 'app-1', vmId: 'vm-app-2' });
    expect(nodeOf(sim, 'app-1').relocating).toBeUndefined();
    expect(nodeOf(sim, 'app-1').starting?.stopping).toBeGreaterThan(0);
    runUntilStarted(sim);
    expect(nodeOf(sim, 'app-1').vmId).toBe('vm-app-2');
  });
});
