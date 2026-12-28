import { describe, expect, it } from 'vitest';
import { randomAppNeeds } from './components/website';
import { SIM_CONFIG } from './config';
import { Rng, createRngState } from './rng';
import { parseSave } from './save';
import type { Scenario } from './scenarios/scenario';
import { nodeOutputs } from './selectors';
import { Simulation } from './simulation';
import {
  handledBy,
  run,
  runAndCollect,
  runUntilStarted,
  TEST_SEED,
  testSimulation,
  ROUND_TRIP_SECONDS,
} from './testing';
import type { AppNeeds } from './types';

/**
 * A website whose app has `needs`, one app server, a SQL node of the app's engine, and a Redis if
 * `redis`, wired to the app server if the app uses Redis.
 */
function world(needs: AppNeeds, redis = needs.redis !== 'none'): Simulation {
  const wireRedis = redis && needs.redis !== 'none';
  const scenario: Scenario = {
    name: 'App needs',
    nodes: [
      { id: 'site', type: 'website', position: { x: 0, y: 0 }, users: 2000, app: needs },
      { id: 'app', type: 'appServer', position: { x: 200, y: 0 }, websiteId: 'site' },
      { id: 'db', type: needs.sql, position: { x: 400, y: 0 } },
      ...(redis ? [{ id: 'redis', type: 'redis' as const, position: { x: 400, y: 100 } }] : []),
    ],
    edges: [['site', 'app'], ['app', 'db'], ...(wireRedis ? [['app', 'redis'] as const] : [])],
  };
  const sim = testSimulation({ seed: TEST_SEED, scenario });
  run(sim, 2);
  return sim;
}

describe('app needs (D051)', () => {
  it('draws needs with the configured odds, deterministically', () => {
    const rng = new Rng(createRngState(TEST_SEED));
    const draws = Array.from({ length: 4000 }, () => randomAppNeeds(rng));
    const share = (test: (needs: AppNeeds) => boolean) => draws.filter(test).length / draws.length;
    expect(share((n) => n.sql === 'mysql')).toBeCloseTo(SIM_CONFIG.app.mysqlChance, 1);
    expect(share((n) => n.redis === 'cache')).toBeCloseTo(SIM_CONFIG.app.redisCacheChance, 1);
    expect(share((n) => n.redis === 'store')).toBeCloseTo(SIM_CONFIG.app.redisStoreChance, 1);
    const again = new Rng(createRngState(TEST_SEED));
    expect(Array.from({ length: 4000 }, () => randomAppNeeds(again))).toEqual(draws);
  });

  it('gives a new website random needs', () => {
    const sim = world({ sql: 'postgres', redis: 'none', search: false });
    for (let i = 0; i < 20; i++) {
      sim.dispatch({ type: 'addNode', componentType: 'website', position: { x: 0, y: 0 } });
    }
    const engines = new Set<string>();
    for (const node of sim.getState().nodes.values()) if (node.type === 'website') engines.add(node.app.sql);
    expect(engines).toEqual(new Set(['postgres', 'mysql']));
  });

  it('serves a MySQL app from its MySQL source', () => {
    const outcomes = runAndCollect(world({ sql: 'mysql', redis: 'none', search: false }), 10);
    expect(outcomes.length).toBeGreaterThan(100);
    expect(outcomes.every((o) => o.result === 'served' && handledBy(o) === 'db')).toBe(true);
  });

  it('refuses wires to an engine or a Redis the app does not use', () => {
    const sim = world({ sql: 'mysql', redis: 'none', search: false }, true);
    expect(sim.getState().edges.has('app->redis')).toBe(false);
    sim.dispatch({ type: 'addNode', componentType: 'postgres', position: { x: 0, y: 0 }, host: 'new' });
    const pg = [...sim.getState().nodes.values()].find((n) => n.type === 'postgres');
    if (!pg) throw new Error('missing postgres');
    const toPg = sim.dispatch({ type: 'connect', source: 'app', target: pg.id });
    expect(toPg).toEqual({ ok: false, error: expect.stringContaining('uses MySQL') });
    const toRedis = sim.dispatch({ type: 'connect', source: 'app', target: 'redis' });
    expect(toRedis).toEqual({ ok: false, error: expect.stringContaining("doesn't use Redis") });
  });

  it('shows on an app server only the outputs its app uses', () => {
    const state = (needs: AppNeeds) => world(needs).getState();
    const outputs = (needs: AppNeeds) => {
      const s = state(needs);
      const app = s.nodes.get('app');
      if (!app) throw new Error('missing app');
      return nodeOutputs(s, app);
    };
    expect(outputs({ sql: 'mysql', redis: 'none', search: false })).toEqual(['mysql']);
    expect(outputs({ sql: 'postgres', redis: 'store', search: false })).toEqual(['postgres', 'redis']);
  });

  it('with Redis as a cache: serves reads from it, and falls back to SQL without it or while it is down', () => {
    const reads = (sim: Simulation) => runAndCollect(sim, 10).filter((o) => o.kind === 'read');
    const cached = reads(world({ sql: 'postgres', redis: 'cache', search: false }));
    expect(cached.filter((o) => handledBy(o) === 'redis').length / cached.length).toBeGreaterThan(0.7);

    const without = reads(world({ sql: 'postgres', redis: 'cache', search: false }, false));
    expect(without.every((o) => o.result === 'served' && handledBy(o) === 'db')).toBe(true);

    const down = world({ sql: 'postgres', redis: 'cache', search: false });
    down.dispatch({ type: 'setNodeUp', nodeId: 'redis', up: false });
    run(down, ROUND_TRIP_SECONDS);
    expect(reads(down).every((o) => o.result === 'served' && handledBy(o) === 'db')).toBe(true);
  });

  it('with Redis as a data store: serves its share of reads and writes there, which fail without it', () => {
    const outcomes = runAndCollect(world({ sql: 'postgres', redis: 'store', search: false }), 20);
    expect(outcomes.every((o) => o.result === 'served')).toBe(true);
    const share = outcomes.filter((o) => handledBy(o) === 'redis').length / outcomes.length;
    expect(share).toBeGreaterThan(SIM_CONFIG.redis.storeShare - 0.07);
    expect(share).toBeLessThan(SIM_CONFIG.redis.storeShare + 0.07);
    expect(outcomes.some((o) => handledBy(o) === 'redis' && o.kind === 'write')).toBe(true);

    const without = runAndCollect(world({ sql: 'postgres', redis: 'store', search: false }, false), 20);
    const failed = without.filter((o) => o.result === 'failed');
    expect(failed.every((o) => o.nodeId === 'app' && o.reason === 'noRoute')).toBe(true);
    expect(failed.length / without.length).toBeGreaterThan(SIM_CONFIG.redis.storeShare - 0.07);

    const down = world({ sql: 'postgres', redis: 'store', search: false });
    down.dispatch({ type: 'setNodeUp', nodeId: 'redis', up: false });
    run(down, ROUND_TRIP_SECONDS);
    const downFailed = runAndCollect(down, 10).filter((o) => o.result === 'failed');
    expect(downFailed.length).toBeGreaterThan(0);
    expect(downFailed.every((o) => o.nodeId === 'redis' && o.reason === 'nodeDown')).toBe(true);
  });

  it('loads saves from before app needs as a Postgres app with a Redis cache', () => {
    const save = world({ sql: 'mysql', redis: 'store', search: false }).save();
    const old = JSON.parse(JSON.stringify(save)) as {
      world: { nodes: Record<string, unknown>[]; ids: { perType: Record<string, unknown> } };
    };
    for (const node of old.world.nodes) delete node.app;
    delete old.world.ids.perType.mysql;
    const parsed = parseSave(JSON.stringify(old));
    if (!parsed.ok) throw new Error(parsed.error);
    const site = parsed.save.world.nodes.find((n) => n.type === 'website');
    expect(site?.type === 'website' && site.app).toEqual({ sql: 'postgres', redis: 'cache', search: false });
    expect(parsed.save.world.ids.perType.mysql).toBe(0);
  });
});

