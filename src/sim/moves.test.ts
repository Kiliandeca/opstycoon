import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from './config';
import { vmUsage } from './resources';
import { isLaunched } from './starts';
import { run, runUntilStarted, starterSim } from './testing';
import { isRunning } from './vms';

const { installSeconds, moveStopSeconds, startSeconds } = SIM_CONFIG.resources;

const nodeOf = (sim: ReturnType<typeof starterSim>, id: string) => {
  const node = sim.getState().nodes.get(id);
  if (!node) throw new Error(`missing ${id}`);
  return node;
};
const memoryOf = (sim: ReturnType<typeof starterSim>, vmId: string, nodeId: string) =>
  vmUsage(sim.getState(), vmId)?.nodes.find((row) => row.nodeId === nodeId)?.memoryMb ?? 0;

describe('moving a component (D155)', () => {
  it('stops on its old VM, installs on the new one using nothing, then starts there', () => {
    const sim = starterSim();
    expect(sim.dispatch({ type: 'setHost', nodeId: 'app-1', vmId: 'vm-app-2' }).ok).toBe(true);
    const app = () => nodeOf(sim, 'app-1');

    // Stopping: down at once, still on its old VM.
    expect(isRunning(sim.getState(), app())).toBe(false);
    expect(app().vmId).toBe('vm-app-1');
    expect(app().starting).toMatchObject({ kind: 'move', moveTo: 'vm-app-2' });

    // Stopped: it's on the new VM, installing, with no memory or CPU there.
    run(sim, moveStopSeconds + 0.1);
    expect(app().vmId).toBe('vm-app-2');
    expect(app().starting?.installing).toBeGreaterThan(0);
    expect(isLaunched(app())).toBe(false);
    expect(memoryOf(sim, 'vm-app-2', 'app-1')).toBe(0);
    expect(memoryOf(sim, 'vm-app-1', 'app-1')).toBe(0);

    // Installed: it starts, its memory rising, still down.
    run(sim, installSeconds);
    expect(isLaunched(app())).toBe(true);
    expect(app().starting?.kind).toBe('move');
    expect(isRunning(sim.getState(), app())).toBe(false);
    run(sim, startSeconds.app / 2);
    expect(memoryOf(sim, 'vm-app-2', 'app-1')).toBeGreaterThan(0);

    // Started: it answers on its new VM, down for the whole stop, install and start.
    run(sim, startSeconds.app / 2 + 0.1);
    expect(app().starting).toBeUndefined();
    expect(isRunning(sim.getState(), app())).toBe(true);
  });

  it('refuses a second move while stopping, and a kill during the stop leaves it where it was', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setHost', nodeId: 'app-1', vmId: 'vm-app-2' });
    expect(sim.dispatch({ type: 'setHost', nodeId: 'app-1', vmId: 'vm-app-3' }).ok).toBe(false);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: false });
    run(sim, moveStopSeconds + installSeconds);
    expect(nodeOf(sim, 'app-1').vmId).toBe('vm-app-1');
    expect(nodeOf(sim, 'app-1').starting).toBeUndefined();
  });

  it('moves a crashed component at once: nothing to stop, it starts when repaired', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: false });
    sim.dispatch({ type: 'setHost', nodeId: 'app-1', vmId: 'vm-app-2' });
    expect(nodeOf(sim, 'app-1').vmId).toBe('vm-app-2');
    expect(nodeOf(sim, 'app-1').starting).toBeUndefined();
  });

  it('skips the stop when its old VM is down, and installs on the new one', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setVmUp', vmId: 'vm-app-1', up: false });
    sim.dispatch({ type: 'setHost', nodeId: 'app-1', vmId: 'vm-app-2' });
    expect(nodeOf(sim, 'app-1').vmId).toBe('vm-app-2');
    expect(nodeOf(sim, 'app-1').starting).toMatchObject({ kind: 'move', installing: installSeconds });
    runUntilStarted(sim);
    expect(isRunning(sim.getState(), nodeOf(sim, 'app-1'))).toBe(true);
  });

  it('stays and installs on its old VM when the new one was deleted during the stop', () => {
    const sim = starterSim();
    const created = sim.dispatch({ type: 'createVm' });
    expect(created.ok).toBe(true);
    const vmId = [...sim.getState().vms.keys()].at(-1) ?? '';
    sim.dispatch({ type: 'setHost', nodeId: 'app-1', vmId });
    expect(sim.dispatch({ type: 'removeVm', vmId }).ok).toBe(true);
    runUntilStarted(sim);
    expect(nodeOf(sim, 'app-1').vmId).toBe('vm-app-1');
    expect(isRunning(sim.getState(), nodeOf(sim, 'app-1'))).toBe(true);
  });

  it('comes back a replica when a promotion happened during its move (D031)', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setHost', nodeId: 'pg-1', vmId: 'vm-app-2' });
    expect(sim.dispatch({ type: 'promote', nodeId: 'pg-2' }).ok).toBe(true);
    runUntilStarted(sim);
    const pg1 = nodeOf(sim, 'pg-1');
    expect(pg1.type === 'postgres' && pg1.role).toBe('replica');
  });
});

describe('installing a new component (D156)', () => {
  it('installs for 5 s using nothing, then starts', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'addNode', componentType: 'redis', position: { x: 0, y: 0 }, host: 'vm-app-3' });
    const redis = [...sim.getState().nodes.values()].at(-1);
    if (!redis) throw new Error('missing redis');
    expect(redis.starting).toMatchObject({ kind: 'start', installing: installSeconds });
    run(sim, installSeconds - 0.5);
    expect(isLaunched(redis)).toBe(false);
    expect(memoryOf(sim, 'vm-app-3', redis.id)).toBe(0);
    run(sim, 0.6);
    expect(isLaunched(redis)).toBe(true);
    run(sim, startSeconds.redis + 0.1);
    expect(isRunning(sim.getState(), redis)).toBe(true);
  });

  it('does not reinstall on a repair', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: false });
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: true });
    expect(nodeOf(sim, 'app-1').starting?.installing).toBeUndefined();
  });
});
