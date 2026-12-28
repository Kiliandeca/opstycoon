import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from './config';
import { replicaToRemove } from './replicas';
import { starterScenario } from './scenarios/starter';
import { parseSave } from './save';
import type { Simulation } from './simulation';
import { giveTechPoints, run, runAndCollect, starterSim, testSimulation, twoLbScenario } from './testing';
import type { AppServerNode, SimState, WebsiteNode } from './types';

const APPS = ['app-1', 'app-2', 'app-3'];
const live = (sim: Simulation) => sim.getState() as SimState;
const app = (sim: Simulation, id: string) => live(sim).nodes.get(id) as AppServerNode;
const members = (sim: Simulation) => [...live(sim).groups.values()][0]?.members;
const failures = (sim: Simulation, seconds: number) =>
  runAndCollect(sim, seconds).filter((outcome) => outcome.result === 'failed').length;

/** The three app servers in one group, under load. */
function world(graceful = false): { sim: Simulation; groupId: string } {
  const sim = starterSim();
  giveTechPoints(sim);
  if (graceful) sim.dispatch({ type: 'unlockTech', techId: 'rolloutGraceful' });
  (live(sim).nodes.get('website') as WebsiteNode).nextReleaseIn = 10_000;
  sim.dispatch({ type: 'group', items: APPS });
  sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users: 900 });
  run(sim, 10);
  return { sim, groupId: [...live(sim).groups.keys()][0] as string };
}
const add = (sim: Simulation, groupId: string, host = 'new') =>
  sim.dispatch({ type: 'addReplica', groupId, host, position: { x: 0, y: 0 } });
const next = (sim: Simulation, groupId: string) => {
  const removal = replicaToRemove(live(sim), groupId);
  return removal.ok ? removal.nodeId : removal.error;
};
const remove = (sim: Simulation, groupId: string) => sim.dispatch({ type: 'removeReplica', groupId });

describe('adding a replica (D194)', () => {
  it('joins with the same website and wires, and serves once started, without failing a request', () => {
    const { sim, groupId } = world();
    const vms = live(sim).vms.size;
    expect(add(sim, groupId)).toEqual({ ok: true });
    expect(live(sim).vms.size).toBe(vms + 1);
    const id = members(sim)?.[3] as string;
    expect(app(sim, id)).toMatchObject({ websiteId: 'website', starting: { kind: 'start' } });
    const targets = (from: string) => [...(live(sim).outgoing.get(from) ?? [])].sort();
    expect(targets(id)).toEqual(targets('app-1'));
    expect(targets('lb')).toContain(id);
    expect(failures(sim, 60)).toBe(0);
    expect(app(sim, id).metrics.servedPerSecond).toBeGreaterThan(0);
  });

  it("runs the group's version, not the latest", () => {
    const { sim, groupId } = world();
    (live(sim).nodes.get('website') as WebsiteNode).release = 2;
    app(sim, 'app-1').release = 1;
    add(sim, groupId, 'random');
    expect(app(sim, members(sim)?.[3] as string).release).toBe(0);
    // A tie: two on 0, two on 1.
    app(sim, 'app-2').release = 1;
    add(sim, groupId, 'random');
    expect(app(sim, members(sim)?.[4] as string).release).toBe(1);
  });

  it('refuses without the Groups upgrade, on an unknown VM, on a new one in debt, or without a group', () => {
    const { sim, groupId } = world();
    const nodes = live(sim).nodes.size;
    expect(add(sim, groupId, 'nope').ok).toBe(false);
    live(sim).money = -1;
    expect(add(sim, groupId).ok).toBe(false);
    live(sim).money = 1000;
    sim.dispatch({ type: 'unlearnTech', techId: 'groups' });
    expect(add(sim, groupId)).toEqual({ ok: false, error: 'Unlock Groups in the Tech tab first' });
    sim.dispatch({ type: 'unlockTech', techId: 'groups' });
    sim.dispatch({ type: 'ungroup', groupId });
    expect(add(sim, groupId).ok).toBe(false);
    expect(live(sim).nodes.size).toBe(nodes);
  });
});

describe('removing a replica (D194)', () => {
  it('takes one that is down first, then one that shares its VM with another, then the newest', () => {
    const { sim, groupId } = world();
    expect(next(sim, groupId)).toBe('app-3');
    app(sim, 'app-2').vmId = app(sim, 'app-1').vmId;
    expect(next(sim, groupId)).toBe('app-2');
    app(sim, 'app-1').up = false;
    expect(next(sim, groupId)).toBe('app-1');
  });

  it('stops at one, which can grow again, also after a save', () => {
    const { sim, groupId } = world();
    const vms = live(sim).vms.size;
    expect(remove(sim, groupId).ok).toBe(true);
    expect(remove(sim, groupId).ok).toBe(true);
    expect(remove(sim, groupId).ok).toBe(false);
    expect(members(sim)).toEqual(['app-1']);
    expect(live(sim).vms.size).toBe(vms);

    const parsed = parseSave(JSON.stringify(sim.save()));
    if (!parsed.ok) throw new Error(parsed.error);
    sim.dispatch({ type: 'loadSave', save: parsed.save });
    expect(members(sim)).toEqual(['app-1']);
    expect(add(sim, groupId).ok).toBe(true);
    expect(members(sim)).toHaveLength(2);
  });

  it('finishes its requests first with Rollout II, without failing any', () => {
    const { sim, groupId } = world(true);
    expect(remove(sim, groupId).ok).toBe(true);
    expect(app(sim, 'app-3').draining?.then.kind).toBe('remove');
    // The next click goes to another member; the last one can't go.
    expect(next(sim, groupId)).toBe('app-2');
    expect(failures(sim, SIM_CONFIG.resources.drainLimitSeconds)).toBe(0);
    expect(live(sim).nodes.has('app-3')).toBe(false);
    expect(members(sim)).toEqual(['app-1', 'app-2']);
  });

  it('is still removed when its VM is stopped meanwhile', () => {
    const { sim, groupId } = world(true);
    remove(sim, groupId);
    sim.dispatch({ type: 'stopVm', vmId: app(sim, 'app-3').vmId as string });
    run(sim, SIM_CONFIG.resources.drainLimitSeconds + 1);
    expect(live(sim).nodes.has('app-3')).toBe(false);
  });
});

