import { describe, expect, it } from 'vitest';
import { replicationLinks } from './clusters';
import { SIM_CONFIG } from './config';
import { databaseClusterStatus, databaseClusters } from './selectors';
import { ROUND_TRIP_SECONDS, run, runAndCollect, runUntilStarted, starterSim } from './testing';
import type { PostgresNode } from './types';
import { isRunning } from './vms';

/** Long enough for a promotion to be done (D202). */
const PROMOTED = SIM_CONFIG.resources.promoteSeconds + 0.1;

const origin = { x: 0, y: 0 };

function addPostgres(sim: ReturnType<typeof starterSim>): PostgresNode {
  const before = new Set(sim.getState().nodes.keys());
  sim.dispatch({ type: 'addNode', componentType: 'postgres', position: origin, host: 'new' });
  runUntilStarted(sim);
  const node = [...sim.getState().nodes.values()].find((n) => !before.has(n.id));
  if (node?.type !== 'postgres') throw new Error('postgres missing');
  return node as PostgresNode;
}

const pg = (sim: ReturnType<typeof starterSim>, id: string): PostgresNode => {
  const node = sim.getState().nodes.get(id);
  if (node?.type !== 'postgres') throw new Error(`${id} is not postgres`);
  return node as PostgresNode;
};

describe('Postgres clusters by linking (D031)', () => {
  it('starts a new node as the primary of its own cluster', () => {
    const sim = starterSim();
    const db = addPostgres(sim);
    expect(db.cluster).toBe('cluster-1');
    expect(db.role).toBe('primary');
    expect(databaseClusters(sim.getState()).map((c) => c.cluster)).toEqual(['cluster-1', 'main']);
  });

  it('makes the node dropped onto a replica of the cluster dragged from', () => {
    const sim = starterSim();
    const db = addPostgres(sim);
    expect(sim.dispatch({ type: 'link', source: 'pg-1', target: db.id }).ok).toBe(true);
    expect(db.cluster).toBe('main');
    expect(db.role).toBe('replica');
    expect(pg(sim, 'pg-1').role).toBe('primary');
  });

  it('draws replication lines as a star from the primary, even when dragged from a replica', () => {
    const sim = starterSim();
    const db = addPostgres(sim);
    sim.dispatch({ type: 'link', source: 'pg-2', target: db.id });
    expect(replicationLinks(sim.getState()).map((l) => [l.upstream, l.replica])).toEqual([
      ['pg-1', 'pg-2'],
      ['pg-1', db.id],
    ]);
  });

  it('re-points the lines at the new primary after a promotion', () => {
    const sim = starterSim();
    const db = addPostgres(sim);
    sim.dispatch({ type: 'link', source: 'pg-1', target: db.id });
    sim.dispatch({ type: 'promote', nodeId: 'pg-2' });
    run(sim, PROMOTED);
    expect(replicationLinks(sim.getState()).map((l) => [l.upstream, l.replica])).toEqual([
      ['pg-2', 'pg-1'],
      ['pg-2', db.id],
    ]);
  });

  it('refuses a link inside one cluster or to another component type', () => {
    const sim = starterSim();
    expect(sim.dispatch({ type: 'link', source: 'pg-1', target: 'pg-2' }).ok).toBe(false);
    expect(sim.dispatch({ type: 'link', source: 'pg-1', target: 'pg-1' }).ok).toBe(false);
    expect(sim.dispatch({ type: 'link', source: 'pg-1', target: 'redis' }).ok).toBe(false);
  });

  it('refuses wiring an app server to a database of another cluster: link it first', () => {
    const sim = starterSim();
    const db = addPostgres(sim);
    expect(sim.dispatch({ type: 'connect', source: 'app-1', target: db.id }).ok).toBe(false);
    sim.dispatch({ type: 'link', source: 'pg-2', target: db.id });
    expect(sim.dispatch({ type: 'connect', source: 'app-1', target: db.id }).ok).toBe(true);
  });

  it('detaches a replica on unlink: it stays a read-only standby in a cluster of its own', () => {
    const sim = starterSim();
    const db = addPostgres(sim);
    sim.dispatch({ type: 'link', source: 'pg-1', target: db.id });
    expect(sim.dispatch({ type: 'unlink', nodeId: db.id }).ok).toBe(true);
    expect(pg(sim, 'pg-1').cluster).toBe('main');
    expect(db.cluster).not.toBe('main');
    expect(db.role).toBe('replica');
    expect(databaseClusterStatus(sim.getState(), db.cluster)).toEqual({
      status: 'noPrimary',
      canPromote: true,
    });
  });

  it('refuses to unlink a node an app server uses together with the rest of its cluster', () => {
    const sim = starterSim();
    const result = sim.dispatch({ type: 'unlink', nodeId: 'pg-2' });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('remove one wire') as unknown });
    expect(pg(sim, 'pg-2').cluster).toBe('main');
  });

  it('renames a whole cluster, refusing a name another cluster has', () => {
    const sim = starterSim();
    expect(sim.dispatch({ type: 'renameCluster', nodeId: 'pg-2', name: 'Orders' }).ok).toBe(true);
    expect([pg(sim, 'pg-1').cluster, pg(sim, 'pg-2').cluster]).toEqual(['orders', 'orders']);
    addPostgres(sim);
    expect(sim.dispatch({ type: 'renameCluster', nodeId: 'pg-1', name: 'cluster-1' }).ok).toBe(false);
    expect(sim.dispatch({ type: 'renameCluster', nodeId: 'pg-1', name: 'Not valid!' }).ok).toBe(false);
  });

  it('keeps the replicas of a deleted primary together, drawn from their first member', () => {
    const sim = starterSim();
    const db = addPostgres(sim);
    sim.dispatch({ type: 'link', source: 'pg-1', target: db.id });
    sim.dispatch({ type: 'removeNode', nodeId: 'pg-1' });
    expect(db.cluster).toBe('main');
    expect(replicationLinks(sim.getState()).map((l) => [l.upstream, l.replica])).toEqual([['pg-2', db.id]]);
    expect(databaseClusterStatus(sim.getState(), 'main')).toEqual({ status: 'noPrimary', canPromote: true });
  });
});

