import { markChanged } from '../changes';
import { SIM_CONFIG } from '../config';
import { vmSize, vmUsage } from '../resources';
import type { NodeId, NodeMetrics, NodeSample, SimState, VmId, VmSample } from '../types';
import { isRunning, nodesOnVm } from '../vms';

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
  for (const [nodeId, work] of state.cpuDemandWork) {
    cpuRates.set(nodeId, Math.max(cpuRates.get(nodeId) ?? 0, work / seconds));
  }
  state.cpuRates = cpuRates;
  state.cpuWork = new Map();
  state.cpuDemandWork = new Map();
  sampleVms(state);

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
 * `vmHistorySeconds`.
 */
function sampleVms(state: SimState): void {
  const keep = Math.round(SIM_CONFIG.vmHistorySeconds / SIM_CONFIG.metricsWindowSeconds);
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
    history.set(vm.id, [...(state.vmHistory.get(vm.id) ?? []), sample].slice(-keep));

    const rows = new Map(usage?.nodes.map((row) => [row.nodeId, row]));
    for (const node of nodesOnVm(state, vm.id)) {
      const row = rows.get(node.id);
      const active = row && (isRunning(state, node) || (vm.up && node.up && node.starting));
      const point: NodeSample = {
        time: state.time,
        cpuCores: active ? row.cpuCores : null,
        memoryMb: active ? row.memoryMb : null,
      };
      nodeHistory.set(node.id, [...(state.nodeHistory.get(node.id) ?? []), point].slice(-keep));
    }
  }
  state.vmHistory = history;
  state.nodeHistory = nodeHistory;
}
