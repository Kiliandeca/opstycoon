import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../config';
import { availability } from '../selectors';
import { Simulation } from '../simulation';
import { parseSave } from '../save';
import { emptyScenario } from '../scenarios/starter';
import { createRngState, Rng } from '../rng';
import type { Outcome, WebsiteNode } from '../types';
import {
  handledBy,
  run,
  runAndCollect,
  starterSim,
  TEST_SEED,
  testSimulation,
  twoLbScenario,
  ROUND_TRIP_SECONDS,
} from '../testing';
import { poisson, websiteRateAt } from './traffic';

describe('traffic', () => {
  it('serves all traffic on a healthy starter topology', () => {
    const sim = starterSim();
    const outcomes = runAndCollect(sim, 10 + ROUND_TRIP_SECONDS);
    expect(outcomes.length).toBeGreaterThan(100);
    expect(outcomes.every((o) => o.result === 'served')).toBe(true);
    expect(availability(sim.getState())).toBe(1);
  });

  it('serves most reads from Redis and the rest from the primary, never a replica (D046)', () => {
    const outcomes = runAndCollect(starterSim(), 30);
    const reads = outcomes.filter((o) => o.kind === 'read');
    const fromCache = reads.filter((o) => handledBy(o) === 'redis').length / reads.length;
    expect(fromCache).toBeGreaterThan(SIM_CONFIG.redis.hitRatio - 0.05);
    expect(fromCache).toBeLessThan(SIM_CONFIG.redis.hitRatio + 0.05);
    expect(reads.filter((o) => handledBy(o) !== 'redis').every((o) => handledBy(o) === 'pg-1')).toBe(true);
  });

  it('sends every write to the primary', () => {
    const writes = runAndCollect(starterSim(), 10).filter((o) => o.kind === 'write');
    expect(writes.length).toBeGreaterThan(0);
    expect(writes.every((o) => handledBy(o) === 'pg-1')).toBe(true);
  });

  it('fails database reads with writes while the primary is down: the replica serves none (D046)', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setNodeUp', nodeId: 'pg-1', up: false });
    run(sim, 2);
    const outcomes = runAndCollect(sim, 10);
    const dbReads = outcomes.filter((o) => o.kind === 'read' && handledBy(o) !== 'redis');
    expect(dbReads.length).toBeGreaterThan(0);
    expect(dbReads.every((o) => o.result === 'failed')).toBe(true);
    expect(outcomes.some((o) => handledBy(o) === 'pg-2')).toBe(false);
  });

  it('fails requests at the load balancer when no backend is healthy', () => {
    const sim = starterSim();
    for (const id of ['app-1', 'app-2', 'app-3']) sim.dispatch({ type: 'setNodeUp', nodeId: id, up: false });
    run(sim, 5);
    const outcomes = runAndCollect(sim, 2);
    expect(outcomes.length).toBeGreaterThan(0);
    expect(outcomes.every((o) => o.nodeId === 'lb' && o.reason === 'noHealthyBackend')).toBe(true);
  });

  it('emits no traffic when the website has no users', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users: 0 });
    run(sim, 3);
    expect(sim.getState().packets).toHaveLength(0);
  });

  it('turns users into requests: 2,000 users send about 20 req/s', () => {
    const sim = starterSim();
    const sent = () => runAndCollect(sim, 10).length;
    sent(); // warm up: let the first packets reach their destination
    expect(sent()).toBeGreaterThanOrEqual(195);
    sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users: 4000 });
    run(sim, ROUND_TRIP_SECONDS);
    expect(sent()).toBeGreaterThanOrEqual(395);
  });

  it('spreads requests round robin across every wired load balancer (D040)', () => {
    const sim = testSimulation({ seed: TEST_SEED, scenario: twoLbScenario });
    const firstHop = new Map<number, string>();
    for (let i = 0; i < 10 / SIM_CONFIG.tickSeconds; i++) {
      sim.step();
      for (const p of sim.getState().packets) if (p.from === 'website') firstHop.set(p.id, p.to);
    }
    const toLb1 = [...firstHop.values()].filter((to) => to === 'lb').length;
    const toLb2 = [...firstHop.values()].filter((to) => to === 'lb-2').length;
    expect(toLb1 + toLb2).toBe(firstHop.size);
    expect(toLb1 / (toLb1 + toLb2)).toBeGreaterThan(0.4);
    expect(toLb1 / (toLb1 + toLb2)).toBeLessThan(0.6);
    expect(runAndCollect(sim, 5).every((o) => o.result === 'served')).toBe(true);
  });

  it('keeps sending a dead load balancer its share: those requests fail (D040)', () => {
    const sim = testSimulation({ seed: TEST_SEED, scenario: twoLbScenario });
    sim.dispatch({ type: 'setNodeUp', nodeId: 'lb-2', up: false });
    // Served outcomes lag behind failures by a round trip and the components' work (D130).
    run(sim, ROUND_TRIP_SECONDS);
    const outcomes = runAndCollect(sim, 10);
    const failed = outcomes.filter((o) => o.result === 'failed');
    expect(failed.every((o) => o.nodeId === 'lb-2' && o.reason === 'nodeDown')).toBe(true);
    expect(failed.length / outcomes.length).toBeGreaterThan(0.45);
    expect(failed.length / outcomes.length).toBeLessThan(0.55);
  });

  it('measures the requests per second sent over each wire (D062)', () => {
    const sim = starterSim();
    run(sim, 10);
    const rates = sim.getState().edgeRates;
    const rate = (source: string, target: string) => rates.get(`${source}->${target}`) ?? 0;
    // 2,000 users send about 20 req/s, at random moments (D135): average 10 windows, all through
    // the load balancer.
    let sent = 0;
    let toApps = 0;
    for (let i = 0; i < 10; i++) {
      run(sim, SIM_CONFIG.metricsWindowSeconds);
      const now = sim.getState().edgeRates;
      sent += now.get('website->lb') ?? 0;
      toApps += ['app-1', 'app-2', 'app-3'].reduce((sum, app) => sum + (now.get(`lb->${app}`) ?? 0), 0);
    }
    expect(sent / 10).toBeGreaterThan(16);
    expect(sent / 10).toBeLessThan(24);
    expect(Math.abs(toApps - sent) / sent).toBeLessThan(0.05);
    // Apps send nothing to the replica (D046); a cache miss going back counts as a response (I-130).
    expect(rate('app-1', 'pg-2')).toBe(0);
    expect(rate('app-1', 'redis')).toBeGreaterThan(0);
    expect([...rates.keys()].every((id) => sim.getState().edges.has(id))).toBe(true);
  });
});