describe('manual failover (D031)', () => {
  it('has no automatic failover: writes fail until the player promotes a replica', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setNodeUp', nodeId: 'pg-1', up: false });
    run(sim, 1);
    const waiting = runAndCollect(sim, 10);
    expect(pg(sim, 'pg-2').role).toBe('replica');
    expect(waiting.some((o) => o.kind === 'write' && o.result === 'failed')).toBe(true);
    expect(waiting.some((o) => o.kind === 'write' && o.result === 'served')).toBe(false);
    expect(databaseClusterStatus(sim.getState(), 'main')).toEqual({ status: 'noPrimary', canPromote: true });

    expect(sim.dispatch({ type: 'promote', nodeId: 'pg-2' }).ok).toBe(true);
    run(sim, PROMOTED);
    expect(pg(sim, 'pg-2').role).toBe('primary');
    expect(pg(sim, 'pg-1').role).toBe('replica');
    run(sim, 1.5); // let in-flight writes to the dead node drain (3 hops of 0.45 s)
    const after = runAndCollect(sim, 5);
    expect(after.filter((o) => o.kind === 'write').every((o) => o.result === 'served')).toBe(true);
  });

  it('brings a repaired former primary back as a replica (D031)', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setNodeUp', nodeId: 'pg-1', up: false });
    sim.dispatch({ type: 'promote', nodeId: 'pg-2' });
    run(sim, PROMOTED);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'pg-1', up: true });
    expect(pg(sim, 'pg-1').role).toBe('replica');
    expect(pg(sim, 'pg-2').role).toBe('primary');
  });

  it('turns a promote with a running primary into a switchover', () => {
    const sim = starterSim();
    expect(sim.dispatch({ type: 'promote', nodeId: 'pg-2' }).ok).toBe(true);
    // The old primary keeps taking writes until the replica takes over.
    expect(pg(sim, 'pg-1').role).toBe('primary');
    run(sim, PROMOTED);
    expect(pg(sim, 'pg-1').role).toBe('replica');
    expect(pg(sim, 'pg-2').role).toBe('primary');
  });

  it('takes a moment to promote, less than restarting the primary, and serves reads meanwhile (D202)', () => {
    const { promoteSeconds, startSeconds } = SIM_CONFIG.resources;
    expect(promoteSeconds).toBeLessThan(startSeconds.postgres);
    const sim = starterSim();
    const third = addPostgres(sim);
    sim.dispatch({ type: 'link', source: 'pg-1', target: third.id });
    sim.dispatch({ type: 'setNodeUp', nodeId: 'pg-1', up: false });
    sim.dispatch({ type: 'promote', nodeId: 'pg-2' });
    run(sim, promoteSeconds - 0.5);
    expect(pg(sim, 'pg-2').role).toBe('replica');
    expect(isRunning(sim.getState(), pg(sim, 'pg-2'))).toBe(true);
    // One at a time per cluster.
    expect(sim.dispatch({ type: 'promote', nodeId: third.id }).ok).toBe(false);
    run(sim, 1);
    expect(pg(sim, 'pg-2').role).toBe('primary');
    expect(pg(sim, 'pg-2').promoting).toBeUndefined();
  });

  it('gives up the promotion of a replica that dies meanwhile (D202)', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setNodeUp', nodeId: 'pg-1', up: false });
    sim.dispatch({ type: 'promote', nodeId: 'pg-2' });
    run(sim, 1);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'pg-2', up: false });
    run(sim, PROMOTED);
    expect(pg(sim, 'pg-2')).toMatchObject({ role: 'replica' });
    expect(pg(sim, 'pg-2').promoting).toBeUndefined();
  });

  it('refuses to promote a primary or a node that is down', () => {
    const sim = starterSim();
    expect(sim.dispatch({ type: 'promote', nodeId: 'pg-1' }).ok).toBe(false);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'pg-2', up: false });
    expect(sim.dispatch({ type: 'promote', nodeId: 'pg-2' }).ok).toBe(false);
    expect(databaseClusterStatus(sim.getState(), 'main')).toEqual({ status: 'healthy' });
  });

  it('sends writes only to wired nodes: an app not wired to the new primary cannot write', () => {
    const sim = starterSim();
    const db = addPostgres(sim);
    sim.dispatch({ type: 'link', source: 'pg-1', target: db.id });
    sim.dispatch({ type: 'setNodeUp', nodeId: 'pg-1', up: false });
    sim.dispatch({ type: 'promote', nodeId: db.id });
    run(sim, PROMOTED);
    // Let the responses pg-1 sent before it died reach the website (I-130).
    run(sim, ROUND_TRIP_SECONDS);
    const outcomes = runAndCollect(sim, 5);
    expect(outcomes.some((o) => o.kind === 'write' && o.result === 'served')).toBe(false);
    expect(outcomes.some((o) => o.kind === 'write' && o.reason === 'noRoute')).toBe(true);
  });
});
