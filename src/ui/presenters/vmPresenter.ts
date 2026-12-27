import {
  getDefinition,
  SIM_CONFIG,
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
  const cpuLevel: VmLoadLevel = usage.cpuStarved
    ? 'full'
    : usage.cpuShare >= SIM_CONFIG.resources.cpuWarningShare
      ? 'busy'
      : 'ok';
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
    memoryLevel: memoryOver
      ? 'full'
      : usage.memoryShare >= SIM_CONFIG.resources.cpuWarningShare
        ? 'busy'
        : 'ok',
    cpuLabel: `${formatCores(usage.cpuDemandCores)} / ${size.vcpus} vCPU`,
    memoryLabel: `${formatGb(usage.memoryMb)} / ${size.memoryMb / 1024} GB`,
    rows,
    os: {
      cpuPercent: Math.round((usage.os.cpuCores / size.vcpus) * 100),
      memoryMb: Math.round(usage.os.memoryMb),
    },
  };
}

const formatCores = (cores: number): string =>
  cores < 10 ? cores.toFixed(cores < 0.1 ? 2 : 1) : cores.toFixed(0);
const formatGb = (mb: number): string => (mb / 1024).toFixed(1);
