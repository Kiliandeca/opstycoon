import { markChanged } from '../changes';
import { SIM_CONFIG } from '../config';
import { vmSize, vmUsage } from '../resources';
import type {
  NodeId,
  NodeMetrics,
  NodeSample,
  ResponseTime,
  SimState,
  VmId,
  VmSample,
  LatencySample,
} from '../types';
import { isRunning, nodesOnVm } from '../vms';
import { lineDetails, type LineDetails } from './queues';
import { advanceMoney } from './money';
import { advanceTechPoints } from './techPoints';
import { advanceCd } from './cd';
import { advanceReleases } from './releases';
import { advanceSoftware } from './softwareReleases';
import { advanceVmFailures } from './vmFailures';
import { advanceUsers } from './users';

/** Turn the window counters into per-second rates once per metrics window. */
export function updateMetrics(state: SimState, dt: number): void {
  const window = state.metricsWindow;
  window.elapsed += dt;
  if (window.elapsed < SIM_CONFIG.metricsWindowSeconds) return;

  const seconds = window.elapsed;
  for (const node of state.nodes.values()) {
    const next: NodeMetrics = {
      servedPerSecond: node.counters.served / seconds,
      failedPerSecond: node.counters.failed / seconds,
      forwardedPerSecond: node.counters.forwarded / seconds,
    };
    if (!sameMetrics(node.metrics, next)) {
      node.metrics = next;
      markChanged(state, node);
    }
    node.counters = { served: 0, failed: 0, forwarded: 0 };
  }

  const edgeRates = new Map<string, number>();
  for (const [edgeId, count] of state.edgeCounters) edgeRates.set(edgeId, count / seconds);
  state.edgeRates = edgeRates;
  state.edgeCounters = new Map();
  const responseRates = new Map<string, number>();
  for (const [edgeId, count] of state.edgeResponseCounters) responseRates.set(edgeId, count / seconds);
  state.edgeResponseRates = responseRates;
  state.edgeResponseCounters = new Map();
  const replicationRates = new Map<string, number>();
  for (const [replicaId, count] of state.replicationCounters)
    replicationRates.set(replicaId, count / seconds);
  state.replicationRates = replicationRates;
  state.replicationCounters = new Map();
  // A starved node used less than it was asked to do: its demand is the larger (D130).
  const cpuRates = new Map<string, number>();
  for (const [nodeId, work] of state.cpuWork) cpuRates.set(nodeId, work / seconds);
  state.cpuUsedRates = new Map(cpuRates);
  for (const [nodeId, work] of state.cpuDemandWork) {
    cpuRates.set(nodeId, Math.max(cpuRates.get(nodeId) ?? 0, work / seconds));
  }
  state.cpuRates = cpuRates;
  state.cpuWork = new Map();
  state.cpuDemandWork = new Map();
  sampleVms(state);
  sampleLatencies(state, seconds);
  advanceTechPoints(state, seconds);
  advanceMoney(state, seconds);
  advanceReleases(state, seconds);
  advanceCd(state);
  advanceSoftware(state, seconds);
  advanceVmFailures(state, seconds);
  advanceUsers(state, seconds);

  state.metrics = { servedPerSecond: window.served / seconds, failedPerSecond: window.failed / seconds };
  state.metricsWindow = { elapsed: 0, served: 0, failed: 0 };
  markChanged(state);
}

const sameMetrics = (a: NodeMetrics, b: NodeMetrics): boolean =>
  a.servedPerSecond === b.servedPerSecond &&
  a.failedPerSecond === b.failedPerSecond &&
  a.forwardedPerSecond === b.forwardedPerSecond;

/**
 * Add a point to each VM's graphs (D120) and each component's (D124), and keep only the last
 * `historySeconds`.
 */
function sampleVms(state: SimState): void {
  const history = new Map<VmId, VmSample[]>();
  const nodeHistory = new Map<NodeId, NodeSample[]>();
  for (const vm of state.vms.values()) {
    // A booting VM shows its OS starting (D122); only a down one leaves a gap.
    const usage = vm.up || vm.booting || vm.stopping ? vmUsage(state, vm.id) : null;
    const size = vmSize(vm.size);
    const sample: VmSample = {
      time: state.time,
      cpuCores: usage ? usage.cpuDemandCores : null,
      memoryMb: usage ? usage.memoryMb : null,
      vcpus: size.vcpus,
      memoryLimitMb: size.memoryMb,
    };
    history.set(vm.id, appendKept(state.vmHistory.get(vm.id), sample));

    const rows = new Map(usage?.nodes.map((row) => [row.nodeId, row]));
    for (const node of nodesOnVm(state, vm.id)) {
      const row = rows.get(node.id);
      const active = row && (isRunning(state, node) || (vm.up && node.up && node.starting));
      // Its waiting line (D149): Elasticsearch's search and write queues apart.
      const lines = active ? lineDetails(state, node.id) : [];
      const pool = (name: LineDetails['pool']) => lines.find((line) => line.pool === name)?.waiting ?? null;
      const point: NodeSample = {
        time: state.time,
        cpuCores: active ? row.cpuCores : null,
        cpuUsedCores: active ? row.cpuUsedCores : null,
        vcpus: size.vcpus,
        memoryMb: active ? row.memoryMb : null,
        waiting: active ? (pool('line') ?? pool('search')) : null,
        writeWaiting: active ? pool('write') : null,
        oldestWaitSeconds: active ? Math.max(0, ...lines.map((line) => line.oldestSeconds)) : null,
      };
      nodeHistory.set(node.id, appendKept(state.nodeHistory.get(node.id), point));
    }
  }
  state.vmHistory = history;
  state.nodeHistory = nodeHistory;
}

