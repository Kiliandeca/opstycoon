import { describe, expect, it } from 'vitest';
import { canLinkEnds } from './groups';
import { parseSave } from './save';
import { emptyScenario, starterScenario } from './scenarios/starter';
import { Simulation } from './simulation';
import { giveTechPoints, runAndCollect, starterSim, testSimulation } from './testing';
import type { ReadonlySimState } from './types';

const APPS = ['app-1', 'app-2', 'app-3'];

const groups = (sim: Simulation) => [...sim.getState().groups.values()];
const outOf = (state: ReadonlySimState, id: string) => [...(state.outgoing.get(id) ?? [])].sort();
const wiredTo = (state: ReadonlySimState, id: string) =>
  [...state.edges.values()].filter((edge) => edge.target === id).map((edge) => edge.source);

function groupedStarter(): Simulation {
  const sim = starterSim();
  expect(sim.dispatch({ type: 'group', items: APPS })).toEqual({ ok: true });
  return sim;
}

describe('groups (D063 to D075)', () => {
  it('groups identical app servers into one collapsed group named after its website', () => {
    const sim = groupedStarter();
    const [group] = groups(sim);
    const website = sim.getState().nodes.get('website');
    expect(group).toMatchObject({ members: APPS, expanded: false, name: `${website?.label} app` });
  });

  it('needs the Groups upgrade to form or grow a group; existing groups keep working (D193)', () => {
    const sim = starterSim();
    const locked = { ok: false, error: 'Unlock Groups in the Tech tab first' };
    sim.dispatch({ type: 'unlearnTech', techId: 'groups' });
    expect(sim.dispatch({ type: 'group', items: ['app-1', 'app-2'] })).toEqual(locked);
    expect(groups(sim)).toEqual([]);
    // What can't be grouped anyway says why instead.
    expect(sim.dispatch({ type: 'group', items: ['app-1', 'redis'] })).toMatchObject({
      error: expect.stringContaining('same kind') as unknown,
    });

    expect(sim.dispatch({ type: 'unlockTech', techId: 'groups' })).toEqual({ ok: true });
    expect(sim.dispatch({ type: 'group', items: ['app-1', 'app-2'] })).toEqual({ ok: true });
    sim.dispatch({ type: 'unlearnTech', techId: 'groups' });
    const groupId = groups(sim)[0]?.id as string;
    expect(sim.dispatch({ type: 'group', items: [groupId, 'app-3'] })).toEqual(locked);
    expect(sim.dispatch({ type: 'setGroupExpanded', groupId, expanded: true })).toEqual({ ok: true });
    expect(sim.dispatch({ type: 'ungroup', groupId })).toEqual({ ok: true });
  });

  it('lets a node linked from a cluster group join it, even without the upgrade (D096, D193)', () => {
    const sim = testSimulation({ seed: 1, scenario: starterScenario });
    sim.dispatch({ type: 'group', items: ['pg-1', 'pg-2'] });
    sim.dispatch({ type: 'unlearnTech', techId: 'groups' });
    sim.dispatch({ type: 'addNode', componentType: 'postgres', position: { x: 0, y: 0 }, host: 'new' });
    const fresh = [...sim.getState().nodes.keys()].at(-1) as string;
    expect(sim.dispatch({ type: 'link', source: 'pg-1', target: fresh })).toEqual({ ok: true });
    expect(groups(sim)[0]?.members).toEqual(['pg-1', 'pg-2', fresh]);
  });

  it('is locked in a new game, and again after a reset (D193)', () => {
    const sim = new Simulation({ seed: 1, scenario: starterScenario });
    const refused = { ok: false, error: 'Unlock Groups in the Tech tab first' };
    expect([...sim.getState().unlocked]).toEqual([]);
    expect(sim.dispatch({ type: 'group', items: APPS })).toEqual(refused);
    giveTechPoints(sim);
    expect(sim.dispatch({ type: 'unlockTech', techId: 'groups' })).toEqual({ ok: true });
    sim.dispatch({ type: 'loadScenario', scenario: starterScenario });
    expect(sim.dispatch({ type: 'group', items: APPS })).toEqual(refused);
  });

  it('is a view only: a grouped world runs exactly like the same world ungrouped (D063)', () => {
    const plain = starterSim();
    const grouped = groupedStarter();
    expect(runAndCollect(grouped, 5)).toEqual(runAndCollect(plain, 5));
  });

  it('refuses components that are not identical, with the reason (D064)', () => {
    const sim = starterSim();
    expect(sim.dispatch({ type: 'group', items: ['website', 'lb'] })).toMatchObject({
      ok: false,
      error: expect.stringContaining('website') as unknown,
    });
    expect(sim.dispatch({ type: 'group', items: ['app-1', 'redis'] })).toMatchObject({
      ok: false,
      error: expect.stringContaining('same kind') as unknown,
    });
    sim.dispatch({ type: 'disconnect', edgeId: 'app-2->redis' });
    expect(sim.dispatch({ type: 'group', items: ['app-1', 'app-2'] })).toEqual({
      ok: false,
      error: "App 2 isn't wired to Redis",
    });
    expect(groups(sim)).toEqual([]);
  });

  it('refuses app servers of different websites and load balancers of different layers', () => {
    const sim = testSimulation({ seed: 1, scenario: emptyScenario });
    sim.dispatch({ type: 'addNode', componentType: 'website', position: { x: 0, y: 0 } });
    sim.dispatch({ type: 'addNode', componentType: 'website', position: { x: 0, y: 0 } });
    const [a, b] = [...sim.getState().nodes.keys()];
    for (const websiteId of [a, b]) {
      sim.dispatch({
        type: 'addNode',
        componentType: 'appServer',
        websiteId,
        position: { x: 0, y: 0 },
        host: 'new',
      });
    }
    sim.dispatch({
      type: 'addNode',
      componentType: 'loadBalancer',
      layer: 4,
      position: { x: 0, y: 0 },
      host: 'new',
    });
    sim.dispatch({
      type: 'addNode',
      componentType: 'loadBalancer',
      layer: 7,
      position: { x: 0, y: 0 },
      host: 'new',
    });
    const ids = [...sim.getState().nodes.keys()];
    expect(sim.dispatch({ type: 'group', items: [ids[2] as string, ids[3] as string] })).toMatchObject({
      ok: false,
      error: expect.stringContaining("another website's application") as unknown,
    });
    expect(sim.dispatch({ type: 'group', items: [ids[4] as string, ids[5] as string] })).toMatchObject({
      ok: false,
      error: expect.stringContaining('layer') as unknown,
    });
  });

  it('lets an unwired node join by adopting the group wires, but refuses one wired differently (D069)', () => {
    const sim = groupedStarter();
    sim.dispatch({
      type: 'addNode',
      componentType: 'appServer',
      websiteId: 'website',
      position: { x: 0, y: 0 },
      host: 'new',
    });
    const fresh = [...sim.getState().nodes.keys()].at(-1) as string;
    expect(sim.dispatch({ type: 'group', items: ['app-1', fresh] })).toEqual({ ok: true });
    const state = sim.getState();
    expect(groups(sim)[0]?.members).toEqual([...APPS, fresh]);
    expect(outOf(state, fresh)).toEqual(outOf(state, 'app-1'));
    expect(wiredTo(state, fresh)).toEqual(['lb']);

    sim.dispatch({
      type: 'addNode',
      componentType: 'appServer',
      websiteId: 'website',
      position: { x: 0, y: 0 },
      host: 'new',
    });
    const other = [...sim.getState().nodes.keys()].at(-1) as string;
    sim.dispatch({ type: 'connect', source: other, target: 'redis' });
    expect(sim.dispatch({ type: 'group', items: [groups(sim)[0]?.id as string, other] })).toMatchObject({
      ok: false,
    });
  });

  it('wires every member when a wire goes to the group or to one member, and deletes it from all (D065)', () => {
    const sim = groupedStarter();
    sim.dispatch({ type: 'addNode', componentType: 'redis', position: { x: 0, y: 0 }, host: 'new' });
    const cache = [...sim.getState().nodes.keys()].at(-1) as string;
    const groupId = groups(sim)[0]?.id as string;

    expect(sim.dispatch({ type: 'connect', source: groupId, target: cache })).toEqual({ ok: true });
    for (const app of APPS) expect(outOf(sim.getState(), app)).toContain(cache);

    expect(sim.dispatch({ type: 'disconnect', edgeId: `app-2->${cache}` })).toEqual({ ok: true });
    for (const app of APPS) expect(outOf(sim.getState(), app)).not.toContain(cache);

    expect(sim.dispatch({ type: 'connect', source: 'app-3', target: cache })).toEqual({ ok: true });
    for (const app of APPS) expect(outOf(sim.getState(), app)).toContain(cache);

    expect(sim.dispatch({ type: 'connect', source: 'app-1', target: 'app-2' })).toMatchObject({ ok: false });
  });

  it('ungroups, lets a member leave, and dissolves a group left with one member (D070)', () => {
    const sim = groupedStarter();
    const groupId = groups(sim)[0]?.id as string;
    expect(sim.dispatch({ type: 'leaveGroup', nodeId: 'app-2' })).toEqual({ ok: true });
    expect(groups(sim)[0]?.members).toEqual(['app-1', 'app-3']);
    expect(outOf(sim.getState(), 'app-2')).toEqual(outOf(sim.getState(), 'app-1'));
    sim.dispatch({ type: 'removeNode', nodeId: 'app-3' });
    expect(groups(sim)).toEqual([]);

    const again = groupedStarter();
    expect(again.dispatch({ type: 'ungroup', groupId: groups(again)[0]?.id as string })).toEqual({
      ok: true,
    });
    expect(groups(again)).toEqual([]);
    expect(again.dispatch({ type: 'ungroup', groupId })).toMatchObject({ ok: false });
  });

  it('merges a group dropped onto an identical group instead of nesting (D074)', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'group', items: ['app-1', 'app-2'] });
    sim.dispatch({ type: 'leaveGroup', nodeId: 'app-2' }); // dissolves
    sim.dispatch({ type: 'group', items: ['app-1', 'app-2'] });
    const [first] = groups(sim);
    sim.dispatch({
      type: 'addNode',
      componentType: 'appServer',
      websiteId: 'website',
      position: { x: 0, y: 0 },
      host: 'new',
    });
    sim.dispatch({
      type: 'addNode',
      componentType: 'appServer',
      websiteId: 'website',
      position: { x: 0, y: 0 },
      host: 'new',
    });
    const [x, y] = [...sim.getState().nodes.keys()].slice(-2) as [string, string];
    sim.dispatch({ type: 'group', items: [x, y, 'app-3'] }); // the new ones adopt app-3's wires
    const second = groups(sim).find((group) => group.id !== first?.id);
    expect(sim.dispatch({ type: 'group', items: [first?.id as string, second?.id as string] })).toEqual({
      ok: true,
    });
    expect(groups(sim)).toHaveLength(1);
    expect(groups(sim)[0]).toMatchObject({ id: first?.id, members: ['app-1', 'app-2', x, y, 'app-3'] });
    expect(sim.dispatch({ type: 'group', items: [first?.id as string] })).toMatchObject({ ok: false });
  });

  it('renames, expands and moves a group: moving keeps the members layout', () => {
    const sim = groupedStarter();
    const groupId = groups(sim)[0]?.id as string;
    expect(sim.dispatch({ type: 'renameGroup', groupId, name: '  web tier ' })).toEqual({ ok: true });
    expect(sim.dispatch({ type: 'renameGroup', groupId, name: '' })).toMatchObject({ ok: false });
    expect(sim.dispatch({ type: 'setGroupExpanded', groupId, expanded: true })).toEqual({ ok: true });
    expect(groups(sim)[0]).toMatchObject({ name: 'web tier', expanded: true });

    // Starter apps sit at (490, 60), (490, 160), (490, 260).
    sim.dispatch({ type: 'moveGroup', groupId, position: { x: 100, y: 0 } });
    const positions = APPS.map((id) => sim.getState().nodes.get(id)?.position);
    expect(positions).toEqual([
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 100, y: 200 },
    ]);
  });

  it('saves groups with their expanded state, and loads older saves without groups (D075)', () => {
    const sim = groupedStarter();
    sim.dispatch({ type: 'setGroupExpanded', groupId: groups(sim)[0]?.id as string, expanded: true });
    const parsed = parseSave(JSON.stringify(sim.save()));
    if (!parsed.ok) throw new Error(parsed.error);
    const restored = testSimulation({ seed: 7, scenario: emptyScenario });
    restored.dispatch({ type: 'loadSave', save: parsed.save });
    expect(groups(restored)).toEqual([expect.objectContaining({ members: APPS, expanded: true })]);

    const old = JSON.parse(JSON.stringify(starterSim().save())) as {
      world: { groups?: unknown; ids: { nextGroup?: unknown } };
    };
    delete old.world.groups;
    delete old.world.ids.nextGroup;
    const migrated = parseSave(JSON.stringify(old));
    expect(migrated.ok && migrated.save.world.groups).toEqual([]);
  });
});

