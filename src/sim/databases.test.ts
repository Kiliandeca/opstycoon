import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from './config';
import {
  bytesPerWrite,
  databaseList,
  databaseNameFor,
  findDatabase,
  missingDatabase,
  randomAppTraits,
  randomStartBytes,
  writeRatioOf,
} from './databases';
import { Rng, createRngState } from './rng';
import { parseSave } from './save';
import type { Scenario } from './scenarios/scenario';
import { Simulation } from './simulation';
import {
  handledBy,
  run,
  runAndCollect,
  starterSim,
  TEST_SEED,
  testSimulation,
  ROUND_TRIP_SECONDS,
} from './testing';
import type { AppTraits, NodeId, SqlNode, WebsiteNode } from './types';

const NEUTRAL: AppTraits = { dataSize: 1, writeShare: 1 };

/**
 * Two Postgres websites, each with one app server: `a` uses cluster `one` (db-1 primary + db-2
 * replica); `b` uses cluster `one` too when `shared`, else its own `two` (db-3). No Redis.
 */
function world(options: { shared?: boolean; traitsA?: AppTraits } = {}): Simulation {
  const scenario: Scenario = {
    name: 'Databases',
    nodes: [
      {
        id: 'a',
        type: 'website',
        position: { x: 0, y: 0 },
        label: 'shop-a.io',
        app: { sql: 'postgres', redis: 'none', search: false },
        traits: options.traitsA ?? NEUTRAL,
      },
      {
        id: 'b',
        type: 'website',
        position: { x: 0, y: 200 },
        label: 'blog-b.dev',
        app: { sql: 'postgres', redis: 'none', search: false },
        traits: NEUTRAL,
      },
      { id: 'app-a', type: 'appServer', position: { x: 200, y: 0 }, websiteId: 'a' },
      { id: 'app-b', type: 'appServer', position: { x: 200, y: 200 }, websiteId: 'b' },
      { id: 'db-1', type: 'postgres', position: { x: 400, y: 0 }, cluster: 'one', role: 'primary' },
      { id: 'db-2', type: 'postgres', position: { x: 400, y: 100 } },
      { id: 'db-3', type: 'postgres', position: { x: 400, y: 200 }, cluster: 'two' },
    ],
    links: [['db-1', 'db-2']],
    edges: [
      ['a', 'app-a'],
      ['b', 'app-b'],
      ['app-a', 'db-1'],
      ['app-a', 'db-2'],
      ['app-b', options.shared ? 'db-1' : 'db-3'],
    ],
  };
  return testSimulation({ seed: TEST_SEED, scenario });
}

const sql = (sim: Simulation, id: NodeId): SqlNode => {
  const node = sim.getState().nodes.get(id);
  if (node?.type !== 'postgres' && node?.type !== 'mysql') throw new Error(`${id} is not SQL`);
  return node as SqlNode;
};

const website = (sim: Simulation, id: NodeId): WebsiteNode => {
  const node = sim.getState().nodes.get(id);
  if (node?.type !== 'website') throw new Error(`${id} is not a website`);
  return node as WebsiteNode;
};

const names = (node: SqlNode) => node.databases.map((db) => db.name);

