import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../config';
import { parseSave } from '../save';
import { ladderStage1 } from '../scenarios/ladder';
import { Simulation } from '../simulation';
import { createEmptyState } from '../state';
import { run, runAndCollect, runUntilStarted, TEST_SEED, testSimulation } from '../testing';
import type { Outcome, Packet, QueuedRequest, SimState } from '../types';
import { enqueue, lineDetails, searchPoolFull } from './queues';

/** Ladder stage 1 (website -> app-1 -> pg-1, 2 vCPU each) with this many users. */
function stage1(users: number): Simulation {
  const sim = testSimulation({ seed: TEST_SEED, scenario: ladderStage1 });
  sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users });
  return sim;
}

const line = (sim: Simulation, nodeId: string) => sim.getState().queues.get(nodeId) ?? [];
const served = (outcomes: Outcome[]) => outcomes.filter((o) => o.result === 'served').length;
const refused = (outcomes: Outcome[], nodeId: string) =>
  outcomes.filter((o) => o.result === 'failed' && o.reason === 'refused' && o.nodeId === nodeId).length;

describe('waiting lines (D130)', () => {
  it('serves everything within capacity, each request waiting only for its own work', () => {
    const sim = stage1(SIM_CONFIG.website.defaultUsers);
    const outcomes = runAndCollect(sim, 20);
    expect(outcomes.length).toBeGreaterThan(50);
    expect(outcomes.every((o) => o.result === 'served')).toBe(true);
    // At 5 req/s and 100 ms each, the app rarely holds more than a couple of requests.
    expect(line(sim, 'app-1').length).toBeLessThan(4);
  });

  it('lets a full app use all its VM but no more, its line filling up to its limit (D133)', () => {
    // 4,000 users send 40 req/s; at 100 ms each, a 2 vCPU app serves 20.
    const sim = stage1(4000);
    run(sim, 10);
    expect(line(sim, 'app-1').length).toBeGreaterThan(SIM_CONFIG.queues.limits.appServer - 5);
    expect(line(sim, 'app-1').length).toBeLessThanOrEqual(SIM_CONFIG.queues.limits.appServer);
    // Its demand shows past the VM (starved), but the work done is the VM's 2 vCPUs.
    expect(sim.getState().cpuRates.get('app-1')).toBeGreaterThan(2.5);
    run(sim, 0.5);
    const state = sim.getState();
    expect(state.cpuWork.get('app-1') ?? 0).toBeLessThanOrEqual(2 * state.metricsWindow.elapsed + 1e-9);
    expect(state.cpuWork.get('app-1') ?? 0).toBeGreaterThan(1.9 * state.metricsWindow.elapsed);
  });

  it('shares a full VM between its components in proportion to what each wants', () => {
    // Both on one 2 vCPU VM: the app has a long line, Postgres a short one.
    const sim = stage1(4000);
    sim.dispatch({ type: 'setHost', nodeId: 'pg-1', vmId: 'vm-app-1' });
    runUntilStarted(sim);
    run(sim, 10.5);
    const state = sim.getState();
    const app = state.cpuWork.get('app-1') ?? 0;
    const pg = state.cpuWork.get('pg-1') ?? 0;
    expect(app + pg).toBeLessThanOrEqual(2 * state.metricsWindow.elapsed + 1e-9);
    expect(app).toBeGreaterThan(pg);
  });

  it('fails the waiting requests of a component that stops', () => {
    const sim = stage1(4000);
    run(sim, 5);
    const waiting = line(sim, 'app-1').length;
    expect(waiting).toBeGreaterThan(20);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: false });
    const outcomes = runAndCollect(sim, SIM_CONFIG.tickSeconds);
    expect(
      outcomes.filter((o) => o.reason === 'nodeDown' && o.nodeId === 'app-1').length,
    ).toBeGreaterThanOrEqual(waiting);
    expect(sim.getState().queues.has('app-1')).toBe(false);
  });

  it('keeps the lines in a save, and resumes exactly', () => {
    const sim = stage1(4000);
    run(sim, 5);
    const waiting = line(sim, 'app-1').length;
    const parsed = parseSave(JSON.stringify(sim.save()));
    if (!parsed.ok) throw new Error(parsed.error);
    const loaded = testSimulation({ seed: 999, scenario: ladderStage1 });
    expect(loaded.dispatch({ type: 'loadSave', save: parsed.save }).ok).toBe(true);
    expect(line(loaded, 'app-1').length).toBe(waiting);
    expect(runAndCollect(loaded, 5)).toEqual(runAndCollect(sim, 5));
  });
});

