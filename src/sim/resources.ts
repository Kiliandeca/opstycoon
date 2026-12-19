import { SIM_CONFIG } from './config';
import { markChanged } from './changes';
import { beginStart, startProgress } from './starts';
import { isRunning } from './vms';
import type { DeepReadonly, NodeId, Packet, SimNode, SimState, VmId, VmSizeId } from './types';

/**
 * Capacity (D098 to D106): every component on a VM draws from the VM's CPU and memory. CPU comes
 * from the requests a component handles, each type at its real cost (D100); memory is a fixed
 * footprint from the component's runtime family and usual configuration (D106). Numbers are in
 * `SIM_CONFIG.resources`, sourced in docs/research/resource-usage.md.
 *
 * A VM whose components want more CPU than it has is "starved": only shown for now (D103), queues
 * and timeouts (D099) are to come. A VM's memory never passes its RAM: the OOM killer kills the
 * biggest process first (D107).
 */

export interface VmSize {
  readonly id: VmSizeId;
  readonly vcpus: number;
  readonly memoryMb: number;
}

/** Cloud-like general-purpose sizes (D105), smallest first. */
export const VM_SIZES: readonly VmSize[] = SIM_CONFIG.resources.vmSizes;

/** Size of a new VM (D105). */
export const DEFAULT_VM_SIZE: VmSizeId = SIM_CONFIG.resources.defaultVmSize;

export function vmSize(id: VmSizeId): VmSize {
  return VM_SIZES.find((size) => size.id === id) ?? (VM_SIZES[1] as VmSize);
}

export function isVmSizeId(value: unknown): value is VmSizeId {
  return VM_SIZES.some((size) => size.id === value);
}

/** "2 vCPU · 4 GB" */
export function vmSizeLabel(id: VmSizeId): string {
  const size = vmSize(id);
  return `${size.vcpus} vCPU · ${size.memoryMb / 1024} GB`;
}

// ---- CPU -------------------------------------------------------------------------------------

/** What a node did with a request, as far as its CPU cost goes. */
export type CpuAction = 'serve' | 'forward';

/**
 * CPU seconds a node spends on a request it served or forwarded (D100). A request that reaches a
 * node twice (a cache miss back at its app server) is paid twice.
 */
export function requestCpuSeconds(
  node: DeepReadonly<SimNode>,
  packet: DeepReadonly<Packet>,
  action: CpuAction,
): number {
  const cost = SIM_CONFIG.resources.cpuSeconds;
  switch (node.type) {
    case 'website':
      return 0;
    case 'loadBalancer':
      return node.layer === 7 ? cost.lbLayer7 : cost.lbLayer4;
    case 'appServer':
      return cost.app;
    case 'redis':
      return cost.redis;
    case 'postgres':
    case 'mysql':
      return packet.kind === 'write' ? cost.sqlWrite : cost.sqlRead;
    case 'elasticsearch':
      if (action === 'forward') return cost.searchCoordinate;
      return packet.searchOp === 'index' ? cost.searchIndex : cost.searchQuery;
  }
}

/** Add CPU work to a node for the current metrics window. */
export function chargeCpu(state: SimState, nodeId: NodeId, seconds: number): void {
  if (seconds <= 0) return;
  state.cpuWork.set(nodeId, (state.cpuWork.get(nodeId) ?? 0) + seconds);
}

/** CPU a node wanted over the last metrics window, in cores (1 = one core busy all the time). */
export function cpuCores(state: DeepReadonly<SimState>, nodeId: NodeId): number {
  return state.cpuRates.get(nodeId) ?? 0;
}

// ---- Memory ----------------------------------------------------------------------------------

/**
 * Runtime families (D106): components of one family share a memory profile, so a Java app added
 * later uses the JVM profile Elasticsearch uses.
 * - `jvm`: a heap sized as a share of the VM's RAM (capped), plus memory outside the heap.
 * - `native`: a C or C++ server: a fixed part, plus a cache sized from the RAM by its usual config.
 * - `app`: today's applications, whose language isn't modeled yet (I-134): a fixed stand-in.
 */
export type MemoryProfile =
  | {
      readonly runtime: 'jvm';
      readonly heapShare: number;
      readonly maxHeapMb: number;
      readonly offHeapMb: number;
    }
  | { readonly runtime: 'native'; readonly fixedMb: number; readonly cacheMb: (vmMemoryMb: number) => number }
  | { readonly runtime: 'app'; readonly fixedMb: number };

/** The memory profile of each kind of component (D106). */
export function memoryProfile(node: DeepReadonly<SimNode>): MemoryProfile | null {
  const mem = SIM_CONFIG.resources.memory;
  switch (node.type) {
    case 'website':
      return null;
    case 'loadBalancer':
      return { runtime: 'native', fixedMb: mem.lbMb, cacheMb: () => 0 };
    case 'appServer':
      return { runtime: 'app', fixedMb: mem.appMb };
    case 'redis':
      return { runtime: 'native', fixedMb: mem.redisMb, cacheMb: () => 0 };
    case 'postgres':
      return { runtime: 'native', fixedMb: mem.postgresProcessesMb, cacheMb: postgresSharedBuffersMb };
    case 'mysql':
      return { runtime: 'native', fixedMb: mem.mysqlProcessMb, cacheMb: mysqlBufferPoolMb };
    case 'elasticsearch':
      return {
        runtime: 'jvm',
        heapShare: mem.elasticsearchHeapShare,
        maxHeapMb: mem.jvmMaxHeapMb,
        offHeapMb: mem.jvmOffHeapMb,
      };
  }
}

