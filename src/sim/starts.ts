import { markChanged, markTopologyChanged } from './changes';
import { SIM_CONFIG } from './config';
import { stopFor } from './rollouts';
import { rolloutMode } from './techTree';
import { pendingRelease } from './systems/releases';
import type { DeepReadonly, SimNode, SimState, StartKind, VmId } from './types';
import { demoteIfOtherPrimary } from './vms';

/**
 * Starting (D109 to D111): a component isn't ready the moment it exists. A new component, one that
 * was repaired, one whose VM came back, and one the OOM killer killed (restarted on its own, D111)
 * all start first: while starting it doesn't answer (`isRunning` is false), and the start runs on
 * game time (D110). The time is set per software, from its runtime family when nothing specific
 * is known (D109).
 */

/** Seconds of game time a component takes to start (D109). */
export function startSeconds(node: DeepReadonly<SimNode>): number {
  return perSoftware(node, SIM_CONFIG.resources.startSeconds);
}

/** CPU a component uses while it starts, in cores (D115). */
export function startCpuCores(node: DeepReadonly<SimNode>): number {
  return perSoftware(node, SIM_CONFIG.resources.startCpuCores);
}

type PerSoftware = Readonly<Record<'loadBalancer' | 'app' | 'redis' | 'postgres' | 'mysql' | 'jvm', number>>;

function perSoftware(node: DeepReadonly<SimNode>, times: PerSoftware): number {
  switch (node.type) {
    case 'website':
      return 0;
    case 'loadBalancer':
      return times.loadBalancer;
    case 'appServer':
      return times.app;
    case 'redis':
      return times.redis;
    case 'postgres':
      return times.postgres;
    case 'mysql':
      return times.mysql;
    case 'elasticsearch':
      return times.jvm;
  }
}

/**
 * Begin starting a component that's up: it answers once the start is done. A restart after the OOM
 * killer first waits `restartDelaySeconds`, showing as OOM killed (D114).
 */
export function beginStart(
  state: SimState,
  node: SimNode,
  kind: StartKind,
  options: { readonly install?: boolean } = {},
): void {
  const seconds = startSeconds(node);
  if (seconds <= 0 || !node.up) return;
  // An install not finished yet (its VM went down and came back) goes on: the software isn't there.
  const unfinished = node.starting?.installing;
  const install = options.install ? SIM_CONFIG.resources.installSeconds : (unfinished ?? 0);
  const startKind = unfinished !== undefined && node.starting ? node.starting.kind : kind;
  // On a VM still booting (D201), it waits for the boot first: one bar over all of it (D157).
  const hostBoot = node.vmId === null ? undefined : state.vms.get(node.vmId)?.booting;
  const boot = (hostBoot?.provisioning ?? 0) + (hostBoot?.remaining ?? 0);
  const beforeStart = options.install
    ? boot + install
    : unfinished !== undefined
      ? node.starting?.beforeStart
      : undefined;
  const waiting = kind === 'restart' ? SIM_CONFIG.resources.restartDelaySeconds : 0;
  node.starting = {
    kind: startKind,
    remaining: seconds,
    total: seconds,
    ...(waiting > 0 ? { waiting } : {}),
    ...(install > 0 ? { installing: install } : {}),
    ...(beforeStart !== undefined && beforeStart > 0 ? { beforeStart } : {}),
  };
  // A new process: its heap starts over (D119).
  delete node.heap;
  markChanged(state, node);
}

/**
 * Move a component to another VM (D155), the best way unlocked in the tech tree (D163, D189):
 * - stop first (the default): it stops on its old VM, then installs on the new one and starts
 *   there, down the whole time;
 * - install first: it installs on the new VM while it keeps serving, then stops gracefully
 *   (D189) and starts there;
 * - start first: it installs and starts on the new VM while it keeps serving, then the wires
 *   follow the new copy and the old one stops: no downtime.
 * A crashed component, or one whose VM is down, has nothing to stop or keep serving: it goes at
 * once (a crashed one starts when repaired).
 */
export function beginMove(state: SimState, node: SimNode, vmId: VmId): void {
  const oldVmUp = node.vmId !== null && (state.vms.get(node.vmId)?.up ?? false);
  if (!node.up || !oldVmUp) {
    node.vmId = vmId;
    if (node.up) beginStart(state, node, 'move', { install: true });
    markTopologyChanged(state);
    markChanged(state, node);
    return;
  }
  const mode = rolloutMode(state);
  // Still starting where it is: nothing serves yet, so there's nothing to keep serving.
  if (mode !== 'stopFirst' && !node.starting) {
    node.relocating = { to: vmId, mode, installing: SIM_CONFIG.resources.installSeconds };
    markChanged(state, node);
    return;
  }
  stopThenStartOn(state, node, vmId, SIM_CONFIG.resources.installSeconds);
}