describe('responses travel back (I-130, experiment)', () => {
  /** Run until the next packet `id` is in flight, then follow it hop by hop until it ends. */
  function followNextPacket(sim: Simulation): { hops: string[]; outcome: Outcome | undefined } {
    const id = sim.getState().ids.nextPacket;
    const hops: string[] = [];
    for (let i = 0; i < 20 * 60; i++) {
      sim.step();
      const packet = sim.getState().packets.find((p) => p.id === id);
      const outcome = sim.getState().outcomes.find((o) => o.packetId === id);
      if (outcome) return { hops, outcome };
      if (!packet) continue;
      const hop = `${packet.from}->${packet.to}${packet.response ? ' (response)' : ''}`;
      if (hops.at(-1) !== hop) hops.push(hop);
    }
    return { hops, outcome: undefined };
  }

  it('serves a request only when its response is back at the website, along the same path', () => {
    const sim = starterSim();
    const { hops, outcome } = followNextPacket(sim);
    expect(outcome).toMatchObject({ result: 'served', nodeId: 'website' });
    const app = hops[1]?.split('->')[1] ?? '';
    const answeredBy = outcome?.answeredBy ?? '';
    expect(['redis', 'pg-1']).toContain(answeredBy);
    // The way back is the way in, reversed, starting from the node that answered.
    const forward = hops.filter((hop) => !hop.endsWith('(response)'));
    const back = hops.filter((hop) => hop.endsWith('(response)'));
    expect(back.at(-1)).toBe('lb->website (response)');
    expect(back.at(-2)).toBe(`${app}->lb (response)`);
    expect(back[0]).toBe(`${answeredBy}->${app} (response)`);
    expect(forward[0]).toBe(`website->lb`);
  });

  it('takes a round trip: a request is served about twice its one-way time after it is sent', () => {
    const sim = starterSim();
    const sentAt = sim.getState().time;
    const { outcome } = followNextPacket(sim);
    // At least website → LB → app → database and back: 6 hops.
    expect((outcome?.time ?? 0) - sentAt).toBeGreaterThanOrEqual(6 * SIM_CONFIG.hopSeconds - 0.1);
  });

  it('loses the response when the app server dies while waiting for the database', () => {
    const sim = starterSim();
    run(sim, ROUND_TRIP_SECONDS);
    // Responses already on their way back from Postgres to app-1.
    const waiting = sim
      .getState()
      .packets.filter((p) => p.response && p.from === 'pg-1' && p.to === 'app-1')
      .map((p) => p.id);
    expect(waiting.length).toBeGreaterThan(0);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: false });
    const outcomes = runAndCollect(sim, 1).filter((o) => waiting.includes(o.packetId));
    expect(outcomes.length).toBe(waiting.length);
    expect(
      outcomes.every((o) => o.result === 'failed' && o.nodeId === 'app-1' && o.reason === 'nodeDown'),
    ).toBe(true);
  });

  it('counts responses on each wire, going back from its target to its source', () => {
    const sim = starterSim();
    run(sim, 10);
    const { edgeRates, edgeResponseRates } = sim.getState();
    const requests = edgeRates.get('website->lb') ?? 0;
    const responses = edgeResponseRates.get('website->lb') ?? 0;
    // Same traffic both ways, a round trip apart, so one 1 s window can differ a little.
    expect(responses).toBeGreaterThan(requests * 0.7);
    expect(responses).toBeLessThan(requests * 1.3);
    // Redis answers hits and sends misses back: every request to it gets a response.
    expect(edgeResponseRates.get('app-1->redis') ?? 0).toBeGreaterThan(0);
    expect([...edgeResponseRates.keys()].every((id) => sim.getState().edges.has(id))).toBe(true);
  });

  it('serves a packet from an older save, which has no way back yet, once its response is back where it was', () => {
    const sim = starterSim();
    run(sim, 1);
    const save = JSON.parse(JSON.stringify(sim.save())) as {
      world: { packets: Record<string, unknown>[] };
    };
    const packet = save.world.packets.find((p) => !p.response && p.to === 'lb');
    if (!packet) throw new Error('no packet heading to the load balancer');
    for (const old of save.world.packets) {
      delete old.returnPath;
      delete old.response;
    }
    const parsed = parseSave(JSON.stringify(save));
    if (!parsed.ok) throw new Error(parsed.error);
    const restored = testSimulation({ seed: TEST_SEED, scenario: emptyScenario });
    expect(restored.dispatch({ type: 'loadSave', save: parsed.save }).ok).toBe(true);
    const { outcome } = followNextPacketById(restored, Number(packet.id));
    expect(outcome).toMatchObject({ result: 'served', nodeId: 'lb' });
  });

  function followNextPacketById(sim: Simulation, id: number): { outcome: Outcome | undefined } {
    for (let i = 0; i < 20 * 60; i++) {
      sim.step();
      const outcome = sim.getState().outcomes.find((o) => o.packetId === id);
      if (outcome) return { outcome };
    }
    return { outcome: undefined };
  }
});