describe('full lines (D133)', () => {
  it('serves what an overloaded app can, a few seconds late, and refuses the rest at once', () => {
    const sim = stage1(4000);
    run(sim, 20);
    const outcomes = runAndCollect(sim, 20);
    // 20 req/s served, the other 20 refused by the app; its 100 waiting take about 5 s.
    expect(served(outcomes) / 20).toBeGreaterThan(18);
    expect(served(outcomes) / 20).toBeLessThan(21);
    expect(refused(outcomes, 'app-1') / 20).toBeGreaterThan(18);
    expect(outcomes.filter((o) => o.result === 'failed').every((o) => o.reason === 'refused')).toBe(true);
  });

  it('refuses at the component whose line is full: a full database, not the app', () => {
    // A big app VM, a 1 vCPU database: 60 req/s costs Postgres about 1.3 cores.
    const sim = stage1(6000);
    sim.dispatch({ type: 'setVmSize', vmId: 'vm-app-1', size: '8c-16g' });
    sim.dispatch({ type: 'setVmSize', vmId: 'vm-db', size: '1c-2g' });
    runUntilStarted(sim);
    run(sim, 20);
    const outcomes = runAndCollect(sim, 10);
    expect(refused(outcomes, 'pg-1')).toBeGreaterThan(50);
    expect(outcomes.filter((o) => o.result === 'failed').every((o) => o.nodeId === 'pg-1')).toBe(true);
  });

  it('recovers once the load drops', () => {
    const sim = stage1(4000);
    run(sim, 30);
    sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users: 500 });
    run(sim, 10);
    expect(line(sim, 'app-1').length).toBeLessThan(4);
    expect(runAndCollect(sim, 10).every((o) => o.result === 'served')).toBe(true);
  });
});

describe('timeouts (D131, D132)', () => {
  /** Put requests that arrived `age` seconds ago in a component's line, as if it had been stuck. */
  function stuck(sim: Simulation, nodeId: string, count: number, age: number): QueuedRequest[] {
    const state = sim.getState() as unknown as SimState;
    const requests: QueuedRequest[] = [];
    for (let i = 0; i < count; i++) {
      const packet: Packet = {
        id: 1_000_000 + i,
        kind: 'read',
        websiteId: 'website',
        from: 'website',
        to: nodeId,
        progress: 0,
        cacheMissed: false,
        returnPath: ['website'],
        response: false,
      };
      const request: QueuedRequest = {
        packet,
        cpuLeft: 0.1,
        since: state.time - age,
        then: { action: 'serve' },
      };
      enqueue(state, nodeId, request);
      requests.push(request);
    }
    return requests;
  }

  it('fails a request that waited 30 s where it waits, not before', () => {
    const sim = stage1(0);
    run(sim, 1);
    stuck(sim, 'app-1', 4, SIM_CONFIG.queues.timeoutSeconds - 1);
    expect(runAndCollect(sim, 0.5).filter((o) => o.result === 'failed')).toEqual([]);
    const sim2 = stage1(0);
    run(sim2, 1);
    stuck(sim2, 'app-1', 4, SIM_CONFIG.queues.timeoutSeconds + 1);
    const failed = runAndCollect(sim2, SIM_CONFIG.tickSeconds).filter((o) => o.result === 'failed');
    expect(failed).toHaveLength(4);
    expect(failed.every((o) => o.reason === 'timeout' && o.nodeId === 'app-1')).toBe(true);
  });

  it('still processes a request that timed out: at full cost once started, a tenth if not', () => {
    const sim = stage1(0);
    run(sim, 1);
    // 2 vCPUs: the first two start this step, the other two wait.
    const requests = stuck(sim, 'app-1', 4, SIM_CONFIG.queues.timeoutSeconds + 1);
    sim.step();
    const dt = SIM_CONFIG.tickSeconds;
    expect(requests.map((r) => r.timedOut)).toEqual([true, true, true, true]);
    expect(requests[0]?.cpuLeft).toBeCloseTo(0.1 - dt, 9);
    expect(requests[1]?.cpuLeft).toBeCloseTo(0.1 - dt, 9);
    expect(requests[2]?.cpuLeft).toBeCloseTo(0.1 * SIM_CONFIG.queues.abandonedCostShare, 9);
    // Processed, they're dropped: nothing reaches the database.
    run(sim, 1);
    expect(line(sim, 'app-1')).toEqual([]);
    expect(sim.getState().packets.some((p) => p.id >= 1_000_000)).toBe(false);
  });
});

