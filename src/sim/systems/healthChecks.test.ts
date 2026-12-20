import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../config';
import { ladderStage2 } from '../scenarios/ladder';
import { Simulation } from '../simulation';
import { run, runAndCollect, runUntilStarted, starterSim, TEST_SEED, testSimulation } from '../testing';
import type { BackendHealth, Packet, SimState } from '../types';
import { recordProbe } from './healthChecks';
import { enqueue } from './queues';

const { intervalSeconds, unhealthyThreshold, healthyThreshold } = SIM_CONFIG.healthCheck;

describe('recordProbe', () => {
  const fresh = (): BackendHealth => ({ healthy: true, consecutiveFailures: 0, consecutiveSuccesses: 0 });

  it(`marks a backend unhealthy after ${unhealthyThreshold} consecutive failures`, () => {
    const health = fresh();
    for (let i = 1; i < unhealthyThreshold; i++) expect(recordProbe(health, false)).toBe(false);
    expect(recordProbe(health, false)).toBe(true);
    expect(health.healthy).toBe(false);
  });

  it(`marks it healthy again after ${healthyThreshold} consecutive successes`, () => {
    const health: BackendHealth = { healthy: false, consecutiveFailures: 5, consecutiveSuccesses: 0 };
    for (let i = 1; i < healthyThreshold; i++) recordProbe(health, true);
    expect(health.healthy).toBe(false);
    recordProbe(health, true);
    expect(health.healthy).toBe(true);
  });
});

describe('load balancer health checks in the simulation', () => {
  it('keeps sending traffic to a crashed server until health checks detect it', () => {
    const sim = starterSim();
    run(sim, 2);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-2', up: false });
    const killedAt = sim.getState().time;

    const outcomes = runAndCollect(sim, 8);
    const failures = outcomes.filter((o) => o.nodeId === 'app-2' && o.reason === 'nodeDown');

    expect(failures.length).toBeGreaterThan(0);
    // Detection takes up to threshold x interval; packets already on the wire still arrive one hop later.
    const latestPossible = killedAt + unhealthyThreshold * intervalSeconds + SIM_CONFIG.hopSeconds + 0.05;
    for (const failure of failures) expect(failure.time).toBeLessThanOrEqual(latestPossible);

    const lb = sim.getState().nodes.get('lb');
    expect(lb?.type === 'loadBalancer' && lb.backends['app-2']?.healthy).toBe(false);
  });

  it('sends traffic to the server again once it recovers', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-2', up: false });
    run(sim, 5);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-2', up: true });
    runUntilStarted(sim);
    run(sim, (healthyThreshold + 1) * intervalSeconds);
    const served = runAndCollect(sim, 3).filter((o) => o.result === 'served');
    expect(served.length).toBeGreaterThan(0);
    expect(sim.getState().nodes.get('app-2')?.metrics.forwardedPerSecond).toBeGreaterThan(0);
  });
});

describe('health checks wait in line (D148)', () => {
  /** Ladder stage 2 (website -> lb -> 3 apps -> Postgres), its load balancer at this layer. */
  function stage2(layer: 4 | 7, users = 500): Simulation {
    const sim = testSimulation({
      seed: TEST_SEED,
      scenario: {
        ...ladderStage2,
        nodes: ladderStage2.nodes.map((node) => (node.id === 'lb' ? { ...node, layer } : node)),
      },
    });
    sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users });
    return sim;
  }

  /** Fill app-1's line with this many requests of 100 ms, as a burst would. */
  function stuff(sim: Simulation, count: number): void {
    const state = sim.getState() as unknown as SimState;
    for (let i = 0; i < count; i++) {
      enqueue(state, 'app-1', {
        packet: { ...packetTemplate, id: 1_000_000 + i },
        cpuLeft: 0.1,
        since: state.time,
        then: { action: 'serve' },
      });
    }
  }
  const packetTemplate: Packet = {
    id: 0,
    kind: 'read',
    websiteId: 'website',
    from: 'lb',
    to: 'app-1',
    progress: 0,
    cacheMissed: false,
    returnPath: [],
    response: false,
  };
  const healthOf = (sim: Simulation, backend: string) => {
    const lb = sim.getState().nodes.get('lb');
    return lb?.type === 'loadBalancer' ? lb.backends[backend]?.healthy : undefined;
  };

  it('keeps every app healthy within capacity', () => {
    const sim = stage2(7, 3000);
    run(sim, 60);
    expect(['app-1', 'app-2', 'app-3'].map((app) => healthOf(sim, app))).toEqual([true, true, true]);
  });

  it('takes out an app whose line holds more than the check timeout (layer 7)', () => {
    const sim = stage2(7);
    run(sim, 5);
    // 95 requests of 100 ms on 2 vCPU: about 5 s of waiting, under the limit of 100.
    stuff(sim, 95);
    run(sim, (unhealthyThreshold + 1) * intervalSeconds + 0.5);
    expect(healthOf(sim, 'app-1')).toBe(false);
    expect(healthOf(sim, 'app-2')).toBe(true);
    // Once its line drains, it passes its checks again.
    run(sim, 10);
    expect(healthOf(sim, 'app-1')).toBe(true);
  });

  it('keeps it in at layer 4, whose TCP check passes until the line is full', () => {
    const sim = stage2(4);
    run(sim, 5);
    stuff(sim, 95);
    run(sim, (unhealthyThreshold + 1) * intervalSeconds + 0.5);
    expect(healthOf(sim, 'app-1')).toBe(true);
    // 300: the line stays past its limit for about 10 s, refusing connections.
    stuff(sim, 300);
    run(sim, (unhealthyThreshold + 1) * intervalSeconds + 0.5);
    expect(healthOf(sim, 'app-1')).toBe(false);
  });

  it('cascades: past capacity every app falls out and the load balancer answers 503', () => {
    const sim = stage2(7, 9000);
    const outcomes = runAndCollect(sim, 40);
    expect(outcomes.some((o) => o.reason === 'noHealthyBackend')).toBe(true);
  });

  it("costs the app a little CPU and doesn't count as a user's request", () => {
    const sim = stage2(7, 0);
    const outcomes = runAndCollect(sim, 10);
    expect(outcomes.length).toBe(0);
    expect(sim.getState().cpuRates.get('app-1')).toBeCloseTo(SIM_CONFIG.healthCheck.cpuSeconds, 6);
  });
});