describe('cluster groups (D096)', () => {
  const fullStarter = () => testSimulation({ seed: 42, scenario: starterScenario });

  it('groups nodes of one SQL cluster, named after the cluster, and runs exactly as before', () => {
    const plain = starterSim();
    const sim = starterSim();
    expect(sim.dispatch({ type: 'group', items: ['pg-2', 'pg-1'] })).toEqual({ ok: true });
    const cluster = sim.getState().nodes.get('pg-1');
    expect(groups(sim)[0]).toMatchObject({
      members: ['pg-2', 'pg-1'],
      name: cluster?.type === 'postgres' ? cluster.cluster : '',
    });
    expect(runAndCollect(sim, 5)).toEqual(runAndCollect(plain, 5));
  });

  it('groups Elasticsearch and MySQL nodes of one cluster', () => {
    const sim = fullStarter();
    expect(sim.dispatch({ type: 'group', items: ['es-1', 'es-2', 'es-3'] })).toEqual({ ok: true });
    expect(sim.dispatch({ type: 'group', items: ['my-1', 'my-2'] })).toEqual({ ok: true });
    expect(groups(sim).map((group) => group.members)).toEqual([
      ['es-1', 'es-2', 'es-3'],
      ['my-1', 'my-2'],
    ]);
  });

  it('refuses nodes of different clusters: link them first', () => {
    const sim = fullStarter();
    expect(sim.dispatch({ type: 'group', items: ['pg-1', 'pg-3'] })).toMatchObject({
      ok: false,
      error: expect.stringContaining('link it first') as unknown,
    });
    sim.dispatch({ type: 'addNode', componentType: 'elasticsearch', position: { x: 0, y: 0 }, host: 'new' });
    const lone = [...sim.getState().nodes.keys()].at(-1) as string;
    expect(sim.dispatch({ type: 'group', items: ['es-1', lone] })).toMatchObject({ ok: false });
  });

  it('allows a part of a cluster: two of three nodes', () => {
    const sim = fullStarter();
    expect(sim.dispatch({ type: 'group', items: ['es-1', 'es-2'] })).toEqual({ ok: true });
    expect(groups(sim)[0]?.members).toEqual(['es-1', 'es-2']);
  });

  it('a node linked from a group joins it and adopts its wires', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'group', items: ['pg-1', 'pg-2'] });
    const groupId = groups(sim)[0]?.id as string;
    sim.dispatch({ type: 'addNode', componentType: 'postgres', position: { x: 0, y: 0 }, host: 'new' });
    const added = [...sim.getState().nodes.keys()].at(-1) as string;
    expect(sim.dispatch({ type: 'link', source: groupId, target: added })).toEqual({ ok: true });
    expect(groups(sim)[0]?.members).toEqual(['pg-1', 'pg-2', added]);
    expect(wiredTo(sim.getState(), added).sort()).toEqual(APPS);
  });

  it('a linked node with other wires joins the cluster but stays beside the group', () => {
    const sim = fullStarter();
    sim.dispatch({ type: 'group', items: ['pg-1', 'pg-2'] });
    expect(sim.dispatch({ type: 'link', source: 'pg-1', target: 'pg-3' })).toEqual({ ok: true });
    expect(groups(sim)[0]?.members).toEqual(['pg-1', 'pg-2']);
  });

  it('a member that leaves its cluster leaves its group, and a group of one dissolves', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'group', items: ['pg-1', 'pg-2'] });
    for (const app of APPS) sim.dispatch({ type: 'disconnect', edgeId: `${app}->pg-2` });
    expect(groups(sim)[0]?.members).toEqual(['pg-1', 'pg-2']);
    expect(sim.dispatch({ type: 'unlink', nodeId: 'pg-2' })).toEqual({ ok: true });
    expect(groups(sim)).toEqual([]);
  });

  it('refuses linking a group as the node that joins', () => {
    const sim = fullStarter();
    sim.dispatch({ type: 'group', items: ['my-1', 'my-2'] });
    const groupId = groups(sim)[0]?.id as string;
    expect(canLinkEnds(sim.getState(), 'pg-3', groupId)).toMatchObject({ ok: false });
  });
});
