import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from './config';
import { pendingRequests } from './rollouts';
import { parseSave } from './save';
import type { Simulation } from './simulation';
import { giveTechPoints, run, runAndCollect, runUntilStarted, starterSim } from './testing';
import type { AppServerNode, LoadBalancerNode, SimNode, SimState, WebsiteNode } from './types';
import { isRunning } from './vms';

const { drainLimitSeconds, moveStopSeconds, startSeconds, vmBootSeconds, vmStopSeconds } =
  SIM_CONFIG.resources;

const live = (sim: Simulation) => sim.getState() as SimState;
const nodeOf = (sim: Simulation, id = 'app-1') => {
  const node = live(sim).nodes.get(id);
  if (!node) throw new Error(`missing ${id}`);
  return node;
};
const app = (sim: Simulation, id = 'app-1') => nodeOf(sim, id) as AppServerNode;
const running = (sim: Simulation, node: SimNode) => isRunning(sim.getState(), node);
/** A busy world with rollouts unlocked up to a level, and an update waiting. */
function world(level: 1 | 2 | 3): Simulation {
  const sim = starterSim();
  giveTechPoints(sim);
  if (level > 1) sim.dispatch({ type: 'unlockTech', techId: 'rolloutGraceful' });
  if (level > 2) sim.dispatch({ type: 'unlockTech', techId: 'rolloutStartFirst' });
  const website = nodeOf(sim, 'website') as WebsiteNode;
  website.release = 1;
  website.nextReleaseIn = 10_000;
  sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users: 900 });
  run(sim, 10);
  return sim;
}
const update = (sim: Simulation, id = 'app-1') => sim.dispatch({ type: 'deployRelease', nodeId: id });
const failures = (sim: Simulation, seconds: number) =>
  runAndCollect(sim, seconds).filter((outcome) => outcome.result === 'failed').length;
function runUntilDrained(sim: Simulation, id = 'app-1'): void {
  for (let i = 0; i < 60 / SIM_CONFIG.tickSeconds && nodeOf(sim, id).draining; i++) sim.step();
}