describe('MySQL clusters (D051)', () => {
  const addDb = (sim: Simulation, type: 'postgres' | 'mysql') => {
    sim.dispatch({ type: 'addNode', componentType: type, position: { x: 0, y: 0 }, host: 'new' });
    const nodes = [...sim.getState().nodes.values()].filter((n) => n.type === type);
    const node = nodes[nodes.length - 1];
    if (!node) throw new Error(`missing ${type}`);
    return node.id;
  };

  it('links MySQL nodes into a cluster, never with Postgres, and promotes a replica by hand', () => {
    const sim = world({ sql: 'mysql', redis: 'none', search: false });
    const replica = addDb(sim, 'mysql');
    const pg = addDb(sim, 'postgres');
    expect(sim.dispatch({ type: 'link', source: 'db', target: pg }).ok).toBe(false);
    expect(sim.dispatch({ type: 'link', source: 'db', target: replica }).ok).toBe(true);
    expect(sim.dispatch({ type: 'connect', source: 'app', target: replica }).ok).toBe(true);
    // The new replica installs and starts first (D156).
    runUntilStarted(sim);

    sim.dispatch({ type: 'setNodeUp', nodeId: 'db', up: false });
    run(sim, ROUND_TRIP_SECONDS);
    expect(runAndCollect(sim, 3).every((o) => o.result === 'failed')).toBe(true);
    expect(sim.dispatch({ type: 'promote', nodeId: replica }).ok).toBe(true);
    run(sim, SIM_CONFIG.resources.promoteSeconds + ROUND_TRIP_SECONDS);
    const outcomes = runAndCollect(sim, 5);
    expect(outcomes.length).toBeGreaterThan(0);
    expect(outcomes.every((o) => o.result === 'served' && handledBy(o) === replica)).toBe(true);
  });
});