/** Postgres `shared_buffers` at the docs' suggested 25% of RAM. */
function postgresSharedBuffersMb(vmMemoryMb: number): number {
  return vmMemoryMb * SIM_CONFIG.resources.memory.postgresSharedBuffersShare;
}

/** InnoDB buffer pool as `innodb_dedicated_server` sizes it: 128 MB under 1 GB, 50% to 4 GB, 75% above. */
function mysqlBufferPoolMb(vmMemoryMb: number): number {
  if (vmMemoryMb < 1024) return 128;
  return vmMemoryMb <= 4096 ? vmMemoryMb * 0.5 : vmMemoryMb * 0.75;
}

/** Memory a profile takes on a VM with this much RAM. */
export function footprintMb(profile: MemoryProfile, vmMemoryMb: number): number {
  switch (profile.runtime) {
    case 'jvm':
      return Math.min(vmMemoryMb * profile.heapShare, profile.maxHeapMb) + profile.offHeapMb;
    case 'native':
      return profile.fixedMb + profile.cacheMb(vmMemoryMb);
    case 'app':
      return profile.fixedMb;
  }
}

// ---- VM usage --------------------------------------------------------------------------------

export interface NodeUsage {
  readonly nodeId: NodeId;
  /** CPU the node wanted over the last metrics window, in cores. */
  readonly cpuCores: number;
  /** Memory it takes, in MB. 0 when it isn't running. */
  readonly memoryMb: number;
}

export interface VmUsage {
  readonly size: VmSize;
  /** CPU all its components wanted, in cores; it can pass `size.vcpus`. */
  readonly cpuDemandCores: number;
  /** Share of its CPU in use, 0..1 (what it can give, capped at 1). */
  readonly cpuShare: number;
  /** Its components want more CPU than it has. */
  readonly cpuStarved: boolean;
  /** Memory used, the operating system included, in MB; it can pass `size.memoryMb`. */
  readonly memoryMb: number;
  /** Memory used over its RAM; above 1 when the footprints don't fit. */
  readonly memoryShare: number;
  /** Per component on it, for the VM's card (D102). */
  readonly nodes: readonly NodeUsage[];
}

/** CPU and memory of a VM and of each component on it. A down VM uses nothing. */
export function vmUsage(state: DeepReadonly<SimState>, vmId: VmId): VmUsage | null {
  const vm = state.vms.get(vmId);
  if (!vm) return null;
  const size = vmSize(vm.size);
  const nodes: NodeUsage[] = [];
  let cpu = 0;
  let memory = vm.up ? SIM_CONFIG.resources.memory.osMb : 0;
  for (const node of state.nodes.values()) {
    if (node.vmId !== vmId) continue;
    const running = isRunning(state, node);
    const profile = memoryProfile(node);
    // A starting component's memory rises from nothing to its footprint as it starts (D113).
    const progress = vm.up && node.up ? startProgress(node) : null;
    const share = running ? 1 : (progress ?? 0);
    const usage: NodeUsage = {
      nodeId: node.id,
      // A start uses CPU too (D115).
      cpuCores: running || progress !== null ? cpuCores(state, node.id) : 0,
      memoryMb: share > 0 && profile ? footprintMb(profile, size.memoryMb) * share : 0,
    };
    cpu += usage.cpuCores;
    memory += usage.memoryMb;
    nodes.push(usage);
  }
  return {
    size,
    cpuDemandCores: cpu,
    cpuShare: Math.min(1, cpu / size.vcpus),
    cpuStarved: cpu > size.vcpus,
    memoryMb: memory,
    memoryShare: memory / size.memoryMb,
    nodes,
  };
}

// ---- Out of memory (D107) --------------------------------------------------------------------

/**
 * The OOM killer (D107): on every running VM whose components need more memory than it has, kill
 * the component that uses the most right now (the kernel's `oom_score` is mostly a process's share
 * of memory), until the rest fits. Ties go to the newest component. The killed component is marked
 * `oomKilled` and restarts on its own (D111, D114). Runs after every command and every tick, so the
 * memory never shows past 100%.
 */
export function runOomKiller(state: SimState): void {
  for (const vm of state.vms.values()) {
    if (!vm.up) continue;
    const size = vmSize(vm.size);
    let usage = vmUsage(state, vm.id);
    while (usage && usage.memoryMb > size.memoryMb) {
      let victim: NodeUsage | undefined;
      for (const row of usage.nodes)
        if (row.memoryMb > 0 && row.memoryMb >= (victim?.memoryMb ?? 0)) victim = row;
      const node = victim && state.nodes.get(victim.nodeId);
      if (!node) break;
      // Killed, then restarted by its service manager after a moment (D111, D114). Its memory rises
      // again as it starts (D113): if it doesn't fit, it's killed again partway (a crash loop).
      // A component still starting can be the victim too, if it's the biggest by then.
      node.oomKilled = true;
      beginStart(state, node, 'restart');
      markChanged(state, node);
      usage = vmUsage(state, vm.id);
    }
  }
}
