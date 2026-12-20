import { describe, expect, it } from 'vitest';
import { randomAppNeeds } from './components/website';
import { replicationLinks } from './clusters';
import { SIM_CONFIG } from './config';
import { Rng, createRngState } from './rng';
import { parseSave } from './save';
import type { Scenario } from './scenarios/scenario';
import { clusterHealth, indexHealth, indexPrefix, randomSearchIndices } from './search';
import { Simulation } from './simulation';
import { handledBy, run, runAndCollect, runUntilStarted, TEST_SEED, testSimulation } from './testing';
import type { ElasticsearchNode, SearchCluster } from './types';

/**
 * A website with search, one app server, a Postgres node, and `count` Elasticsearch nodes linked
 * into one cluster, each on its own VM, all wired to the app server.
 */
function world(count: number, wireSearch = true): Simulation {
  const es = Array.from({ length: count }, (_, i) => `es-${i + 1}`);
  const scenario: Scenario = {
    name: 'Search',
    nodes: [
      {
        id: 'site',
        type: 'website',
        position: { x: 0, y: 0 },
        // Within one app's capacity (D127, D133).
        users: 1500,
        app: { sql: 'postgres', redis: 'none', search: true },
      },
      { id: 'app', type: 'appServer', position: { x: 200, y: 0 }, websiteId: 'site' },
      { id: 'db', type: 'postgres', position: { x: 400, y: 0 } },
      ...es.map((id, i) => ({ id, type: 'elasticsearch' as const, position: { x: 400, y: 100 * (i + 1) } })),
    ],
    edges: [['site', 'app'], ['app', 'db'], ...(wireSearch ? es.map((id) => ['app', id] as const) : [])],
    links: es.slice(1).map((id) => ['es-1', id] as const),
  };
  return testSimulation({ seed: TEST_SEED, scenario });
}

/** The test cluster, found through es-1, or es-2 once es-1 is deleted. */
const clusterOf = (sim: Simulation): SearchCluster => {
  const node = (sim.getState().nodes.get('es-1') ?? sim.getState().nodes.get('es-2')) as ElasticsearchNode;
  const cluster = sim.getState().searchClusters.get(node.cluster);
  if (!cluster) throw new Error('no cluster');
  return cluster as SearchCluster;
};

const healthOf = (index: Parameters<typeof indexHealth>[0] | undefined) =>
  index === undefined ? undefined : indexHealth(index);

const vmOf = (sim: Simulation, id: string): string => sim.getState().nodes.get(id)?.vmId ?? '';

describe('Elasticsearch apps (D083, D086)', () => {
  it('draws search with the configured odds and gives a search app 2 or 3 prefixed indices', () => {
    const rng = new Rng(createRngState(TEST_SEED));
    const draws = Array.from({ length: 4000 }, () => randomAppNeeds(rng));
    expect(draws.filter((n) => n.search).length / draws.length).toBeCloseTo(SIM_CONFIG.app.searchChance, 1);
    const indices = randomSearchIndices(new Rng(createRngState(1)), 'pixelcart.io');
    expect(indices.length).toBeGreaterThanOrEqual(2);
    expect(indices.length).toBeLessThanOrEqual(3);
    expect(new Set(indices).size).toBe(indices.length);
    for (const name of indices) expect(name.startsWith('pixelcart-')).toBe(true);
    expect(indexPrefix('_Shop.example.com')).toBe('shop');
  });

  it('sends searches to Elasticsearch and indexes writes there after SQL', () => {
    const sim = world(2);
    const outcomes = runAndCollect(sim, 30);
    const served = outcomes.filter((o) => o.result === 'served');
    expect(outcomes.filter((o) => o.result === 'failed')).toEqual([]);
    expect(served.some((o) => o.kind === 'read' && handledBy(o).startsWith('es-'))).toBe(true);
    // A write is answered by Elasticsearch last: SQL first, then the app indexes it.
    expect(served.filter((o) => o.kind === 'write').every((o) => handledBy(o).startsWith('es-'))).toBe(true);
    const site = sim.getState().nodes.get('site');
    const names = site?.type === 'website' ? site.searchIndices : [];
    expect(
      clusterOf(sim)
        .indices.map((index) => index.name)
        .sort(),
    ).toEqual([...names].sort());
  });

  it('fails a search app without Elasticsearch: its searches and its writes', () => {
    const outcomes = runAndCollect(world(1, false), 20);
    const failed = outcomes.filter((o) => o.result === 'failed');
    expect(failed.some((o) => o.kind === 'write' && o.nodeId === 'app')).toBe(true);
    expect(failed.some((o) => o.kind === 'read' && o.nodeId === 'app')).toBe(true);
  });

  it('keeps 1 primary and 1 replica per index, never on the same node, green on 2 nodes', () => {
    const sim = world(2);
    run(sim, 30);
    const cluster = clusterOf(sim);
    for (const index of cluster.indices) {
      expect(index.copies.filter((c) => c.primary)).toHaveLength(1);
      expect(index.copies).toHaveLength(2);
      expect(new Set(index.copies.map((c) => c.nodeId)).size).toBe(2);
    }
    expect(clusterHealth(cluster)).toBe('green');
  });

  it('is yellow on a single node: the replica has nowhere to go', () => {
    const sim = world(1);
    run(sim, 20);
    const cluster = clusterOf(sim);
    expect(cluster.indices.length).toBeGreaterThan(0);
    expect(clusterHealth(cluster)).toBe('yellow');
  });

  it('waits for the replicas before answering an indexed write (D088)', () => {
    const sim = world(2);
    let waited = false;
    let acked = false;
    for (let i = 0; i < 20 * 60; i++) {
      sim.step();
      waited ||= sim.getState().packets.some((p) => p.waitingFor !== undefined);
      acked ||= sim.getState().searchPackets.some((p) => p.kind === 'ack');
    }
    expect(waited).toBe(true);
    expect(acked).toBe(true);
  });

  it("counts the replicas' round trip and indexing in the write's latency (D101)", () => {
    const sim = world(2);
    const { cpuSeconds } = SIM_CONFIG.resources;
    const hop = SIM_CONFIG.latency.networkHopSeconds;
    // The app, SQL and the primary's indexing, 4 hops to the primary, then the replica round trip.
    const least = cpuSeconds.app + cpuSeconds.sqlWrite + 2 * cpuSeconds.searchIndex + 6 * hop;
    let waiting: number | undefined;
    for (let i = 0; i < 20 * 60 && waiting === undefined; i++) {
      sim.step();
      waiting = sim.getState().packets.find((p) => p.waitingFor !== undefined)?.latency;
    }
    expect(waiting).toBeGreaterThanOrEqual(least - 1e-9);
  });
});