describe('traffic fluctuation (D135)', () => {
  const site = (id: string, users = 2000) => ({ id, users }) as WebsiteNode;

  it('drifts each website around its average by at most 15%, in slow waves of its own', () => {
    const rates = (id: string) => Array.from({ length: 600 }, (_, t) => websiteRateAt(site(id), t));
    const a = rates('shop');
    const b = rates('blog');
    for (const rate of [...a, ...b]) {
      expect(rate).toBeGreaterThanOrEqual(20 * (1 - SIM_CONFIG.website.waveShare) - 1e-9);
      expect(rate).toBeLessThanOrEqual(20 * (1 + SIM_CONFIG.website.waveShare) + 1e-9);
    }
    expect(Math.max(...a) - Math.min(...a)).toBeGreaterThan(3);
    // Slow: under 1 req/s of change from one second to the next.
    expect(a.every((rate, t) => t === 0 || Math.abs(rate - (a[t - 1] ?? rate)) < 1)).toBe(true);
    expect(a).not.toEqual(b);
    // About its average over 10 minutes.
    expect(a.reduce((sum, rate) => sum + rate, 0) / a.length).toBeGreaterThan(18);
    expect(a.reduce((sum, rate) => sum + rate, 0) / a.length).toBeLessThan(22);
  });

  it('draws a random number of requests each step, with the right average', () => {
    const rng = new Rng(createRngState(TEST_SEED));
    for (const mean of [0.33, 3, 50]) {
      const draws = Array.from({ length: 20000 }, () => poisson(rng, mean));
      const average = draws.reduce((sum, n) => sum + n, 0) / draws.length;
      const variance = draws.reduce((sum, n) => sum + (n - average) ** 2, 0) / draws.length;
      expect(average).toBeCloseTo(mean, mean < 1 ? 1 : 0);
      // A Poisson count's variance equals its mean.
      expect(variance / mean).toBeGreaterThan(0.9);
      expect(variance / mean).toBeLessThan(1.1);
    }
    expect(poisson(rng, 0)).toBe(0);
  });

  it('sends a different number of requests each second at the same number of users', () => {
    const sim = starterSim();
    run(sim, 2);
    const perSecond: number[] = [];
    for (let i = 0; i < 20; i++) {
      run(sim, SIM_CONFIG.metricsWindowSeconds);
      perSecond.push(sim.getState().edgeRates.get('website->lb') ?? 0);
    }
    expect(new Set(perSecond).size).toBeGreaterThan(5);
    expect(Math.min(...perSecond)).toBeLessThan(19);
    expect(Math.max(...perSecond)).toBeGreaterThan(21);
  });
});

describe('app servers serve what they handle (D136)', () => {
  it('counts each answer the users get as served by its app, while the database counts its query', () => {
    const sim = starterSim();
    run(sim, ROUND_TRIP_SECONDS);
    let appsServed = 0;
    let usersServed = 0;
    for (let i = 0; i < 10; i++) {
      run(sim, SIM_CONFIG.metricsWindowSeconds);
      const state = sim.getState();
      for (const id of ['app-1', 'app-2', 'app-3'])
        appsServed += state.nodes.get(id)?.metrics.servedPerSecond ?? 0;
      usersServed += state.metrics.servedPerSecond;
    }
    // The same answers, counted at the apps a hop before the website.
    expect(Math.abs(appsServed - usersServed) / usersServed).toBeLessThan(0.05);
    const state = sim.getState();
    // The apps still forward their queries; the load balancer only forwards.
    expect(state.nodes.get('app-1')?.metrics.forwardedPerSecond).toBeGreaterThan(0);
    expect(state.nodes.get('lb')?.metrics.servedPerSecond).toBe(0);
    expect(state.nodes.get('pg-1')?.metrics.servedPerSecond).toBeGreaterThan(0);
  });
});
