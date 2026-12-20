import { SIM_CONFIG, type NodeId, type NodeSample, type ReadonlySimState, type VmId } from '../../sim';

export interface CpuPressure {
  readonly vmId: VmId;
  readonly vmName: string;
  /** "CPU pressure: gets 1.0 of the 2.8 vCPU it wants. app-1 is full, shared with App 2." */
  readonly text: string;
  /** The vCPUs it got and wanted in the second the text gives, for the bar under its box (D166). */
  readonly gotCores: number;
  readonly wantedCores: number;
}

/**
 * The notice stays this long after the last second under pressure: what an app wants comes in
 * bursts, and a load balancer taking it out stops them, so second by second it would flicker.
 */
export const PRESSURE_HOLD_SECONDS = 5;

/** A VM is full from this share of its vCPUs in use. */
const FULL_SHARE = 0.95;

const cores = (value: number): string => value.toFixed(value < 0.1 ? 2 : 1);

/**
 * A component under CPU pressure (D152), in its last `PRESSURE_HOLD_SECONDS`: a second its VM was
 * full and it got noticeably less than it wanted. The text gives that second's numbers and the
 * cause, its full VM and who it shares it with. Undefined when it got what it wanted.
 */
export function cpuPressure(state: ReadonlySimState, nodeId: NodeId): CpuPressure | undefined {
  const node = state.nodes.get(nodeId);
  const vm = node?.vmId ? state.vms.get(node.vmId) : undefined;
  if (!node || !vm) return undefined;
  const vmSamples = new Map((state.vmHistory.get(vm.id) ?? []).map((sample) => [sample.time, sample]));
  // Its VM's CPU all in use: whatever waits there waits for a core.
  const vmFull = (sample: NodeSample): boolean => {
    const vmSample = vmSamples.get(sample.time);
    return !!vmSample && vmSample.cpuCores !== null && vmSample.cpuCores >= vmSample.vcpus * FULL_SHARE;
  };
  const missing = (sample: NodeSample): boolean => {
    const wanted = sample.cpuCores ?? 0;
    const got = sample.cpuUsedCores ?? wanted;
    return wanted - got > wanted * SIM_CONFIG.resources.pressureMissingShare;
  };
  // Like Linux's PSI: work ready to run but waiting for a CPU, whether more arrived than it got
  // through, or requests still wait in its line.
  const pressured = (sample: NodeSample): boolean =>
    vmFull(sample) && (missing(sample) || (sample.waiting ?? 0) > 0);
  const recent = (state.nodeHistory.get(nodeId) ?? []).filter(
    (sample) => sample.time >= state.time - PRESSURE_HOLD_SECONDS && pressured(sample),
  );
  const last = recent.at(-1);
  if (!last) return undefined;
  const others = [...state.nodes.values()]
    .filter((other) => other.id !== nodeId && other.vmId === vm.id)
    .map((other) => other.label);
  const shared = others.length > 0 ? `, shared with ${others.join(', ')}` : '';
  const short = [...recent].reverse().find(missing);
  const what = short
    ? `gets ${cores(short.cpuUsedCores ?? 0)} of the ${cores(short.cpuCores ?? 0)} vCPU it wants`
    : `gets ${cores(last.cpuUsedCores ?? 0)} vCPU while ${last.waiting ?? 0} requests wait`;
  const shown = short ?? last;
  const wantedCores = shown.cpuCores ?? 0;
  return {
    vmId: vm.id,
    vmName: vm.name,
    text: `CPU pressure: ${what}. ${vm.name} is full${shared}.`,
    gotCores: Math.min(shown.cpuUsedCores ?? wantedCores, wantedCores),
    wantedCores,
  };
}

/**
 * What a component gets and wants right now, in vCPUs (D166): a sliding 1 s view, the last full
 * metrics second blended with the part of the current one already run, so it moves every frame.
 */
export function liveCpu(state: ReadonlySimState, nodeId: NodeId): { got: number; wanted: number } {
  const window = SIM_CONFIG.metricsWindowSeconds;
  const elapsed = Math.min(state.metricsWindow.elapsed, window);
  const rest = window - elapsed;
  const workNow = state.cpuWork.get(nodeId) ?? 0;
  const got = ((state.cpuUsedRates.get(nodeId) ?? 0) * rest + workNow) / window;
  const wantedNow = Math.max(workNow, state.cpuDemandWork.get(nodeId) ?? 0);
  const wanted = ((state.cpuRates.get(nodeId) ?? 0) * rest + wantedNow) / window;
  return { got: Math.min(got, wanted), wanted };
}

/** The text when hovering the bar (D166), with the live numbers: "CPU pressure: gets 1.0 of 2.8 vCPU". */
export function pressureTooltip(state: ReadonlySimState, nodeId: NodeId): string | undefined {
  if (!state.nodes.has(nodeId)) return undefined;
  const { got, wanted } = liveCpu(state, nodeId);
  return `CPU pressure: gets ${cores(got)} of ${cores(wanted)} vCPU`;
}

/** A collapsed group's bar tooltip (D166): only how many members are starving, "CPU pressure: 2 of 4 starving". */
export function groupPressureTooltip(group: { affected: number; members: number }): string {
  return `CPU pressure: ${group.affected} of ${group.members} starving`;
}
