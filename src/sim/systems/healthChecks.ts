import { isRunning } from '../vms';
import { markChanged } from '../changes';
import { SIM_CONFIG } from '../config';
import { chargeDemand } from '../resources';
import type { BackendHealth, LoadBalancerNode, NodeId, Packet, SimState } from '../types';
import { enqueue, lineFull } from './queues';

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

/**
 * Check each backend (D148). A stopped or missing one fails at once. A layer 4 load balancer checks
 * by TCP connect, which the kernel accepts even while the app is busy: it fails only when the line
 * is full and refuses. A layer 7 one sends `GET /health`, a real request that waits in the
 * backend's line behind the users' requests and fails if it isn't answered within
 * `healthCheck.timeoutSeconds`, or if the line is full.
 */
function probeBackends(state: SimState, lb: LoadBalancerNode): void {
  for (const backendId of Object.keys(lb.backends)) {
    const backend = state.nodes.get(backendId);
    // Taken out for maintenance (D189): not checked, like a server in HAProxy's `maint` state.
    if (backend?.drained) continue;
    if (!backend || !isRunning(state, backend)) {
      answerProbe(state, { lbId: lb.id, backendId }, false);
      continue;
    }
    if (lineFull(state, backend) || lb.layer === 4) {
      answerProbe(state, { lbId: lb.id, backendId }, !lineFull(state, backend));
      continue;
    }
    const { cpuSeconds, timeoutSeconds } = SIM_CONFIG.healthCheck;
    chargeDemand(state, backendId, cpuSeconds);
    enqueue(state, backendId, {
      packet: probePacket(lb.id, backendId),
      cpuLeft: cpuSeconds,
      since: state.time,
      then: { action: 'serve' },
      probe: { lbId: lb.id, backendId },
      timeoutSeconds,
    });
  }
}

/** The request a health check sends: never drawn or routed, it only waits in the line. */
const probePacket = (lbId: NodeId, backendId: NodeId): Packet => ({
  id: 0,
  kind: 'read',
  websiteId: lbId,
  from: lbId,
  to: backendId,
  progress: 0,
  cacheMissed: false,
  returnPath: [],
  response: false,
});

/** A health check got its answer, or failed (D148). */
export function answerProbe(
  state: SimState,
  probe: { readonly lbId: NodeId; readonly backendId: NodeId },
  ok: boolean,
): void {
  const lb = state.nodes.get(probe.lbId);
  const health = lb?.type === 'loadBalancer' ? lb.backends[probe.backendId] : undefined;
  if (!lb || !health || !recordProbe(health, ok)) return;
  markChanged(state, lb);
  const backend = state.nodes.get(probe.backendId);
  if (backend) markChanged(state, backend);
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