describe('Elasticsearch master election (D085)', () => {
  it('bootstraps the first node as master; with 3 nodes all vote', () => {
    const sim = world(3);
    run(sim, 1);
    const cluster = clusterOf(sim);
    expect(cluster.master).toBe('es-1');
    expect([...cluster.votingConfig].sort()).toEqual(['es-1', 'es-2', 'es-3']);
  });

  it('draws a cluster line between every pair of nodes; deleting one detaches a non-master', () => {
    const sim = world(3);
    run(sim, 1);
    const links = replicationLinks(sim.getState());
    expect(links.map((link) => [link.upstream, link.replica])).toEqual([
      ['es-1', 'es-2'],
      ['es-1', 'es-3'],
      ['es-2', 'es-3'],
    ]);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'es-1', up: false });
    run(sim, 0.1);
    const master = clusterOf(sim).master;
    for (const link of replicationLinks(sim.getState())) expect(link.replica).not.toBe(master);
  });

  it('keeps an odd voting configuration: with 2 nodes only one votes', () => {
    const sim = world(2);
    run(sim, 1);
    expect(clusterOf(sim).votingConfig).toEqual(['es-1']);
  });

  it('elects a new master at once when the master process dies', () => {
    const sim = world(3);
    run(sim, 2);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'es-1', up: false });
    run(sim, 0.1);
    const master = clusterOf(sim).master;
    expect(master === 'es-2' || master === 'es-3').toBe(true);
  });

  it('notices a dead VM only after the fault-detection timeouts', () => {
    const sim = world(3);
    run(sim, 2);
    sim.dispatch({ type: 'setVmUp', vmId: vmOf(sim, 'es-1'), up: false });
    run(sim, SIM_CONFIG.search.faultDetectionSeconds - 2);
    expect(clusterOf(sim).master).toBe('es-1');
    run(sim, 3);
    expect(clusterOf(sim).master).not.toBe('es-1');
    expect(clusterOf(sim).master).not.toBeNull();
  });

  it('falls into the 2-node trap: losing the voter leaves no master, writes fail, searches answer', () => {
    const sim = world(2);
    run(sim, 20);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'es-1', up: false });
    const outcomes = runAndCollect(sim, 10);
    expect(clusterOf(sim).master).toBeNull();
    expect(outcomes.some((o) => o.result === 'failed' && o.reason === 'noMaster' && o.kind === 'write')).toBe(
      true,
    );
    expect(outcomes.some((o) => o.result === 'served' && o.kind === 'read' && handledBy(o) === 'es-2')).toBe(
      true,
    );
  });

  it('survives losing the non-voting node of 2', () => {
    const sim = world(2);
    run(sim, 2);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'es-2', up: false });
    run(sim, 1);
    expect(clusterOf(sim).master).toBe('es-1');
  });

  it('survives one loss out of 3, not two', () => {
    const sim = world(3);
    run(sim, 2);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'es-3', up: false });
    run(sim, 2);
    expect(clusterOf(sim).master).toBe('es-1');
    // The voting configuration doesn't shrink below 3: the dead node still counts.
    expect(clusterOf(sim).votingConfig).toHaveLength(3);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'es-2', up: false });
    run(sim, 1);
    expect(clusterOf(sim).master).toBeNull();
  });
});

