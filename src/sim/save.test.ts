import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from './config';
import { parseSave } from './save';
import { emptyScenario } from './scenarios/starter';
import { Simulation } from './simulation';
import { run, runAndCollect, starterSim } from './testing';

describe('saves (D028)', () => {
  it('resumes exactly: a restored world continues identically to the original', () => {
    const original = starterSim();
    original.dispatch({ type: 'setNodeUp', nodeId: 'pg-1', up: false });
    run(original, 3.3); // packets in flight, writes failing

    const text = JSON.stringify(original.save());
    const parsed = parseSave(text);
    if (!parsed.ok) throw new Error(parsed.error);
    const restored = new Simulation({ seed: 999, scenario: emptyScenario });
    expect(restored.dispatch({ type: 'loadSave', save: parsed.save }).ok).toBe(true);

    expect(restored.getState().packets.length).toBeGreaterThan(0);
    expect(runAndCollect(restored, 5)).toEqual(runAndCollect(original, 5));
    expect(JSON.stringify(restored.save())).toEqual(JSON.stringify(original.save()));
  });

  it('is detached from the live world', () => {
    const sim = starterSim();
    const save = sim.save();
    sim.dispatch({ type: 'removeNode', nodeId: 'lb' });
    expect(save.world.nodes.some((node) => node.id === 'lb')).toBe(true);
  });

  it('rejects text that is not a valid save, with a readable reason', () => {
    expect(parseSave('not json')).toMatchObject({ ok: false });
    expect(parseSave('{"format":"something-else"}')).toMatchObject({ ok: false });
    const good = JSON.parse(JSON.stringify(starterSim().save())) as { version: number };
    expect(parseSave(JSON.stringify({ ...good, version: 99 }))).toMatchObject({
      ok: false,
      error: expect.stringContaining('version 99') as unknown,
    });
    const broken = JSON.parse(JSON.stringify(starterSim().save())) as { world: { edges: unknown[] } };
    broken.world.edges.push({ id: 'x', source: 'nope', target: 'lb' });
    expect(parseSave(JSON.stringify(broken))).toMatchObject({ ok: false });
  });

  it('migrates older saves: v1 failover timers and v2 replication edges are dropped (D031)', () => {
    const current = JSON.parse(JSON.stringify(starterSim().save())) as {
      version: number;
      world: { edges: Record<string, unknown>[] };
    };
    const v1 = { ...current, version: 1, world: { ...current.world, primaryMissingSeconds: {} } };
    const v2 = {
      ...current,
      version: 2,
      world: {
        ...current.world,
        edges: [
          ...current.world.edges.map((edge) => ({ ...edge, kind: 'wire' })),
          { id: 'pg-1<->pg-2', kind: 'replication', source: 'pg-1', target: 'pg-2' },
        ],
      },
    };
    for (const old of [v1, v2]) {
      const parsed = parseSave(JSON.stringify(old));
      if (!parsed.ok) throw new Error(parsed.error);
      expect(parsed.save.version).toBe(4);
      expect(parsed.save.world).not.toHaveProperty('primaryMissingSeconds');
      expect(parsed.save.world.edges).toEqual(current.world.edges);
      const sim = new Simulation({ seed: 1, scenario: emptyScenario });
      expect(sim.dispatch({ type: 'loadSave', save: parsed.save }).ok).toBe(true);
      expect(sim.dispatch({ type: 'promote', nodeId: 'pg-2' }).ok).toBe(true);
    }
  });

  it('migrates v3 saves: each component gets a VM of its own, the website none (D033)', () => {
    const current = JSON.parse(JSON.stringify(starterSim().save())) as {
      version: number;
      world: { nodes: Record<string, unknown>[]; vms?: unknown; ids: Record<string, unknown> };
    };
    const ids = { ...current.world.ids };
    delete ids.nextVm;
    const v3 = {
      ...current,
      version: 3,
      world: {
        ...current.world,
        vms: undefined,
        ids,
        nodes: current.world.nodes.map((node) => {
          const copy = { ...node };
          delete copy.vmId;
          return copy;
        }),
      },
    };
    const parsed = parseSave(JSON.stringify(v3));
    if (!parsed.ok) throw new Error(parsed.error);
    const { world } = parsed.save;
    expect(world.vms).toHaveLength(world.nodes.length - 1);
    expect(world.nodes.find((n) => n.type === 'website')?.vmId).toBeNull();
    const hosts = world.nodes.filter((n) => n.type !== 'website').map((n) => n.vmId);
    expect(new Set(hosts).size).toBe(hosts.length);
    const boxes = world.vms.map((vm) => `${vm.position.x},${vm.position.y}`);
    expect(new Set(boxes).size).toBe(boxes.length);

    const sim = new Simulation({ seed: 1, scenario: emptyScenario });
    expect(sim.dispatch({ type: 'loadSave', save: parsed.save }).ok).toBe(true);
    // New VMs don't collide with migrated ones.
    sim.dispatch({ type: 'createVm' });
    expect(sim.getState().vms.size).toBe(world.vms.length + 1);
  });

  it('gives websites the default TTL and fresh resolver caches in saves from before D041', () => {
    const save = JSON.parse(JSON.stringify(starterSim().save())) as {
      world: { nodes: Record<string, unknown>[] };
    };
    for (const node of save.world.nodes) {
      if (node.type !== 'website') continue;
      delete node.ttlSeconds;
      delete node.resolvers;
      delete node.resolverCursor;
      node.roundRobinCursor = 0; // D040's field, briefly saved
    }
    const parsed = parseSave(JSON.stringify(save));
    if (!parsed.ok) throw new Error(parsed.error);
    const website = parsed.save.world.nodes.find((node) => node.type === 'website');
    if (website?.type !== 'website') throw new Error('no website');
    expect(website.ttlSeconds).toBe(SIM_CONFIG.dns.defaultTtlSeconds);
    expect(website.resolvers).toHaveLength(SIM_CONFIG.dns.resolverGroups);
    expect('roundRobinCursor' in website).toBe(false);
    const restored = new Simulation({ seed: 1, scenario: emptyScenario });
    expect(restored.dispatch({ type: 'loadSave', save: parsed.save }).ok).toBe(true);
    expect(runAndCollect(restored, 5).every((o) => o.result === 'served')).toBe(true);
  });

  it('keeps VMs across a save and load', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setVmUp', vmId: 'vm-db', up: false });
    const copy = new Simulation({ seed: 1, scenario: emptyScenario });
    copy.dispatch({ type: 'loadSave', save: sim.save() });
    expect(copy.getState().vms.get('vm-db')).toMatchObject({ name: 'db-1', up: false });
    expect(copy.getState().nodes.get('pg-1')?.vmId).toBe('vm-db');
  });

  it('refuses a v4 save without VMs, or a node on an unknown VM', () => {
    const good = JSON.parse(JSON.stringify(starterSim().save())) as {
      world: { vms?: unknown; nodes: Record<string, unknown>[] };
    };
    expect(parseSave(JSON.stringify({ ...good, world: { ...good.world, vms: undefined } }))).toMatchObject({
      ok: false,
    });
    const nodes = good.world.nodes.map((n) => (n.id === 'lb' ? { ...n, vmId: 'nope' } : n));
    expect(parseSave(JSON.stringify({ ...good, world: { ...good.world, nodes } }))).toMatchObject({
      ok: false,
    });
  });

  it('signals a newly loaded world (save, Reset or Clear) so the UI can close stale panels', () => {
    const sim = starterSim();
    const before = sim.getState().worldGeneration;
    sim.dispatch({ type: 'loadSave', save: sim.save() });
    expect(sim.getState().worldGeneration).toBe(before + 1);
    sim.dispatch({ type: 'loadScenario', scenario: emptyScenario });
    expect(sim.getState().worldGeneration).toBe(before + 2);
    sim.dispatch({ type: 'removeNode', nodeId: 'nothing' });
    expect(sim.getState().worldGeneration).toBe(before + 2);
  });
});
