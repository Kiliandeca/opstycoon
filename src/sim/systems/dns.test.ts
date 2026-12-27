import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../config';
import { Simulation } from '../simulation';
import {
  firstHops,
  ROUND_TRIP_SECONDS,
  run,
  runAndCollect,
  starterSim,
  TEST_SEED,
  testSimulation,
  twoLbScenario,
} from '../testing';
import { staleRecords } from './dns';

/** Real seconds (simulated, at 1×) for a TTL to run out, given the DNS clock speed-up (D045). */
const drainSeconds = (ttl: number) => ttl / SIM_CONFIG.dns.timeScale;

function twoLbSim(): Simulation {
  const sim = testSimulation({ seed: TEST_SEED, scenario: twoLbScenario });
  run(sim, 1); // every resolver group has cached both records
  return sim;
}

function deleteWire(sim: Simulation, source: string, target: string): void {
  const edge = [...sim.getState().edges.values()].find((e) => e.source === source && e.target === target);
  if (!edge) throw new Error(`no wire ${source} -> ${target}`);
  expect(sim.dispatch({ type: 'disconnect', edgeId: edge.id }).ok).toBe(true);
}

const share = (hops: Map<string, number>, id: string) =>
  (hops.get(id) ?? 0) / [...hops.values()].reduce((a, b) => a + b, 0);

describe('DNS caching (D041, D045)', () => {
  it('keeps sending to a deleted record until caches expire, draining linearly over the TTL', () => {
    const sim = twoLbSim();
    const ttl = SIM_CONFIG.dns.defaultTtlSeconds;
    deleteWire(sim, 'website', 'lb-2');

    // 4 s (about 80 requests) so the share doesn't hinge on the seed.
    const early = share(firstHops(sim, 4), 'lb-2');
    expect(early).toBeGreaterThan(0.3);
    run(sim, drainSeconds(ttl) / 2 - 4);
    const middle = share(firstHops(sim, 2), 'lb-2');
    expect(middle).toBeGreaterThan(0.15);
    expect(middle).toBeLessThan(0.35);
    run(sim, drainSeconds(ttl) / 2);
    expect(firstHops(sim, 5).get('lb-2')).toBeUndefined();
  });

  it('ramps a new record up over the TTL', () => {
    const sim = starterSim();
    run(sim, 1);
    sim.dispatch({ type: 'addNode', componentType: 'loadBalancer', position: { x: 0, y: 0 }, host: 'new' });
    const lb2 = [...sim.getState().nodes.values()].find((n) => n.type === 'loadBalancer' && n.id !== 'lb');
    if (!lb2) throw new Error('no second LB');
    sim.dispatch({ type: 'connect', source: 'website', target: lb2.id });

    expect(share(firstHops(sim, 1), lb2.id)).toBeLessThan(0.1);
    run(sim, drainSeconds(SIM_CONFIG.dns.defaultTtlSeconds));
    const late = share(firstHops(sim, 10), lb2.id); // random picks: allow for noise
    expect(late).toBeGreaterThan(0.4);
    expect(late).toBeLessThan(0.6);
  });

  it('fails cached requests at the website when the target server was deleted', () => {
    const sim = twoLbSim();
    run(sim, ROUND_TRIP_SECONDS); // responses are on their way back
    sim.dispatch({ type: 'removeNode', nodeId: 'lb-2' });
    // Responses on their way back through lb-2 are lost where they are (I-130).
    const inFlight = runAndCollect(sim, ROUND_TRIP_SECONDS).filter((o) => o.result === 'failed');
    expect(inFlight.some((o) => o.nodeId !== 'website' && o.reason === 'noRoute')).toBe(true);
    const outcomes = runAndCollect(sim, 2);
    const failed = outcomes.filter((o) => o.result === 'failed');
    expect(failed.length).toBeGreaterThan(10);
    expect(failed.every((o) => o.nodeId === 'website' && o.reason === 'connectionFailed')).toBe(true);
    run(sim, drainSeconds(SIM_CONFIG.dns.defaultTtlSeconds));
    expect(runAndCollect(sim, 3).every((o) => o.result === 'served')).toBe(true);
  });

  it('applies a TTL change at each cache refresh, so a shorter TTL drains faster afterwards', () => {
    const sim = twoLbSim();
    expect(sim.dispatch({ type: 'setWebsiteTtl', nodeId: 'website', ttlSeconds: 60 }).ok).toBe(true);
    run(sim, drainSeconds(SIM_CONFIG.dns.defaultTtlSeconds)); // every group has refreshed once
    deleteWire(sim, 'website', 'lb-2');
    run(sim, drainSeconds(60) + 0.5);
    expect(firstHops(sim, 3).get('lb-2')).toBeUndefined();
  });

  it('only accepts the TTL presets (D044)', () => {
    const sim = starterSim();
    expect(sim.dispatch({ type: 'setWebsiteTtl', nodeId: 'website', ttlSeconds: 120 }).ok).toBe(false);
    expect(sim.dispatch({ type: 'setWebsiteTtl', nodeId: 'lb', ttlSeconds: 60 }).ok).toBe(false);
    expect(sim.dispatch({ type: 'setWebsiteTtl', nodeId: 'website', ttlSeconds: 900 }).ok).toBe(true);
  });

  it('reports a deleted record still cached, with its countdown and share, for the ghost path', () => {
    const sim = twoLbSim();
    expect(staleRecords(sim.getState())).toEqual([]);
    deleteWire(sim, 'website', 'lb-2');
    const [ghost] = staleRecords(sim.getState());
    expect(ghost?.websiteId).toBe('website');
    expect(ghost?.targetId).toBe('lb-2');
    expect(ghost?.share).toBeGreaterThan(0.9);
    expect(ghost?.remaining).toBeLessThanOrEqual(SIM_CONFIG.dns.defaultTtlSeconds);
    run(sim, drainSeconds(SIM_CONFIG.dns.defaultTtlSeconds) + 0.5);
    expect(staleRecords(sim.getState())).toEqual([]);
  });
});