/**
 * Add a point to the latency graphs of each website (D142), load balancer and app server (D145):
 * the p50 and p95 latency (D101) of the requests served in the last `latency.windowSeconds`, and
 * the requests served and failed per second.
 */
function sampleLatencies(state: SimState, seconds: number): void {
  const cutoff = state.time - SIM_CONFIG.latency.windowSeconds;
  const responseTimes = new Map<NodeId, ResponseTime[]>();
  const history = new Map<NodeId, LatencySample[]>();
  for (const node of state.nodes.values()) {
    if (node.type !== 'website' && node.type !== 'loadBalancer' && node.type !== 'appServer') continue;
    const times = (state.responseTimes.get(node.id) ?? []).filter((entry) => entry.time > cutoff);
    if (times.length > 0) responseTimes.set(node.id, times);
    const sorted = times.map((entry) => entry.seconds).sort((a, b) => a - b);
    const counters = state.latencyCounters.get(node.id);
    const sample: LatencySample = {
      time: state.time,
      p50Seconds: percentile(sorted, 0.5),
      p95Seconds: percentile(sorted, 0.95),
      servedPerSecond: (counters?.served ?? 0) / seconds,
      failedPerSecond: (counters?.failed ?? 0) / seconds,
      users: node.type === 'website' ? node.users : null,
    };
    history.set(
      node.id,
      appendKept(state.latencyHistory.get(node.id), sample, SIM_CONFIG.history.requestsFineSeconds),
    );
  }
  state.responseTimes = responseTimes;
  state.latencyHistory = history;
  state.latencyCounters = new Map();
}

/** The value below which `share` of sorted values fall (nearest rank), or null when there are none. */
export function percentile(sorted: readonly number[], share: number): number | null {
  if (sorted.length === 0) return null;
  const rank = Math.max(1, Math.ceil(share * sorted.length));
  return sorted[rank - 1] ?? null;
}

/**
 * Add a sample to a history in place (D146): one point per second for the last
 * `fineSeconds`, then one per `history.coarseSeconds`, each the peak of its seconds, so a
 * short spike stays visible; nothing older than `historySeconds`. A second down within a coarse
 * point leaves a gap. Copying 30 minutes of each history every second would churn memory.
 */
export function appendKept<T extends { readonly time: number }>(
  list: T[] | undefined,
  sample: T,
  fineSeconds: number = SIM_CONFIG.history.fineSeconds,
): T[] {
  if (!list) return [sample];
  list.push(sample);
  const { coarseSeconds } = SIM_CONFIG.history;
  // The sample that just left the fine part merges with the one before it if they share a period.
  const boundary = sample.time - fineSeconds;
  let index = -1;
  for (let i = list.length - 1; i >= 0; i--) {
    if ((list[i]?.time ?? Infinity) <= boundary + 1e-6) {
      index = i;
      break;
    }
  }
  const crossed = list[index];
  const before = list[index - 1];
  if (crossed && before && periodOf(before.time, coarseSeconds) === periodOf(crossed.time, coarseSeconds)) {
    list[index] = peakOf(before, crossed);
    list.splice(index - 1, 1);
  }
  const oldest = sample.time - SIM_CONFIG.historySeconds;
  let drop = 0;
  while ((list[drop]?.time ?? Infinity) <= oldest + 1e-6) drop++;
  if (drop > 0) list.splice(0, drop);
  return list;
}

const periodOf = (time: number, seconds: number): number => Math.floor(time / seconds + 1e-6);

/** Two samples as one: the later time, each value's peak, a gap if either is one. */
function peakOf<T extends { readonly time: number }>(earlier: T, later: T): T {
  const merged: Record<string, unknown> = { ...later };
  for (const [key, value] of Object.entries(earlier)) {
    if (key === 'time') continue;
    const other = merged[key];
    merged[key] = typeof value === 'number' && typeof other === 'number' ? Math.max(value, other) : null;
  }
  return merged as T;
}