describe('logical databases (D052, D053)', () => {
  it('creates the database on the first cluster the app reaches, on every member', () => {
    const sim = world();
    expect(website(sim, 'a').database).toMatchObject({ name: 'shop_a_io', created: false });
    expect(sql(sim, 'db-1').databases).toEqual([]);
    run(sim, ROUND_TRIP_SECONDS);
    expect(website(sim, 'a').database.created).toBe(true);
    expect(names(sql(sim, 'db-1'))).toEqual(['shop_a_io']);
    expect(names(sql(sim, 'db-2'))).toEqual(['shop_a_io']);
    expect(names(sql(sim, 'db-3'))).toEqual(['blog_b_dev']);
  });

  it('starts at its start size times the data-size trait, and grows by each write in data time', () => {
    const traitsA = { dataSize: 2, writeShare: 1 };
    const sim = world({ traitsA });
    // Enough traffic for a steady count of writes, whatever a new website's users (D127).
    sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'a', users: 2000 });
    const start = website(sim, 'a').database.startBytes;
    const outcomes = runAndCollect(sim, 10);
    // Writes answered by db-1: served, or with their response still on the way back (I-130).
    const writes =
      outcomes.filter((o) => handledBy(o) === 'db-1' && o.kind === 'write' && o.result === 'served').length +
      sim.getState().packets.filter((p) => p.response && p.answeredBy === 'db-1' && p.kind === 'write')
        .length;
    expect(writes).toBeGreaterThan(30);
    const expected =
      Math.round(start * 2) + writes * SIM_CONFIG.data.bytesPerWrite * 2 * SIM_CONFIG.data.timeScale;
    expect(findDatabase(sql(sim, 'db-1'), 'a')?.bytes).toBeCloseTo(expected, 6);
    // The replica is kept in sync (no replication lag yet).
    expect(findDatabase(sql(sim, 'db-2'), 'a')?.bytes).toBeCloseTo(expected, 6);
  });

  it('lets several websites share a cluster, each with its own database (D053)', () => {
    const sim = world({ shared: true });
    run(sim, ROUND_TRIP_SECONDS);
    expect(names(sql(sim, 'db-1')).sort()).toEqual(['blog_b_dev', 'shop_a_io']);
    expect(names(sql(sim, 'db-2')).sort()).toEqual(['blog_b_dev', 'shop_a_io']);
    expect(sql(sim, 'db-3').databases).toEqual([]);
  });

  it('fails every query on a cluster without the database once it exists elsewhere', () => {
    const sim = world();
    run(sim, ROUND_TRIP_SECONDS);
    for (const edge of [...sim.getState().edges.values()]) {
      if (edge.source === 'app-a') sim.dispatch({ type: 'disconnect', edgeId: edge.id });
    }
    expect(sim.dispatch({ type: 'connect', source: 'app-a', target: 'db-3' }).ok).toBe(true);
    expect(missingDatabase(sim.getState(), 'app-a')).toEqual({
      name: 'shop_a_io',
      cluster: 'two',
      engine: 'postgres',
    });
    run(sim, 1);
    const atDb3 = runAndCollect(sim, 5).filter((o) => handledBy(o) === 'db-3');
    const fromA = atDb3.filter((o) => o.result === 'failed');
    expect(fromA.length).toBeGreaterThan(20);
    expect(fromA.every((o) => o.reason === 'unknownDatabase')).toBe(true);
    // b's own requests there still work, and a's database wasn't created on db-3.
    expect(atDb3.some((o) => o.result === 'served')).toBe(true);
    expect(names(sql(sim, 'db-3'))).toEqual(['blog_b_dev']);
  });

  it('lists the system databases first, then the websites', () => {
    const sim = world();
    run(sim, ROUND_TRIP_SECONDS);
    const list = databaseList(sim.getState(), 'db-1');
    expect(list.map((entry) => [entry.name, entry.system])).toEqual([
      ['postgres', true],
      ['template0', true],
      ['template1', true],
      ['shop_a_io', false],
    ]);
    expect(list[3]).toMatchObject({ websiteLabel: 'shop-a.io', inUse: true });
    expect(list[0]?.bytes).toBeNull();
  });

  it("lists MySQL's system databases for a MySQL node", () => {
    const sim = starterSim();
    sim.dispatch({ type: 'addNode', componentType: 'mysql', position: { x: 0, y: 0 }, host: 'new' });
    const node = [...sim.getState().nodes.values()].find((n) => n.type === 'mysql');
    expect(databaseList(sim.getState(), node?.id ?? '').map((entry) => entry.name)).toEqual([
      'information_schema',
      'mysql',
      'performance_schema',
      'sys',
    ]);
  });
});

describe('databases on cluster splits and joins (D060)', () => {
  it('keeps a copy on each side of a split; the copies grow apart', () => {
    const sim = world();
    run(sim, ROUND_TRIP_SECONDS);
    expect(sim.dispatch({ type: 'unlink', nodeId: 'db-2' }).ok).toBe(false); // app-a is wired to both
    const wire = [...sim.getState().edges.values()].find((e) => e.source === 'app-a' && e.target === 'db-2');
    sim.dispatch({ type: 'disconnect', edgeId: wire?.id ?? '' });
    expect(sim.dispatch({ type: 'unlink', nodeId: 'db-2' }).ok).toBe(true);
    const frozen = findDatabase(sql(sim, 'db-2'), 'a')?.bytes ?? 0;
    run(sim, 5);
    expect(findDatabase(sql(sim, 'db-2'), 'a')?.bytes).toBe(frozen);
    expect(findDatabase(sql(sim, 'db-1'), 'a')?.bytes).toBeGreaterThan(frozen);
    expect(databaseList(sim.getState(), 'db-2').at(-1)).toMatchObject({ name: 'shop_a_io', inUse: false });
  });

  it("gives a joining node the cluster's data and drops its own", () => {
    const sim = world();
    run(sim, ROUND_TRIP_SECONDS);
    expect(names(sql(sim, 'db-3'))).toEqual(['blog_b_dev']);
    const wire = [...sim.getState().edges.values()].find((e) => e.source === 'app-b');
    sim.dispatch({ type: 'disconnect', edgeId: wire?.id ?? '' });
    expect(sim.dispatch({ type: 'link', source: 'db-1', target: 'db-3' }).ok).toBe(true);
    expect(names(sql(sim, 'db-3'))).toEqual(['shop_a_io']);
    expect(findDatabase(sql(sim, 'db-3'), 'a')?.bytes).toBe(findDatabase(sql(sim, 'db-1'), 'a')?.bytes);
    // blog-b's only copy is gone: wired back to its old node, now in cluster one, it fails.
    sim.dispatch({ type: 'connect', source: 'app-b', target: 'db-3' });
    expect(missingDatabase(sim.getState(), 'app-b')).toMatchObject({ name: 'blog_b_dev', cluster: 'one' });
  });
});

