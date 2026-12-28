import {
  getDefinition,
  SIM_CONFIG,
  vmSize,
  vmUsage,
  type ReadonlySimNode,
  type ReadonlySimState,
  type Vm,
  type VmId,
} from '../../sim';

/** What runs on a VM, for the host picker, the card and the infrastructure view (D033). */
export function nodesOnVm(state: ReadonlySimState, vmId: VmId): ReadonlySimNode[] {
  return [...state.nodes.values()].filter((node) => node.vmId === vmId);
}

/**
 * Components moving to a VM that already have a copy there while the old one still runs (D163, D189):
 * installing or starting beside it, or installed and waiting for it to drain and stop.
 */
export function arrivingOnVm(state: ReadonlySimState, vmId: VmId): ReadonlySimNode[] {
  return [...state.nodes.values()].filter(
    (node) => node.up && node.vmId !== vmId && (node.relocating?.to === vmId || isInstalledOn(node, vmId)),
  );
}

/** Whether its copy is installed on its new VM and waits for the old one to be gone (D189). */
export function isInstalledOn(node: ReadonlySimNode, vmId: VmId): boolean {
  if (node.vmId === vmId) return false;
  const then = node.draining?.then;
  if (then?.kind === 'move') return then.to === vmId;
  const starting = node.starting;
  // Without Rollout II it stops before it installs: nothing is on the new VM yet.
  return starting?.stopping !== undefined && starting.moveTo === vmId && starting.installing === undefined;
}

/** One line naming what runs on a VM: "App 3, Redis", or "empty". */
export function vmContents(state: ReadonlySimState, vm: Readonly<Vm>): string {
  const nodes = nodesOnVm(state, vm.id);
  return nodes.length ? nodes.map((node) => node.label).join(', ') : 'empty';
}

/** VMs sorted by name, for lists. */
export function sortedVms(state: ReadonlySimState): Readonly<Vm>[] {
  return [...state.vms.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

export function componentName(node: ReadonlySimNode): string {
  return getDefinition(node.type).displayName;
}

/** How full a VM is, for its box's color (D103): amber from 80% CPU, red when its components are starved. */
export type VmLoadLevel = 'ok' | 'busy' | 'full';

export interface VmUsageView {
  readonly cpuPercent: number;
  readonly memoryPercent: number;
  readonly cpuLevel: VmLoadLevel;
  /** Memory past the RAM: nothing happens yet (no OOM behavior decided), but the bar shows it. */
  readonly memoryOver: boolean;
  readonly memoryLevel: VmLoadLevel;
  /** "1.4 / 2 vCPU" */
  readonly cpuLabel: string;
  /** "2.6 / 4 GB" */
  readonly memoryLabel: string;
  /** Per component, biggest CPU user first, for the VM's card (D102). */
  readonly rows: readonly { nodeId: string; label: string; cpuPercent: number; memoryMb: number }[];
  /** The OS itself (D122): CPU while it boots, and its memory. */
  readonly os: { readonly cpuPercent: number; readonly memoryMb: number };
}

/** CPU and memory of a VM, shaped for its box and card (D102, D103). */
export function presentVmUsage(state: ReadonlySimState, vmId: VmId): VmUsageView | null {
  const usage = vmUsage(state, vmId);
  if (!usage) return null;
  const { size } = usage;
  const cpuLevel = levelOf(usage.cpuShare, usage.cpuStarved);
  const memoryOver = usage.memoryShare > 1;
  const rows = usage.nodes
    .map((row) => ({
      nodeId: row.nodeId,
      // A start first's new copy starting here (D155's upgrades): named apart from what runs here.
      label: `${state.nodes.get(row.nodeId)?.label ?? row.nodeId}${row.incoming ? (state.nodes.get(row.nodeId)?.vmId === vmId ? ' (new version)' : ' (moving in)') : ''}`,
      cpuPercent: Math.round((row.cpuCores / size.vcpus) * 100),
      memoryMb: Math.round(row.memoryMb),
    }))
    .sort((a, b) => b.cpuPercent - a.cpuPercent || b.memoryMb - a.memoryMb);
  return {
    cpuPercent: Math.round(usage.cpuShare * 100),
    memoryPercent: Math.round(usage.memoryShare * 100),
    cpuLevel,
    memoryOver,
    memoryLevel: levelOf(usage.memoryShare, memoryOver),
    cpuLabel: `${formatCores(usage.cpuDemandCores)} / ${size.vcpus} vCPU`,
    memoryLabel: `${formatGb(usage.memoryMb)} / ${size.memoryMb / 1024} GB`,
    rows,
    os: {
      cpuPercent: Math.round((usage.os.cpuCores / size.vcpus) * 100),
      memoryMb: Math.round(usage.os.memoryMb),
    },
  };
}

const levelOf = (share: number, full: boolean): VmLoadLevel =>
  full ? 'full' : share >= SIM_CONFIG.resources.cpuWarningShare ? 'busy' : 'ok';

/** Game seconds the bars of a VM box stand still, showing the peak of as many seconds (D208). */
export const VM_BARS_SECONDS = 5;

export type VmBarsView = Pick<
  VmUsageView,
  'cpuPercent' | 'cpuLevel' | 'cpuLabel' | 'memoryPercent' | 'memoryLevel' | 'memoryLabel'
>;

/**
 * The two bars of a VM's box: the highest CPU and memory of the last full period, so they don't jump
 * every second (D208). Live while it boots or stops, and until a first period is over at its size.
 */
export function presentVmBars(state: ReadonlySimState, vmId: VmId): VmBarsView | null {
  const live = presentVmUsage(state, vmId);
  const vm = state.vms.get(vmId);
  if (!live || !vm?.up) return live;
  const end = Math.floor(state.time / VM_BARS_SECONDS + 1e-6) * VM_BARS_SECONDS;
  const size = vmSize(vm.size);
  const samples = state.vmHistory.get(vmId) ?? [];
  let cpuCores: number | null = null;
  let memoryMb = 0;
  for (let i = samples.length - 1; i >= 0; i--) {
    const sample = samples[i];
    if (!sample || sample.time <= end - VM_BARS_SECONDS + 1e-6) break;
    // Before it was down, or at another size: that's not this VM as it runs now.
    if (sample.cpuCores === null || sample.memoryMb === null || sample.vcpus !== size.vcpus) break;
    if (sample.memoryLimitMb !== size.memoryMb) break;
    if (sample.time > end + 1e-6) continue;
    cpuCores = Math.max(cpuCores ?? 0, sample.cpuCores);
    memoryMb = Math.max(memoryMb, sample.memoryMb);
  }
  if (cpuCores === null) return live;
  const cpuShare = Math.min(1, cpuCores / size.vcpus);
  const memoryShare = memoryMb / size.memoryMb;
  return {
    cpuPercent: Math.round(cpuShare * 100),
    cpuLevel: levelOf(cpuShare, cpuCores > size.vcpus + 1e-9),
    cpuLabel: `${formatCores(cpuCores)} / ${size.vcpus} vCPU, ${PEAK}`,
    memoryPercent: Math.round(memoryShare * 100),
    memoryLevel: levelOf(memoryShare, memoryShare > 1),
    memoryLabel: `${formatGb(memoryMb)} / ${size.memoryMb / 1024} GB, ${PEAK}`,
  };
}

const PEAK = `the highest over ${VM_BARS_SECONDS} s`;

const formatCores = (cores: number): string =>
  cores < 10 ? cores.toFixed(cores < 0.1 ? 2 : 1) : cores.toFixed(0);
const formatGb = (mb: number): string => (mb / 1024).toFixed(1);
