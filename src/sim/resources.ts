import { SIM_CONFIG } from './config';
import { markChanged } from './changes';
import { smoothNoise } from './noise';
import { beginStart, incomingStartCores, relocationProgress, startProgress } from './starts';
import { isRunning } from './vms';
import type {
  DeepReadonly,
  JvmHeap,
  NodeId,
  Packet,
  SimNode,
  SimState,
  VmFamily,
  VmId,
  VmSizeId,
} from './types';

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
  /** Its Azure family, and its step in that family's line of the tech tree (D164). */
  readonly family: VmFamily;
  readonly tier: number;
}

/** Cloud-like sizes (D105, D164), by family, smallest first. */
export const VM_SIZES: readonly VmSize[] = SIM_CONFIG.resources.vmSizes;

/** Size of a new VM (D105). */
export const DEFAULT_VM_SIZE: VmSizeId = SIM_CONFIG.resources.defaultVmSize;

export function vmSize(id: VmSizeId): VmSize {
  return VM_SIZES.find((size) => size.id === id) ?? (VM_SIZES[0] as VmSize);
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

/** Add the CPU cost of a request that reached a node to what it was asked to do (D130). */
export function chargeDemand(state: SimState, nodeId: NodeId, seconds: number): void {
  if (seconds <= 0) return;
  state.cpuDemandWork.set(nodeId, (state.cpuDemandWork.get(nodeId) ?? 0) + seconds);
}

/**
 * CPU a node wanted over the last metrics window, in cores (1 = one core busy all the time): what
 * it used, or the cost of the requests that reached it when that is more (a starved node).
 */
export function cpuCores(state: DeepReadonly<SimState>, nodeId: NodeId): number {
  return state.cpuRates.get(nodeId) ?? 0;
}

/** CPU a node got over the last metrics window, in cores: what it used (D152). */
export function cpuUsedCores(state: DeepReadonly<SimState>, nodeId: NodeId): number {
  return state.cpuUsedRates.get(nodeId) ?? 0;
}

// ---- Memory ----------------------------------------------------------------------------------

/**
 * Runtime families (D106): components of one family share a memory profile, so a Java app added
 * later uses the JVM profile Elasticsearch uses.
 * - `jvm`: a heap sized as a share of the VM's RAM (capped), plus memory outside the heap.
 * - `native`: a C or C++ server: a fixed part, plus a cache. Database caches are at their defaults
 *   for now, the same on any VM (D117); tuning them from the RAM comes later (I-143).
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

/** Postgres `shared_buffers` at its default (D117): the same on any VM. */
function postgresSharedBuffersMb(): number {
  return SIM_CONFIG.resources.memory.postgresSharedBuffersMb;
}

/** The InnoDB buffer pool at its default (D117): `innodb_dedicated_server` is off, so the same on any VM. */
function mysqlBufferPoolMb(): number {
  return SIM_CONFIG.resources.memory.mysqlBufferPoolMb;
}

/**
 * Memory a running component has resident (D106, D119). A JVM has only part of its heap resident:
 * its baseline once started, more as its requests allocate. Other profiles take their footprint.
 */
function residentMb(node: DeepReadonly<SimNode>, profile: MemoryProfile, vmMemoryMb: number): number {
  if (profile.runtime !== 'jvm') return footprintMb(profile, vmMemoryMb);
  return heapOf(node, vmMemoryMb).residentMb + profile.offHeapMb;
}

/** Memory a process just started takes: a JVM at its baseline heap (D119), others their footprint. */
function freshResidentMb(profile: MemoryProfile, vmMemoryMb: number): number {
  if (profile.runtime !== 'jvm') return footprintMb(profile, vmMemoryMb);
  return (
    maxHeapMb(profile, vmMemoryMb) * SIM_CONFIG.resources.memory.jvmBaselineHeapShare + profile.offHeapMb
  );
}

/** A JVM's maximum heap on a VM with this much RAM (D106). */
function maxHeapMb(profile: Extract<MemoryProfile, { runtime: 'jvm' }>, vmMemoryMb: number): number {
  return Math.min(vmMemoryMb * profile.heapShare, profile.maxHeapMb);
}

/** Its heap, or the baseline of one just started (D119). */
function heapOf(node: DeepReadonly<SimNode>, vmMemoryMb: number): JvmHeap {
  if (node.heap) return node.heap;
  const profile = memoryProfile(node);
  const max = profile?.runtime === 'jvm' ? maxHeapMb(profile, vmMemoryMb) : 0;
  const baseline = max * SIM_CONFIG.resources.memory.jvmBaselineHeapShare;
  return { residentMb: baseline, usedMb: baseline };
}

/** A JVM's heap right now, for display: resident, used and maximum, in MB (D119). Null for others. */
export function jvmHeap(
  state: DeepReadonly<SimState>,
  node: DeepReadonly<SimNode>,
): (JvmHeap & { readonly maxMb: number }) | null {
  const profile = memoryProfile(node);
  const vm = node.vmId === null ? undefined : state.vms.get(node.vmId);
  if (profile?.runtime !== 'jvm' || !vm || !isRunning(state, node)) return null;
  const memoryMb = vmSize(vm.size).memoryMb;
  return { ...heapOf(node, memoryMb), maxMb: maxHeapMb(profile, memoryMb) };
}

/** Heap a JVM allocates for a request it served or forwarded, in MB (D119); 0 for other runtimes. */
export function requestHeapMb(
  node: DeepReadonly<SimNode>,
  packet: DeepReadonly<Packet>,
  action: CpuAction,
): number {
  if (node.type !== 'elasticsearch') return 0;
  const mb = SIM_CONFIG.resources.heapAllocationMb;
  if (action === 'forward') return mb.searchCoordinate;
  return packet.searchOp === 'index' ? mb.searchIndex : mb.searchQuery;
}

/**
 * A running JVM allocates `mb` of heap (D119). Fresh allocations touch pages not used yet, so
 * more of the heap becomes resident, up to all of it; it never shrinks while the process runs.
 * Heap used climbs too, and a garbage collection drops it back to the live data at its trigger.
 */
export function allocateHeap(state: SimState, node: SimNode, mb: number): void {
  if (mb <= 0 || node.vmId === null) return;
  const vm = state.vms.get(node.vmId);
  const profile = memoryProfile(node);
  if (!vm || profile?.runtime !== 'jvm') return;
  const vmMemoryMb = vmSize(vm.size).memoryMb;
  const max = maxHeapMb(profile, vmMemoryMb);
  const heap = node.heap ?? { ...heapOf(node, vmMemoryMb) };
  node.heap = heap;
  const before = Math.floor((heap.residentMb / max) * 100);
  heap.residentMb = Math.min(max, heap.residentMb + mb);
  heap.usedMb += mb;
  const memory = SIM_CONFIG.resources.memory;
  if (heap.usedMb >= max * memory.jvmGcTriggerShare) heap.usedMb = max * memory.jvmLiveHeapShare;
  // Redraw the VM's memory bar per percent of heap, not per request.
  if (Math.floor((heap.residentMb / max) * 100) !== before) markChanged(state, node);
}

/** Memory a profile takes on a VM with this much RAM. */
export function footprintMb(profile: MemoryProfile, vmMemoryMb: number): number {
  switch (profile.runtime) {
    case 'jvm':
      return maxHeapMb(profile, vmMemoryMb) + profile.offHeapMb;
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
  /** CPU it got, in cores: less than it wanted when its VM is full (D152). */
  readonly cpuUsedCores: number;
  /**
   * Under CPU pressure (D152): its VM is full and it got noticeably less than it wanted, as Linux's
   * PSI reports tasks waiting for a CPU.
   */
  readonly cpuPressure: boolean;
  /** Memory it takes, in MB. 0 when it isn't running. */
  readonly memoryMb: number;
  /**
   * A start first's new copy starting on this VM while the component still serves from its old
   * one (D155's upgrades). Absent for a component that runs here.
   */
  readonly incoming?: true;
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
  /** What the operating system itself uses: its memory, and CPU while it boots (D122). */
  readonly os: { readonly cpuCores: number; readonly memoryMb: number };
}

/**
 * CPU and memory of a VM and of each component on it. A down VM, or one being provisioned (D201), uses nothing; a booting one uses
 * CPU for its OS, and the OS's memory rises with the boot's progress (D122).
 */
export function vmUsage(state: DeepReadonly<SimState>, vmId: VmId): VmUsage | null {
  const vm = state.vms.get(vmId);
  if (!vm) return null;
  const size = vmSize(vm.size);
  const nodes: NodeUsage[] = [];
  const { noiseShare, noisePeriodSeconds } = SIM_CONFIG.resources.memory;
  // The OS's and an app's memory wander a little around their footprint (D153).
  const wobble = (key: string) => 1 + noiseShare * smoothNoise(key, state.time, noisePeriodSeconds);
  const osMb = SIM_CONFIG.resources.memory.osMb * wobble(`os:${vmId}`);
  const booting = vm.booting;
  // A stopping VM's OS is still in memory until it is off (D123).
  const os =
    vm.up || vm.stopping
      ? { cpuCores: 0, memoryMb: osMb }
      : booting && booting.provisioning === undefined
        ? {
            cpuCores: Math.min(SIM_CONFIG.resources.bootCpuCores, size.vcpus),
            memoryMb: osMb * Math.min(1, Math.max(0, 1 - booting.remaining / booting.total)),
          }
        : { cpuCores: 0, memoryMb: 0 };
  let cpu = os.cpuCores;
  let memory = os.memoryMb;
  for (const node of state.nodes.values()) {
    if (node.vmId !== vmId) continue;
    const running = isRunning(state, node);
    const profile = memoryProfile(node);
    // A starting component's memory rises from nothing to its footprint as it starts (D113).
    const progress = vm.up && node.up ? startProgress(node) : null;
    const share = running ? 1 : (progress ?? 0);
    const active = running || progress !== null;
    const usage = {
      nodeId: node.id,
      // A start uses CPU too (D115).
      cpuCores: active ? cpuCores(state, node.id) : 0,
      cpuUsedCores: active ? Math.min(cpuCores(state, node.id), cpuUsedCores(state, node.id)) : 0,
      memoryMb:
        share > 0 && profile
          ? residentMb(node, profile, size.memoryMb) *
            share *
            (profile.runtime === 'app' ? wobble(node.id) : 1)
          : 0,
    };
    cpu += usage.cpuCores;
    memory += usage.memoryMb;
    nodes.push({ ...usage, cpuPressure: false });
  }
  // A start first's new copy starting here (D155's upgrades): its start CPU, and its memory rising
  // as it starts, like any start (D113, D115).
  for (const node of state.nodes.values()) {
    if (node.relocating?.to !== vmId || !vm.up) continue;
    const progress = relocationProgress(node);
    const profile = memoryProfile(node);
    if (progress === null) continue;
    const cores = incomingStartCores(node, vmId);
    const memoryMb = profile ? freshResidentMb(profile, size.memoryMb) * progress : 0;
    cpu += cores;
    memory += memoryMb;
    nodes.push({
      nodeId: node.id,
      cpuCores: cores,
      cpuUsedCores: cores,
      memoryMb,
      cpuPressure: false,
      incoming: true,
    });
  }
  // Only a full VM puts pressure on its components: below its size, each gets what it wants.
  if (cpu > size.vcpus) {
    const { pressureMissingShare } = SIM_CONFIG.resources;
    for (const [index, usage] of nodes.entries()) {
      const missing = usage.cpuCores - usage.cpuUsedCores;
      if (missing > usage.cpuCores * pressureMissingShare) nodes[index] = { ...usage, cpuPressure: true };
    }
  }
  return {
    size,
    cpuDemandCores: cpu,
    cpuShare: Math.min(1, cpu / size.vcpus),
    cpuStarved: cpu > size.vcpus,
    memoryMb: memory,
    memoryShare: memory / size.memoryMb,
    nodes,
    os,
  };
}

/** Whether a second copy of a component fits in its VM's memory, to start beside it (D189). */
export function fitsBeside(state: DeepReadonly<SimState>, node: DeepReadonly<SimNode>): boolean {
  const usage = node.vmId === null ? null : vmUsage(state, node.vmId);
  const profile = memoryProfile(node);
  if (!usage || !profile) return false;
  return usage.memoryMb + freshResidentMb(profile, usage.size.memoryMb) <= usage.size.memoryMb;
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
      if (victim?.incoming) {
        // A start first's new copy killed on its new VM: the move fails, the old copy serves on.
        delete node.relocating;
        markChanged(state, node);
        usage = vmUsage(state, vm.id);
        continue;
      }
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
