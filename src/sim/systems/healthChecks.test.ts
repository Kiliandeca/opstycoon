import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../config';
import { run, runAndCollect, runUntilStarted, starterSim } from '../testing';
import type { BackendHealth } from '../types';
import { recordProbe } from './healthChecks';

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