/** Stop where it is, go to `vmId`, install there for `install` seconds (if any), then start. */
export function stopThenStartOn(
  state: SimState,
  node: SimNode,
  vmId: VmId,
  install: number,
  installedBefore = 0,
): void {
  const seconds = startSeconds(node);
  const stop = SIM_CONFIG.resources.moveStopSeconds;
  node.starting = {
    kind: 'move',
    stopping: stop,
    moveTo: vmId,
    ...(install > 0 ? { installing: install } : {}),
    // The bar fills over the whole move (D157), an install done before the stop included.
    beforeStart: installedBefore + stop + install,
    remaining: seconds,
    total: seconds,
  };
  delete node.heap;
  markChanged(state, node);
}

/** Deploy a new version where it is (D185): it stops, then starts. The new version is fetched before. */
export function deployInPlace(state: SimState, node: SimNode): void {
  const seconds = startSeconds(node);
  const stop = SIM_CONFIG.resources.moveStopSeconds;
  node.starting = { kind: 'deploy', stopping: stop, beforeStart: stop, remaining: seconds, total: seconds };
  delete node.heap;
  markChanged(state, node);
}

/** Update beside the old version (D189, Rollout III): the new one starts on the same VM, then takes over. */
export function deployBeside(state: SimState, node: SimNode, vmId: VmId): void {
  const seconds = startSeconds(node);
  node.relocating = { to: vmId, mode: 'startFirst', starting: { remaining: seconds, total: seconds } };
  markChanged(state, node);
}

/** Whether what's in progress beside it is an update on its own VM, not a move (D189). */
export function isUpdatingBeside(node: DeepReadonly<SimNode>): boolean {
  return node.relocating !== undefined && node.relocating.to === node.vmId;
}

/**
 * Advance the moves that keep the old copy serving (D155's upgrades). An install, and a start
 * first's start, wait while the new VM is down; a new VM deleted meanwhile cancels the move.
 */
function advanceRelocations(state: SimState, dt: number, speeds: ReadonlyMap<VmId, number>): void {
  for (const node of state.nodes.values()) {
    const move = node.relocating;
    if (!move) continue;
    const target = state.vms.get(move.to);
    if (!target || !node.up) {
      delete node.relocating;
      markChanged(state, node);
      continue;
    }
    if (!target.up) continue;
    if (move.installing !== undefined) {
      move.installing -= dt;
      if (move.installing > 1e-9) continue;
      delete move.installing;
      if (move.mode === 'installFirst') {
        // Installed: now the old copy stops, gracefully (D189), and the new one starts.
        delete node.relocating;
        stopFor(state, node, { kind: 'move', to: move.to });
      } else {
        const seconds = startSeconds(node);
        move.starting = { remaining: seconds, total: seconds };
        markChanged(state, node);
      }
      continue;
    }
    const start = move.starting;
    if (!start) continue;
    const before = relocationProgress(node) ?? 0;
    start.remaining -= dt * (speeds.get(move.to) ?? 1);
    if (Math.floor((relocationProgress(node) ?? 1) * 20) !== Math.floor(before * 20))
      markChanged(state, node);
    if (start.remaining > 1e-9) continue;
    // Started: the wires follow the new copy, and the old one stops. A new process: a fresh heap.
    if (isUpdatingBeside(node) && node.type === 'appServer')
      node.release = pendingRelease(state, node) ?? node.release;
    node.vmId = move.to;
    delete node.relocating;
    delete node.heap;
    markTopologyChanged(state);
    markChanged(state, node);
  }
}

/** How far a start first's new copy is in its start, 0 to 1; null when it isn't starting. */
export function relocationProgress(node: DeepReadonly<SimNode>): number | null {
  const start = node.relocating?.starting;
  if (!start || !node.up) return null;
  return Math.min(1, Math.max(0, 1 - start.remaining / start.total));
}

/** CPU a start first's new copy uses on `vmId` while it starts there (D115), in cores. */
export function incomingStartCores(node: DeepReadonly<SimNode>, vmId: VmId): number {
  return node.relocating?.to === vmId && relocationProgress(node) !== null ? startCpuCores(node) : 0;
}

/**
 * Launched: past the waiting after an OOM kill (D114), a move's stop and an install (D155, D156),
 * so it uses CPU and its memory rises (D113, D115). Before that it uses nothing.
 */
export function isLaunched(node: DeepReadonly<SimNode>): boolean {
  const starting = node.starting;
  return (
    starting !== undefined &&
    (starting.waiting ?? 0) <= 0 &&
    starting.stopping === undefined &&
    starting.installing === undefined
  );
}

