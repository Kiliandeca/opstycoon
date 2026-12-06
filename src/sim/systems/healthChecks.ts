import { isRunning } from '../vms';
import { markChanged } from '../changes';
import { SIM_CONFIG } from '../config';
import type { BackendHealth, LoadBalancerNode, SimState } from '../types';

const { intervalSeconds, unhealthyThreshold, healthyThreshold } = SIM_CONFIG.healthCheck;

/**
 * Each running load balancer probes its backends every `intervalSeconds`.
 * A backend flips to unhealthy after `unhealthyThreshold` consecutive failures and back to healthy
 * after `healthyThreshold` consecutive successes, like real LB health checks.
 */
export function runHealthChecks(state: SimState, dt: number): void {
  for (const node of state.nodes.values()) {
    if (node.type !== 'loadBalancer' || !isRunning(state, node)) continue;
    node.healthCheckElapsed += dt;
    while (node.healthCheckElapsed >= intervalSeconds) {
      node.healthCheckElapsed -= intervalSeconds;
      probeBackends(state, node);
    }
  }
}

function probeBackends(state: SimState, lb: LoadBalancerNode): void {
  for (const [backendId, health] of Object.entries(lb.backends)) {
    const backendNode = state.nodes.get(backendId);
    const reachable = backendNode ? isRunning(state, backendNode) : false;
    if (recordProbe(health, reachable)) {
      markChanged(state, lb);
      const backend = state.nodes.get(backendId);
      if (backend) markChanged(state, backend);
    }
  }
}

/** Apply one probe result. Returns true if the healthy flag flipped. */
export function recordProbe(health: BackendHealth, reachable: boolean): boolean {
  const wasHealthy = health.healthy;
  if (reachable) {
    health.consecutiveFailures = 0;
    health.consecutiveSuccesses++;
    if (health.consecutiveSuccesses >= healthyThreshold) health.healthy = true;
  } else {
    health.consecutiveSuccesses = 0;
    health.consecutiveFailures++;
    if (health.consecutiveFailures >= unhealthyThreshold) health.healthy = false;
  }
  return wasHealthy !== health.healthy;
}
