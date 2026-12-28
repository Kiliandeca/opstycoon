import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../config';
import { parseSave } from '../save';
import type { Simulation } from '../simulation';
import { advanceSoftware } from './softwareReleases';
import { crashesPerMinute, secondsToNextSoftware, SOFTWARE_TYPES } from '../software';
import { run, runUntilStarted, starterSim } from '../testing';
import type { NodeId, SimState, SoftwareNode, SoftwareType, SqlNode } from '../types';

const { everySeconds, spreadShare } = SIM_CONFIG.software;
const { moveStopSeconds, startSeconds } = SIM_CONFIG.resources;

const world = (sim: Simulation) => sim.getState() as SimState;
const find = (sim: Simulation, type: SoftwareType) =>
  [...world(sim).nodes.values()].find((node) => node.type === type) as SoftwareNode;
const update = (sim: Simulation, nodeId: NodeId) => sim.dispatch({ type: 'deployRelease', nodeId });

/** `count` releases come out, and no more after them. */
function publish(sim: Simulation, type: SoftwareType, count = 1): void {
  world(sim).software[type].release += count;
  world(sim).software[type].nextReleaseIn = Infinity;
}

/** No software releases anything by itself. */
function quiet(sim: Simulation): Simulation {
  for (const type of SOFTWARE_TYPES) world(sim).software[type].nextReleaseIn = Infinity;
  return sim;
}

describe('software releases (D203)', () => {
  it('come out about every 10 minutes, for software the player runs', () => {
    const sim = quiet(starterSim());
    const redis = world(sim).software.redis;
    redis.nextReleaseIn = 5;
    world(sim).software.mysql.nextReleaseIn = 5;
    run(sim, 7);
    expect(redis.release).toBe(1);
    expect(find(sim, 'redis').release).toBe(0);
    // No MySQL in the starter world: its releases wait.
    expect(world(sim).software.mysql).toEqual({ release: 0, nextReleaseIn: 5 });
    for (let release = 0; release < 50; release++)
      expect(Math.abs(secondsToNextSoftware('redis', release) / everySeconds - 1)).toBeLessThanOrEqual(
        spreadShare,
      );
  });

  it('can be published at once, for debug', () => {
    const sim = quiet(starterSim());
    expect(sim.dispatch({ type: 'publishRelease', nodeId: find(sim, 'redis').id }).ok).toBe(true);
    expect(world(sim).software.redis.release).toBe(1);
    expect(world(sim).software.postgres.release).toBe(0);
  });

  it('are what a new component comes with', () => {
    const sim = quiet(starterSim());
    publish(sim, 'postgres', 2);
    sim.dispatch({ type: 'addNode', componentType: 'postgres', host: 'new', position: { x: 0, y: 0 } });
    expect(([...world(sim).nodes.values()].at(-1) as SqlNode).release).toBe(2);
  });

  it('update a database in place: it stops, then starts on the new version', () => {
    const sim = quiet(starterSim());
    const db = find(sim, 'postgres');
    expect(update(sim, db.id).ok).toBe(false);
    publish(sim, 'postgres', 3);
    expect(update(sim, db.id).ok).toBe(true);
    expect(db.starting).toMatchObject({ kind: 'deploy', stopping: moveStopSeconds });
    run(sim, moveStopSeconds + startSeconds.postgres + 1);
    expect(db.starting).toBeUndefined();
    expect(db).toMatchObject({ release: 3, up: true });
  });

  it('never run two databases beside each other on the same data, but do for load balancers', () => {
    const sim = quiet(starterSim());
    world(sim).unlocked.add('rolloutGraceful').add('rolloutStartFirst');
    const db = find(sim, 'postgres');
    const lb = find(sim, 'loadBalancer');
    publish(sim, 'postgres');
    publish(sim, 'loadBalancer');
    update(sim, db.id);
    update(sim, lb.id);
    expect(db.relocating).toBeUndefined();
    expect(db.draining?.then.kind).toBe('deploy');
    expect(lb.relocating).toMatchObject({ mode: 'startFirst', to: lb.vmId });
    run(sim, 20);
    expect(db.release).toBe(1);
    expect(lb.release).toBe(1);
  });

  it('survive a save, and older saves start at the first', () => {
    const sim = quiet(starterSim());
    world(sim).software.redis = { release: 4, nextReleaseIn: 100 };
    find(sim, 'redis').release = 3;
    const other = starterSim();
    other.dispatch({ type: 'loadSave', save: sim.save() });
    expect(world(other).software.redis).toEqual({ release: 4, nextReleaseIn: 100 });
    expect(find(other, 'redis').release).toBe(3);

    const old = JSON.parse(JSON.stringify(sim.save())) as {
      world: { software?: unknown; nodes: { type: string; release?: number }[] };
    };
    delete old.world.software;
    for (const node of old.world.nodes) if (node.type === 'redis') delete node.release;
    const parsed = parseSave(JSON.stringify(old));
    if (!parsed.ok) throw new Error(parsed.error);
    other.dispatch({ type: 'loadSave', save: parsed.save });
    expect(world(other).software.redis.release).toBe(0);
    expect(find(other, 'redis').release).toBe(0);
  });
});

describe('missed software updates (D203)', () => {
  it('crash a component more often the further behind it is', () => {
    expect([0, 1, 2, 3, 9].map(crashesPerMinute)).toEqual([0, 0, 0.1, 0.2, 0.2]);
  });

  /** Crashes of the starter world's Redis over a long time, restarted each time. */
  function crashes(behind: number, minutes: number): number {
    const sim = quiet(starterSim());
    publish(sim, 'redis', behind);
    const redis = find(sim, 'redis');
    let count = 0;
    // Only this step, once a second: a whole world would take long to run for hours.
    for (let second = 0; second < minutes * 60; second++) {
      advanceSoftware(world(sim), 1);
      if (redis.up) continue;
      expect(redis.crashedByBug).toBe(true);
      count++;
      sim.dispatch({ type: 'setNodeUp', nodeId: redis.id, up: true });
      expect(redis.crashedByBug).toBeUndefined();
      delete redis.starting;
    }
    return count;
  }

  it('leave one release behind safe', () => {
    expect(crashes(1, 60)).toBe(0);
  });

  it('crash it about every 10 minutes two behind, every 5 from three', () => {
    const two = crashes(2, 200);
    const three = crashes(3, 200);
    expect(two).toBeGreaterThan(8);
    expect(two).toBeLessThan(33);
    expect(three).toBeGreaterThan(24);
    expect(three).toBeLessThan(58);
  });

  it('leave it down until it is restarted, on its old version', () => {
    const sim = quiet(starterSim());
    publish(sim, 'redis', 3);
    const redis = find(sim, 'redis');
    for (let i = 0; i < 200 && redis.up; i++) run(sim, 10);
    expect(redis.up).toBe(false);
    run(sim, 60);
    expect(redis.up).toBe(false);
    expect(update(sim, redis.id).ok).toBe(false);
    sim.dispatch({ type: 'setNodeUp', nodeId: redis.id, up: true });
    runUntilStarted(sim);
    expect(redis).toMatchObject({ up: true, release: 0 });
    expect(update(sim, redis.id).ok).toBe(true);
  });
});