describe('app traits (D057, D058)', () => {
  it('draws traits within their ranges, with ×1 in the middle', () => {
    const rng = new Rng(createRngState(TEST_SEED));
    const draws = Array.from({ length: 4000 }, () => randomAppTraits(rng));
    const [sizeMin, sizeMax] = SIM_CONFIG.data.dataSizeRange;
    const [writeMin, writeMax] = SIM_CONFIG.data.writeShareRange;
    expect(draws.every((t) => t.dataSize >= sizeMin && t.dataSize <= sizeMax)).toBe(true);
    expect(draws.every((t) => t.writeShare >= writeMin && t.writeShare <= writeMax)).toBe(true);
    expect(draws.filter((t) => t.dataSize < 1).length / draws.length).toBeCloseTo(0.5, 1);
    const starts = Array.from({ length: 1000 }, () => randomStartBytes(rng));
    expect(Math.min(...starts)).toBeGreaterThanOrEqual(SIM_CONFIG.data.startMinBytes);
    expect(Math.max(...starts)).toBeLessThanOrEqual(SIM_CONFIG.data.startMaxBytes);
  });

  it('turns the write-share trait into 10% to 60% writes', () => {
    expect(writeRatioOf({ dataSize: 1, writeShare: 1 / 3 })).toBeCloseTo(0.1);
    expect(writeRatioOf({ dataSize: 1, writeShare: 2 })).toBeCloseTo(0.6);
    expect(bytesPerWrite({ dataSize: 4, writeShare: 1 })).toBe(2048 * 4 * 10);
  });

  it('sends more writes for a write-heavy app', () => {
    const sim = world({ traitsA: { dataSize: 1, writeShare: 2 } });
    const fromA = runAndCollect(sim, 30).filter((o) => handledBy(o) === 'db-1');
    const share = fromA.filter((o) => o.kind === 'write').length / fromA.length;
    expect(share).toBeGreaterThan(0.5);
    expect(share).toBeLessThan(0.7);
  });

  it('gives a new website random traits', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'addNode', componentType: 'website', position: { x: 0, y: 0 } });
    const added = [...sim.getState().nodes.values()].find((n) => n.type === 'website' && n.id !== 'website');
    expect(added?.type === 'website' && added.traits).not.toEqual(NEUTRAL);
  });
});

describe('database names', () => {
  it('derives a name that needs no quoting from the domain', () => {
    expect(databaseNameFor('shop-xyz.io')).toBe('shop_xyz_io');
    expect(databaseNameFor('Big.Shop--Now.com')).toBe('big_shop_now_com');
    expect(databaseNameFor('9lives.cat')).toBe('db_9lives_cat');
    expect(databaseNameFor('x'.repeat(80)).length).toBe(63);
  });
});

describe('saves with databases', () => {
  it('round-trips databases and traits', () => {
    const sim = world();
    run(sim, ROUND_TRIP_SECONDS);
    const parsed = parseSave(JSON.stringify(sim.save()));
    expect(parsed.ok).toBe(true);
    const restored = testSimulation({ seed: 1, scenario: { name: 'x', nodes: [], edges: [] } });
    if (parsed.ok) restored.dispatch({ type: 'loadSave', save: parsed.save });
    expect(restored.save().world).toEqual(sim.save().world);
  });

  it('gives websites from older saves average traits and an uncreated database', () => {
    const save = world().save();
    const old = JSON.parse(JSON.stringify(save)) as { world: { nodes: Record<string, unknown>[] } };
    for (const node of old.world.nodes) {
      delete node.traits;
      delete node.database;
      delete node.databases;
    }
    const parsed = parseSave(JSON.stringify(old));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const site = parsed.save.world.nodes.find((n) => n.id === 'a');
    expect(site?.type === 'website' && site.traits).toEqual(NEUTRAL);
    expect(site?.type === 'website' && site.database).toMatchObject({ name: 'shop_a_io', created: false });
    const db = parsed.save.world.nodes.find((n) => n.id === 'db-1');
    expect(db?.type === 'postgres' && db.databases).toEqual([]);
  });
});