/** Waiting to be launched again after the OOM killer (D114): no start in progress yet. */
export function isWaitingToRestart(node: DeepReadonly<SimNode>): boolean {
  return (node.starting?.waiting ?? 0) > 0;
}

/**
 * How far its start is, 0 to 1 (D113): its memory rises with it, from nothing to its whole
 * footprint. null when it isn't starting, or is still waiting to be launched.
 */
export function startProgress(node: DeepReadonly<SimNode>): number | null {
  const starting = node.starting;
  if (!starting || !isLaunched(node)) return null;
  return Math.min(1, Math.max(0, 1 - starting.remaining / starting.total));
}

/**
 * Advance every start by `dt` of game time. A start waits while its VM is down (the VM coming back
 * starts it again anyway). A finished start makes the component answer, and clears its OOM mark.
 */
export function advanceStarts(state: SimState, dt: number): void {
  const speeds = startSpeeds(state);
  advanceRelocations(state, dt, speeds);
  for (const node of state.nodes.values()) {
    const starting = node.starting;
    if (!starting) continue;
    if (node.vmId !== null && !(state.vms.get(node.vmId)?.up ?? false)) continue;
    if (starting.waiting !== undefined) {
      starting.waiting -= dt;
      if (starting.waiting > 1e-9) continue;
      // Launched again (D114): from here its memory rises with its start (D113).
      delete starting.waiting;
      markChanged(state, node);
      continue;
    }
    if (starting.stopping !== undefined) {
      starting.stopping -= dt;
      if (starting.stopping > 1e-9) continue;
      // Stopped (D155): it goes to its new VM and installs there. If that VM was deleted
      // meanwhile, it stays and installs where it is.
      delete starting.stopping;
      const to = starting.moveTo;
      delete starting.moveTo;
      if (to !== undefined && state.vms.has(to)) {
        node.vmId = to;
        markTopologyChanged(state);
      }
      markChanged(state, node);
      continue;
    }
    if (starting.installing !== undefined) {
      starting.installing -= dt;
      if (starting.installing > 1e-9) continue;
      delete starting.installing;
      markChanged(state, node);
      continue;
    }
    const before = startProgress(node) ?? 0;
    // A start needs its CPU to progress (D115): on a full VM it gets its fair share, and is slower.
    const speed = node.vmId === null ? 1 : (speeds.get(node.vmId) ?? 1);
    const cores = startCpuCores(node);
    if (cores > 0) state.cpuWork.set(node.id, (state.cpuWork.get(node.id) ?? 0) + cores * speed * dt);
    starting.remaining -= dt * speed;
    // Its memory rises as it starts (D113): redraw the VM's bar a few times a second, not every tick.
    if (Math.floor((startProgress(node) ?? 1) * 20) !== Math.floor(before * 20)) markChanged(state, node);
    if (starting.remaining > 1e-9) continue;
    delete node.starting;
    delete node.oomKilled;
    // Back while another primary runs (promoted during a move, say): it comes back a replica (D031).
    demoteIfOtherPrimary(state, node);
    markChanged(state, node);
  }
}

/**
 * How fast starts progress on each VM (D115), 1 at full speed. A VM's demand is what its running
 * components used over the last metrics window plus what its starts want; when it passes the VM's
 * vCPUs, every process gets its fair share (CFS), so each start runs at vCPUs / demand.
 */
function startSpeeds(state: DeepReadonly<SimState>): Map<VmId, number> {
  const demand = new Map<VmId, number>();
  for (const node of state.nodes.values()) {
    if (node.vmId === null || !node.up) continue;
    const vm = state.vms.get(node.vmId);
    if (!vm?.up) continue;
    const cores = !node.starting
      ? (state.cpuRates.get(node.id) ?? 0)
      : isLaunched(node)
        ? startCpuCores(node)
        : 0;
    demand.set(vm.id, (demand.get(vm.id) ?? 0) + cores);
    // A start first's new copy starts on its new VM (D155's upgrades).
    const to = node.relocating?.to;
    if (to !== undefined && state.vms.get(to)?.up) {
      demand.set(to, (demand.get(to) ?? 0) + incomingStartCores(node, to));
    }
  }
  const speeds = new Map<VmId, number>();
  for (const [vmId, cores] of demand) {
    const vcpus = SIM_CONFIG.resources.vmSizes.find((size) => size.id === state.vms.get(vmId)?.size)?.vcpus;
    speeds.set(vmId, vcpus === undefined || cores <= vcpus ? 1 : vcpus / cores);
  }
  return speeds;
}