describe('Elasticsearch thread pool queues (D131)', () => {
  function withLine(count: number, searchOp: 'query' | 'index'): SimState {
    const state = createEmptyState(1);
    for (let i = 0; i < count; i++) {
      const packet = {
        id: i,
        kind: 'read',
        websiteId: 'w',
        from: 'w',
        to: 'es-1',
        progress: 0,
        searchOp,
      } as Packet;
      enqueue(state, 'es-1', { packet, cpuLeft: 1, since: 0, then: { action: 'serve' } });
    }
    return state;
  }

  it('rejects a search once 1,000 wait in the search pool, and indexing at 10,000', () => {
    expect(searchPoolFull(withLine(999, 'query'), 'es-1', false)).toBe(false);
    expect(searchPoolFull(withLine(1000, 'query'), 'es-1', false)).toBe(true);
    // The pools are apart: a full search queue doesn't stop indexing.
    expect(searchPoolFull(withLine(1000, 'query'), 'es-1', true)).toBe(false);
    expect(searchPoolFull(withLine(9999, 'index'), 'es-1', true)).toBe(false);
    expect(searchPoolFull(withLine(10000, 'index'), 'es-1', true)).toBe(true);
  });
});

describe('line details for the card (D130, D133)', () => {
  it('gives a component its waiting requests, its limit and its oldest wait', () => {
    const sim = stage1(4000);
    expect(lineDetails(sim.getState(), 'app-1')).toEqual([
      { pool: 'line', waiting: 0, limit: SIM_CONFIG.queues.limits.appServer, oldestSeconds: 0 },
    ]);
    run(sim, 10);
    const [app] = lineDetails(sim.getState(), 'app-1');
    expect(app?.waiting).toBeGreaterThan(90);
    // A full line of 100 at 20 req/s: about 5 s.
    expect(app?.oldestSeconds).toBeGreaterThan(4);
    expect(app?.oldestSeconds).toBeLessThan(6);
    expect(lineDetails(sim.getState(), 'website')).toEqual([]);
  });

  it("splits Elasticsearch's line into its search and write queues", () => {
    const state = createEmptyState(1);
    state.nodes.set('es-1', { id: 'es-1', type: 'elasticsearch' } as SimState['nodes'] extends Map<
      string,
      infer N
    >
      ? N
      : never);
    state.time = 10;
    const add = (searchOp: 'query' | 'index', since: number) =>
      enqueue(state, 'es-1', {
        packet: {
          id: since,
          kind: 'read',
          websiteId: 'w',
          from: 'w',
          to: 'es-1',
          progress: 0,
          searchOp,
        } as Packet,
        cpuLeft: 1,
        since,
        then: { action: 'serve' },
      });
    add('query', 4);
    add('index', 7);
    add('query', 8);
    expect(lineDetails(state, 'es-1')).toEqual([
      { pool: 'search', waiting: 2, limit: SIM_CONFIG.queues.searchQueueSize, oldestSeconds: 6 },
      { pool: 'write', waiting: 1, limit: SIM_CONFIG.queues.writeQueueSize, oldestSeconds: 3 },
    ]);
  });
});