describe('Elasticsearch node loss and recovery (D087)', () => {
  /** The node holding the primary of the first index. */
  const primaryHolder = (sim: Simulation): string =>
    clusterOf(sim).indices[0]?.copies.find((c) => c.primary)?.nodeId ?? '';

  it('promotes the replica at once, then rebuilds a replica elsewhere after the delay', () => {
    const sim = world(3);
    run(sim, 20);
    const holder = primaryHolder(sim);
    const name = clusterOf(sim).indices[0]?.name;
    sim.dispatch({ type: 'setNodeUp', nodeId: holder, up: false });
    run(sim, 0.5);
    const index = () => clusterOf(sim).indices.find((i) => i.name === name);
    const after = index();
    expect(after && indexHealth(after)).toBe('yellow');
    expect(after?.copies.find((c) => c.primary)?.nodeId).not.toBe(holder);
    run(sim, SIM_CONFIG.search.delayedAllocationSeconds - 5);
    expect(healthOf(index())).toBe('yellow');
    run(sim, 15);
    expect(healthOf(index())).toBe('green');
    expect(index()?.copies.some((c) => c.nodeId === holder)).toBe(false);
  });

  it('reuses the copy of a node back within the delay', () => {
    const sim = world(3);
    run(sim, 20);
    const holder = primaryHolder(sim);
    const name = clusterOf(sim).indices[0]?.name;
    sim.dispatch({ type: 'setNodeUp', nodeId: holder, up: false });
    run(sim, 10);
    sim.dispatch({ type: 'setNodeUp', nodeId: holder, up: true });
    runUntilStarted(sim);
    run(sim, 5);
    const index = clusterOf(sim).indices.find((i) => i.name === name);
    expect(index && indexHealth(index)).toBe('green');
    expect(index?.copies.some((c) => c.nodeId === holder && !c.primary)).toBe(true);
  });

  it('turns red without a replica, fails its requests, and comes back with the node', () => {
    const sim = world(3);
    run(sim, 20);
    for (const index of clusterOf(sim).indices) {
      sim.dispatch({ type: 'setIndexReplicas', nodeId: 'es-1', index: index.name, replicas: 0 });
    }
    run(sim, 2);
    const holder = primaryHolder(sim);
    const name = clusterOf(sim).indices[0]?.name;
    sim.dispatch({ type: 'setNodeUp', nodeId: holder, up: false });
    const outcomes = runAndCollect(sim, 10);
    const index = () => clusterOf(sim).indices.find((i) => i.name === name);
    expect(healthOf(index())).toBe('red');
    expect(outcomes.some((o) => o.result === 'failed' && o.reason === 'shardUnavailable')).toBe(true);
    sim.dispatch({ type: 'setNodeUp', nodeId: holder, up: true });
    runUntilStarted(sim);
    run(sim, 2);
    expect(healthOf(index())).toBe('green');
    expect(index()?.copies[0]?.nodeId).toBe(holder);
  });

  it('starts a red index again empty when the node holding it is deleted', () => {
    const sim = world(3);
    run(sim, 20);
    const name = clusterOf(sim).indices[0]?.name ?? '';
    sim.dispatch({ type: 'setIndexReplicas', nodeId: 'es-1', index: name, replicas: 0 });
    run(sim, 2);
    const index = () => clusterOf(sim).indices.find((i) => i.name === name);
    const holder = index()?.copies[0]?.nodeId ?? '';
    sim.dispatch({ type: 'removeNode', nodeId: holder });
    run(sim, 0.5);
    expect(index()?.copies).toHaveLength(1);
    expect(index()?.copies[0]?.nodeId).not.toBe(holder);
    expect(index()?.bytes).toBeLessThan(1024 * 1024);
  });

  it('allocates more replicas when asked, one per node at most', () => {
    const sim = world(3);
    run(sim, 20);
    const name = clusterOf(sim).indices[0]?.name ?? '';
    expect(sim.dispatch({ type: 'setIndexReplicas', nodeId: 'es-2', index: name, replicas: 2 }).ok).toBe(
      true,
    );
    run(sim, 10);
    const index = clusterOf(sim).indices.find((i) => i.name === name);
    expect(index?.copies).toHaveLength(3);
    expect(index && indexHealth(index)).toBe('green');
    sim.dispatch({ type: 'setIndexReplicas', nodeId: 'es-2', index: name, replicas: 3 });
    run(sim, 10);
    expect(index && indexHealth(index)).toBe('yellow');
  });

  it('keeps the clusters in a save', () => {
    const sim = world(3);
    run(sim, 10);
    const parsed = parseSave(JSON.stringify(sim.save()));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const copy = testSimulation({ seed: 1 });
    copy.dispatch({ type: 'loadSave', save: parsed.save });
    run(sim, 5);
    run(copy, 5);
    expect(copy.getState().searchClusters).toEqual(sim.getState().searchClusters);
  });
});
