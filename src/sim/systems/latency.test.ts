import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../config';
import { ladderStage1, ladderStage2 } from '../scenarios/ladder';
import { Simulation } from '../simulation';
import { REQUEST_HISTORY_POINTS, run, TEST_SEED, testSimulation } from '../testing';
import type { LatencySample } from '../types';
import { percentile } from './metrics';

/** Ladder stage 1 (website -> app-1 -> pg-1, 2 vCPU each) with this many users. */
function stage1(users: number): Simulation {
  const sim = testSimulation({ seed: TEST_SEED, scenario: ladderStage1 });
  sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users });
  return sim;
}

const lastSample = (sim: Simulation): LatencySample | undefined =>
  sim.getState().latencyHistory.get('website')?.at(-1);

const { cpuSeconds } = SIM_CONFIG.resources;
const network = 4 * SIM_CONFIG.latency.networkHopSeconds;

describe('latency (D101)', () => {
  it('is the CPU time and network of each hop, without the animation, when nothing waits', () => {
    const sim = stage1(SIM_CONFIG.website.defaultUsers);
    run(sim, 35);
    const sample = lastSample(sim);
    // Reads (70%) cost the app and a SQL read, writes a SQL write; 4 hops there and back.
    const read = cpuSeconds.app + cpuSeconds.sqlRead + network;
    const write = cpuSeconds.app + cpuSeconds.sqlWrite + network;
    expect(sample?.p50Seconds).toBeCloseTo(read, 3);
    // A burst of arrivals now and then waits a little: the tail is a write, or a bit more.
    expect(sample?.p95Seconds).toBeGreaterThan(write - 0.001);
    expect(sample?.p95Seconds).toBeLessThan(2 * write);
    // Far below the 8 animated hops of a round trip.
    expect(sample?.p95Seconds).toBeLessThan(8 * SIM_CONFIG.hopSeconds);
  });

  it('grows with the wait in a full line, and leaves failed requests out', () => {
    const sim = stage1(4000);
    run(sim, 30);
    const sample = lastSample(sim);
    // The app's line of 100 at 20 req/s: about 5 s of waiting.
    expect(sample?.p50Seconds).toBeGreaterThan(2);
    expect(sample?.p50Seconds).toBeLessThan(SIM_CONFIG.queues.timeoutSeconds);
    // It refuses about half: they fail at once and don't pull the percentiles down.
    expect(sample?.failedPerSecond).toBeGreaterThan(10);
    expect(sample?.servedPerSecond).toBeGreaterThan(15);
  });

  it('covers the last 10 s of served requests, then has none', () => {
    const sim = stage1(SIM_CONFIG.website.defaultUsers);
    run(sim, 20);
    sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users: 0 });
    run(sim, 5);
    expect(lastSample(sim)?.p50Seconds).not.toBeNull();
    run(sim, SIM_CONFIG.latency.windowSeconds);
    expect(lastSample(sim)?.p50Seconds).toBeNull();
    expect(lastSample(sim)?.servedPerSecond).toBe(0);
  });

  it('keeps 30 minutes of website samples (D146)', () => {
    const sim = stage1(SIM_CONFIG.website.defaultUsers);
    run(sim, SIM_CONFIG.historySeconds + 10);
    const history = sim.getState().latencyHistory.get('website') ?? [];
    expect(Math.abs(history.length - REQUEST_HISTORY_POINTS)).toBeLessThanOrEqual(1);
  });

  it('takes percentiles by nearest rank', () => {
    expect(percentile([], 0.5)).toBeNull();
    expect(percentile([1, 2, 3, 4], 0.5)).toBe(2);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.95)).toBe(10);
    expect(percentile([7], 0.95)).toBe(7);
  });
});

describe('request time at load balancers and app servers (D145)', () => {
  it("is the full time from a request's arrival to its response coming back through it", () => {
    const sim = stage1(SIM_CONFIG.website.defaultUsers);
    run(sim, 30);
    const app = sim.getState().latencyHistory.get('app-1')?.at(-1);
    const site = lastSample(sim);
    // The app's own CPU and the database behind it, plus the 2 hops to and from the database
    // and the response's hop back to the app; the website adds the hop to the app.
    const read = cpuSeconds.app + cpuSeconds.sqlRead + 2 * SIM_CONFIG.latency.networkHopSeconds;
    expect(app?.p50Seconds).toBeCloseTo(read, 3);
    expect(app?.p50Seconds).toBeLessThan(site?.p50Seconds ?? 0);
    // Every request it answered counts once.
    expect(app?.servedPerSecond).toBeCloseTo(site?.servedPerSecond ?? 0, 5);
  });

  it('counts at a load balancer the time of everything behind it', () => {
    const sim = testSimulation({ seed: TEST_SEED, scenario: ladderStage2 });
    run(sim, 30);
    const state = sim.getState();
    const lb = state.latencyHistory.get('lb')?.at(-1);
    const apps = ['app-1', 'app-2', 'app-3'].map((id) => state.latencyHistory.get(id)?.at(-1));
    expect(lb?.p50Seconds).toBeGreaterThan(Math.max(...apps.map((a) => a?.p50Seconds ?? 0)) - 0.001);
    expect(lb?.p50Seconds).toBeLessThan(lastSample(sim)?.p50Seconds ?? 0);
  });

  it('counts the requests that fail at it', () => {
    const sim = stage1(4000);
    run(sim, 30);
    const app = sim.getState().latencyHistory.get('app-1')?.at(-1);
    expect(app?.failedPerSecond).toBeGreaterThan(10);
    expect(app?.p50Seconds).toBeGreaterThan(2);
  });
});

describe('network time per hop (D150)', () => {
  it('costs nothing between two components on the same VM', () => {
    const sim = stage1(SIM_CONFIG.website.defaultUsers);
    sim.dispatch({ type: 'setHost', nodeId: 'pg-1', vmId: 'vm-app-1' });
    run(sim, 40);
    const read = cpuSeconds.app + cpuSeconds.sqlRead;
    // The fastest reads, which waited for nothing: only the hops to and from the website cross the
    // network. (Sharing one VM's CPU slows some others down.)
    const fastest = (id: string) =>
      Math.min(...(sim.getState().responseTimes.get(id) ?? []).map((entry) => entry.seconds));
    expect(fastest('website')).toBeCloseTo(read + 2 * SIM_CONFIG.latency.networkHopSeconds, 4);
    expect(fastest('app-1')).toBeCloseTo(read, 4);
  });
});