describe('replicas of the other kinds (D196)', () => {
  /** The big starter world, with these grouped. */
  function grouped(items: string[], scenario = starterScenario, graceful = false) {
    const sim = testSimulation({ seed: 7, scenario });
    if (graceful) sim.dispatch({ type: 'unlockTech', techId: 'rolloutGraceful' });
    expect(sim.dispatch({ type: 'group', items })).toEqual({ ok: true });
    run(sim, 15);
    return { sim, groupId: [...live(sim).groups.keys()][0] as string };
  }
  const targets = (sim: Simulation, from: string) => live(sim).outgoing.get(from) ?? [];

  it('adds a SQL replica that copies the primary, and never removes the primary', () => {
    for (const items of [
      ['pg-1', 'pg-2'],
      ['my-1', 'my-2'],
    ]) {
      const { sim, groupId } = grouped(items);
      expect(add(sim, groupId)).toEqual({ ok: true });
      const id = members(sim)?.[2] as string;
      const [primary] = items as [string, string];
      const node = live(sim).nodes.get(id);
      const source = live(sim).nodes.get(primary);
      expect(node).toMatchObject({ type: source?.type, role: 'replica', starting: { kind: 'start' } });
      expect((node as { cluster?: string }).cluster).toBe((source as { cluster?: string }).cluster);
      for (const app of live(sim).nodes.values())
        if (targets(sim, app.id).includes(primary)) expect(targets(sim, app.id)).toContain(id);
      expect(remove(sim, groupId).ok).toBe(true);
      expect(remove(sim, groupId).ok).toBe(true);
      expect(members(sim)).toEqual([primary]);
      expect(remove(sim, groupId).ok).toBe(false);
      sim.dispatch({ type: 'setNodeUp', nodeId: primary, up: false });
      expect(add(sim, groupId).ok).toBe(false);
    }
  });

  it('adds an Elasticsearch node to the cluster, and keeps the master and the only copy of an index', () => {
    const { sim, groupId } = grouped(['es-1', 'es-2', 'es-3']);
    expect(add(sim, groupId)).toEqual({ ok: true });
    const id = members(sim)?.[3] as string;
    run(sim, 60);
    const cluster = [...live(sim).searchClusters.values()][0];
    expect(cluster?.members).toContain(id);
    expect(next(sim, groupId)).not.toBe(cluster?.master);
    expect(cluster?.indices.length).toBeGreaterThan(0);
    // Without replicas, each index has a single copy: the nodes that hold one stay.
    for (const index of cluster?.indices ?? [])
      sim.dispatch({ type: 'setIndexReplicas', nodeId: 'es-1', index: index.name, replicas: 0 });
    run(sim, 10);
    const before = cluster?.indices.map((index) => index.bytes) ?? [];
    for (let i = 0; i < 4; i++) remove(sim, groupId);
    run(sim, 5);
    cluster?.indices.forEach((index, i) => expect(index.bytes).toBeGreaterThanOrEqual(before[i] ?? 0));
    expect(cluster?.master).not.toBeNull();
  });

  it('adds a load balancer to DNS once it answers, and removes one once no resolver holds it', () => {
    const { sim, groupId } = grouped(['lb', 'lb-2'], twoLbScenario, true);
    const cached = (id: string) =>
      (live(sim).nodes.get('website') as WebsiteNode).resolvers.some((cache) => cache.targets.includes(id));
    expect(add(sim, groupId)).toEqual({ ok: true });
    const id = members(sim)?.[2] as string;
    expect(targets(sim, 'website')).toContain(id);
    expect(failures(sim, 60)).toBe(0);
    expect(cached(id)).toBe(true);
    expect(remove(sim, groupId)).toEqual({ ok: true });
    run(sim, 1);
    expect(live(sim).nodes.has(id)).toBe(true);
    expect(failures(sim, 90)).toBe(0);
    expect(live(sim).nodes.has(id)).toBe(false);
  });

  it('adds a Redis with the same wires, and keeps the one the apps use', () => {
    const { sim } = grouped(APPS);
    sim.dispatch({ type: 'addNode', componentType: 'redis', position: { x: 0, y: 0 }, host: 'new' });
    const spare = [...live(sim).nodes.keys()].at(-1) as string;
    expect(sim.dispatch({ type: 'group', items: [spare, 'redis'] })).toEqual({ ok: true });
    const groupId = [...live(sim).groups.keys()][1] as string;
    run(sim, 30);
    expect(add(sim, groupId)).toEqual({ ok: true });
    run(sim, 30);
    expect(remove(sim, groupId).ok).toBe(true);
    expect(remove(sim, groupId).ok).toBe(true);
    expect(live(sim).groups.get(groupId)?.members).toEqual(['redis']);
  });
});