describe('graceful stop (D189, Rollout II)', () => {
  it('updates one server of three without losing a request; without it, some are lost', () => {
    const lost = (level: 1 | 2) => {
      const sim = world(level);
      expect(update(sim).ok).toBe(true);
      const count = failures(sim, 30);
      expect(app(sim).release).toBe(1);
      return count;
    };
    expect(lost(1)).toBeGreaterThan(0);
    expect(lost(2)).toBe(0);
  });

  it('leaves the load balancer, answers what is pending on the old version, then restarts', () => {
    const sim = world(2);
    update(sim);
    expect(app(sim)).toMatchObject({ drained: true, release: 0, draining: { then: { kind: 'deploy' } } });
    expect(running(sim, app(sim))).toBe(true);
    expect(update(sim).ok).toBe(false);
    expect(sim.dispatch({ type: 'setHost', nodeId: 'app-1', vmId: 'vm-app-2' }).ok).toBe(false);
    runUntilDrained(sim);
    expect(app(sim).starting?.kind).toBe('deploy');
    expect(pendingRequests(live(sim), app(sim))).toBe(0);
    // Back in the load balancer as soon as it answers.
    run(sim, moveStopSeconds + startSeconds.app + 0.2);
    expect(app(sim).drained).toBeUndefined();
    const lb = nodeOf(sim, 'lb') as LoadBalancerNode;
    expect(lb.backends['app-1']?.healthy).toBe(true);
    run(sim, 5);
    expect(app(sim).metrics.servedPerSecond).toBeGreaterThan(0);
  });

  it('does not save a lone server: nobody else serves while it restarts', () => {
    const sim = world(2);
    for (const id of ['app-2', 'app-3']) sim.dispatch({ type: 'removeNode', nodeId: id });
    run(sim, 5);
    update(sim);
    expect(failures(sim, 15)).toBeGreaterThan(0);
    expect(app(sim).release).toBe(1);
  });

  it('stops a server for good without losing a request, and out of the load balancer until started', () => {
    const sim = world(2);
    expect(sim.dispatch({ type: 'stopNode', nodeId: 'app-1' }).ok).toBe(true);
    expect(sim.dispatch({ type: 'stopNode', nodeId: 'app-1' }).ok).toBe(false);
    expect(failures(sim, 30)).toBe(0);
    expect(app(sim)).toMatchObject({ up: false, stopped: true, drained: true });
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: true });
    expect(failures(sim, 15)).toBe(0);
    expect(app(sim).drained).toBeUndefined();
  });

  it('a stop asked during an update stops it instead', () => {
    const sim = world(2);
    update(sim);
    expect(sim.dispatch({ type: 'stopNode', nodeId: 'app-1' }).ok).toBe(true);
    runUntilDrained(sim);
    expect(app(sim)).toMatchObject({ stopped: true, release: 0 });
  });

  it('gives up at the limit, and what is left fails', () => {
    const sim = world(2);
    update(sim);
    // A request that never ends: an app waiting for a database that doesn't answer.
    live(sim).queues.set('pg-1', [
      {
        packet: {
          id: -1,
          kind: 'read',
          websiteId: 'website',
          from: 'app-1',
          to: 'pg-1',
          progress: 0,
          cacheMissed: false,
          returnPath: ['website', 'lb', 'app-1'],
          response: false,
        },
        cpuLeft: 1e9,
        since: Infinity,
        then: { action: 'serve' },
      },
    ]);
    run(sim, drainLimitSeconds - 1);
    expect(app(sim).draining).toBeDefined();
    run(sim, 1.5);
    expect(app(sim).starting?.kind).toBe('deploy');
  });

  it('a kill is never graceful', () => {
    const sim = world(2);
    update(sim);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: false });
    expect(app(sim).draining).toBeUndefined();
    expect(app(sim).drained).toBeUndefined();
    expect(failures(sim, 5)).toBeGreaterThan(0);
  });

  it('drains a database too, but its apps have nowhere else to go', () => {
    const sim = world(2);
    sim.dispatch({ type: 'stopNode', nodeId: 'pg-1' });
    runUntilDrained(sim, 'pg-1');
    expect(nodeOf(sim, 'pg-1').stopped).toBe(true);
    expect(failures(sim, 5)).toBeGreaterThan(0);
  });

  it('resizes and stops a VM once what it runs is done, without losing a request', () => {
    const sim = world(2);
    const vm = () => live(sim).vms.get('vm-app-1');
    expect(sim.dispatch({ type: 'setVmSize', vmId: 'vm-app-1', size: '4c-16g' }).ok).toBe(true);
    expect(vm()).toMatchObject({ up: true, size: '2c-8g', draining: { then: { kind: 'resize' } } });
    expect(sim.dispatch({ type: 'setVmSize', vmId: 'vm-app-1', size: '1c-2g' }).ok).toBe(false);
    expect(failures(sim, 15 + vmStopSeconds + vmBootSeconds + startSeconds.app)).toBe(0);
    expect(vm()).toMatchObject({ up: true, size: '4c-16g' });
    expect(running(sim, app(sim))).toBe(true);

    expect(sim.dispatch({ type: 'stopVm', vmId: 'vm-app-1' }).ok).toBe(true);
    expect(sim.dispatch({ type: 'stopVm', vmId: 'vm-app-1' }).ok).toBe(false);
    expect(failures(sim, 20)).toBe(0);
    expect(vm()).toMatchObject({ up: false, stopped: true });
    expect(vm()?.draining).toBeUndefined();
    sim.dispatch({ type: 'setVmUp', vmId: 'vm-app-1', up: true });
    expect(failures(sim, 20)).toBe(0);
    expect(running(sim, app(sim))).toBe(true);
    expect(app(sim).drained).toBeUndefined();
  });

  it('goes on after a save, and a save with the old move upgrades keeps them as rollouts', () => {
    const sim = world(2);
    update(sim);
    const save = sim.save();
    const other = starterSim();
    other.dispatch({ type: 'loadSave', save });
    runUntilStarted(other);
    run(other, 15);
    expect(app(other).release).toBe(1);
    const old = { ...save, world: { ...save.world, unlocked: ['moveInstallFirst', 'moveStartFirst'] } };
    const parsed = parseSave(JSON.stringify(old));
    expect(parsed.ok && parsed.save.world.unlocked).toEqual(['rolloutGraceful', 'rolloutStartFirst']);
  });
});

describe('start first (D189, Rollout III)', () => {
  it('updates a lone server without downtime, both versions using memory meanwhile', () => {
    const sim = world(3);
    for (const id of ['app-2', 'app-3']) sim.dispatch({ type: 'removeNode', nodeId: id });
    run(sim, 5);
    update(sim);
    expect(app(sim).relocating).toMatchObject({ to: app(sim).vmId, mode: 'startFirst' });
    expect(app(sim).release).toBe(0);
    expect(update(sim).ok).toBe(false);
    expect(failures(sim, startSeconds.app + 5)).toBe(0);
    expect(app(sim)).toMatchObject({ release: 1 });
    expect(app(sim).relocating).toBeUndefined();
  });

  it('stops gracefully instead when its VM has no memory for both', () => {
    const sim = world(3);
    const vm = live(sim).vms.get(app(sim).vmId ?? '');
    if (!vm) throw new Error('missing VM');
    sim.dispatch({ type: 'setHost', nodeId: 'app-2', vmId: vm.id });
    sim.dispatch({ type: 'setHost', nodeId: 'app-3', vmId: vm.id });
    run(sim, 30);
    vm.size = '1c-2g';
    run(sim, 1);
    const target = ['app-1', 'app-2', 'app-3'].find((id) => running(sim, app(sim, id))) ?? '';
    update(sim, target);
    expect(app(sim, target).relocating).toBeUndefined();
    expect(app(sim, target).draining).toBeDefined();
  });
});
