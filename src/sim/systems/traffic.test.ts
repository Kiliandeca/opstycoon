import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../config';
import { availability } from '../selectors';
import { Simulation } from '../simulation';
import { run, runAndCollect, starterSim, TEST_SEED, twoLbScenario } from '../testing';

describe('traffic', () => {
  it('serves all traffic on a healthy starter topology', () => {
    const sim = starterSim();
    const outcomes = runAndCollect(sim, 10);
    expect(outcomes.length).toBeGreaterThan(100);
    expect(outcomes.every((o) => o.result === 'served')).toBe(true);
    expect(availability(sim.getState())).toBe(1);
  });

  it('serves most reads from Redis and the rest from the primary, never a replica (D046)', () => {
    const outcomes = runAndCollect(starterSim(), 30);
    const reads = outcomes.filter((o) => o.kind === 'read');
    const fromCache = reads.filter((o) => o.nodeId === 'redis').length / reads.length;
    expect(fromCache).toBeGreaterThan(SIM_CONFIG.redis.hitRatio - 0.05);
    expect(fromCache).toBeLessThan(SIM_CONFIG.redis.hitRatio + 0.05);
    expect(reads.filter((o) => o.nodeId !== 'redis').every((o) => o.nodeId === 'pg-1')).toBe(true);
  });

  it('sends every write to the primary', () => {
    const writes = runAndCollect(starterSim(), 10).filter((o) => o.kind === 'write');
    expect(writes.length).toBeGreaterThan(0);
    expect(writes.every((o) => o.nodeId === 'pg-1')).toBe(true);
  });

  it('fails database reads with writes while the primary is down: the replica serves none (D046)', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setNodeUp', nodeId: 'pg-1', up: false });
    run(sim, 2);
    const outcomes = runAndCollect(sim, 10);
    const dbReads = outcomes.filter((o) => o.kind === 'read' && o.nodeId !== 'redis');
    expect(dbReads.length).toBeGreaterThan(0);
    expect(dbReads.every((o) => o.result === 'failed')).toBe(true);
    expect(outcomes.some((o) => o.nodeId === 'pg-2')).toBe(false);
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
    run(sim, 2);
    expect(sent()).toBeGreaterThanOrEqual(395);
  });

  it('spreads requests round robin across every wired load balancer (D040)', () => {
    const sim = new Simulation({ seed: TEST_SEED, scenario: twoLbScenario });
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
    const sim = new Simulation({ seed: TEST_SEED, scenario: twoLbScenario });
    sim.dispatch({ type: 'setNodeUp', nodeId: 'lb-2', up: false });
    run(sim, 2);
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
    // 2,000 users send about 20 req/s, all through the load balancer.
    expect(rate('website', 'lb')).toBeGreaterThan(17);
    expect(rate('website', 'lb')).toBeLessThan(23);
    const toApps = rate('lb', 'app-1') + rate('lb', 'app-2') + rate('lb', 'app-3');
    expect(toApps).toBeCloseTo(rate('website', 'lb'), 0);
    // Apps send nothing to the replica (D046), and a cache miss going back isn't a wire hop.
    expect(rate('app-1', 'pg-2')).toBe(0);
    expect(rate('app-1', 'redis')).toBeGreaterThan(0);
    expect([...rates.keys()].every((id) => sim.getState().edges.has(id))).toBe(true);
  });
});