describe('DNS provider outage (D042, D043)', () => {
  const outage = drainSeconds(SIM_CONFIG.dns.outageSeconds);

  /** Starter world with the given TTL already applied by every resolver group. */
  function withTtl(ttlSeconds: number): Simulation {
    const sim = starterSim();
    sim.dispatch({ type: 'setWebsiteTtl', nodeId: 'website', ttlSeconds });
    run(sim, drainSeconds(SIM_CONFIG.dns.defaultTtlSeconds) + 1);
    return sim;
  }

  const failedShare = (sim: Simulation, seconds: number) => {
    const outcomes = runAndCollect(sim, seconds);
    const failed = outcomes.filter((o) => o.result === 'failed');
    expect(failed.every((o) => o.nodeId === 'website' && o.reason === 'dnsFailure')).toBe(true);
    return failed.length / outcomes.length;
  };

  it('takes the site down quickly with a short TTL', () => {
    const sim = withTtl(60);
    expect(sim.dispatch({ type: 'startDnsOutage', nodeId: 'website' }).ok).toBe(true);
    run(sim, drainSeconds(60) + ROUND_TRIP_SECONDS); // plus the requests already in flight
    expect(failedShare(sim, 5)).toBe(1);
  });

  it('is ridden out by a TTL longer than the outage', () => {
    const sim = withTtl(900);
    sim.dispatch({ type: 'startDnsOutage', nodeId: 'website' });
    expect(failedShare(sim, outage)).toBe(0);
  });

  it('drops users progressively when the TTL matches the outage', () => {
    const sim = withTtl(300);
    sim.dispatch({ type: 'startDnsOutage', nodeId: 'website' });
    run(sim, outage / 2 - 1);
    const middle = failedShare(sim, 2);
    expect(middle).toBeGreaterThan(0.35);
    expect(middle).toBeLessThan(0.65);
    // Served outcomes lag by a round trip (I-130), so at the very end of the outage compare the
    // requests that fail with those that leave the website, still on their first hop.
    const window = SIM_CONFIG.hopSeconds / 2;
    run(sim, outage / 2 - 1.1 - window);
    const failed = runAndCollect(sim, window).filter((o) => o.result === 'failed').length;
    const sent = sim
      .getState()
      .packets.filter((p) => p.from === 'website' && p.progress <= window / SIM_CONFIG.hopSeconds).length;
    expect(failed).toBeGreaterThan(0);
    expect(failed / (failed + sent)).toBeGreaterThan(0.85);
  });

  it('ends on its own after a fixed time, and users resolve again', () => {
    const sim = withTtl(60);
    sim.dispatch({ type: 'startDnsOutage', nodeId: 'website' });
    expect(sim.dispatch({ type: 'startDnsOutage', nodeId: 'website' }).ok).toBe(false);
    run(sim, outage + 1);
    expect(sim.getState().nodes.get('website')).toMatchObject({ dnsOutageRemaining: 0 });
    expect(runAndCollect(sim, 3).every((o) => o.result === 'served')).toBe(true);
  });
});
