import { markChanged, markVmChanged } from './changes';
import { SIM_CONFIG } from './config';
import { deployInPlace, stopThenStartOn } from './starts';
import { pendingRelease } from './systems/releases';
import { isUnlocked } from './techTree';
import type { DeepReadonly, DrainThen, Packet, SimNode, SimState, Vm, VmDrainThen } from './types';
import { finishVmDrain, isRunning, nodesOnVm } from './vms';

/**
 * Graceful stops (D189, Rollout II): what the player takes down on purpose, for an update, a move,
 * a Stop or a VM's stop or resize, first leaves the load balancer, then finishes its pending
 * requests, and only then stops. Without the upgrade it stops at once. Crashes never go through it.
 */

/** Stop a component, gracefully if it's unlocked and it serves, then do what it stops for. */
export function stopFor(state: SimState, node: SimNode, then: DrainThen): void {
  if (!isUnlocked(state, 'rolloutGraceful') || !isRunning(state, node)) {
    finish(state, node, then);
    return;
  }
  delete node.relocating;
  node.draining = { elapsed: node.draining?.elapsed ?? 0, then };
  node.drained = true;
  markChanged(state, node);
  markBalancers(state, node);
}

/** Whether it's about to be deleted, once its requests are done (D194): replicas.ts does it. */
export function isRemoving(node: DeepReadonly<Pick<SimNode, 'draining'>>): boolean {
  return node.draining?.then.kind === 'remove';
}

/** The same for a VM: every component on it drains, then it stops. False when it must stop at once. */
export function drainVm(state: SimState, vm: Vm, then: VmDrainThen): boolean {
  if (!isUnlocked(state, 'rolloutGraceful') || !vm.up) return false;
  const serving = nodesOnVm(state, vm.id).filter((node) => isRunning(state, node));
  if (serving.length === 0) return false;
  vm.draining = { elapsed: vm.draining?.elapsed ?? 0, then };
  for (const node of serving) if (!isRemoving(node)) stopFor(state, node, { kind: 'vm' });
  markVmChanged(state, vm);
  return true;
}

function finish(state: SimState, node: SimNode, then: DrainThen): void {
  delete node.draining;
  switch (then.kind) {
    case 'deploy':
      if (node.type === 'website') return;
      node.release = pendingRelease(state, node) ?? node.release;
      deployInPlace(state, node);
      return;
    case 'move':
      stopThenStartOn(state, node, then.to, 0, SIM_CONFIG.resources.installSeconds);
      return;
    case 'stop': {
      const drained = node.drained;
      takeDown(state, node);
      node.stopped = true;
      // Out of the load balancer until it's started again.
      if (drained) node.drained = true;
      return;
    }
    case 'remove':
    case 'vm':
      // replicas.ts deletes it, or its VM stops it, once everything on the VM is done.
      return;
  }
}

/** Its process ends, killed or stopped: whatever it was in the middle of is over. */
export function takeDown(state: SimState, node: SimNode): void {
  node.up = false;
  delete node.crashedByBug;
  delete node.oomKilled;
  delete node.stopped;
  delete node.starting;
  delete node.relocating;
  delete node.draining;
  delete node.drained;
  markChanged(state, node);
}

/** Advance the drains by `dt`: each ends once nothing is pending, or at the limit (what's left fails). */
export function advanceDrains(state: SimState, dt: number): void {
  const { drainLimitSeconds } = SIM_CONFIG.resources;
  for (const node of state.nodes.values()) {
    const draining = node.draining;
    if (!draining) {
      if (node.drained && isRunning(state, node)) backInBalancers(state, node);
      continue;
    }
    if (isRemoving(node)) continue;
    if (!isRunning(state, node)) {
      // Killed for memory meanwhile: it restarts, unless the player wanted it stopped.
      if (draining.then.kind === 'stop') finish(state, node, draining.then);
      else delete node.draining;
      markChanged(state, node);
      continue;
    }
    draining.elapsed += dt;
    if (draining.then.kind === 'vm') continue;
    if (draining.elapsed >= drainLimitSeconds || pendingRequests(state, node) === 0)
      finish(state, node, draining.then);
  }
  for (const vm of state.vms.values()) {
    if (!vm.draining) continue;
    vm.draining.elapsed += dt;
    const done = nodesOnVm(state, vm.id).every(
      (node) => !node.draining || pendingRequests(state, node) === 0,
    );
    if (done || vm.draining.elapsed >= drainLimitSeconds) finishVmDrain(state, vm);
  }
}

/** It answers again: the load balancers send it requests at once, without waiting for their checks. */
function backInBalancers(state: SimState, node: SimNode): void {
  delete node.drained;
  delete node.joining;
  for (const lb of state.nodes.values()) {
    if (lb.type !== 'loadBalancer' || !lb.backends[node.id]) continue;
    lb.backends[node.id] = { healthy: true, consecutiveFailures: 0, consecutiveSuccesses: 0 };
  }
  markChanged(state, node);
  markBalancers(state, node);
}

function markBalancers(state: SimState, node: SimNode): void {
  for (const lb of state.nodes.values())
    if (lb.type === 'loadBalancer' && lb.backends[node.id]) markChanged(state, lb);
}

/**
 * Whether a draining component still takes a request sent to it `sentSecondsAgo`: its own requests
 * coming back, those sent before it began to drain, and what a load balancer sends, which has
 * already stopped picking it. A VM's components also still serve each other. Anything else, such as
 * users with no load balancer or apps querying a database, finds its port closed.
 */
export function acceptsWhileDraining(
  state: SimState,
  node: SimNode,
  packet: Packet,
  sentSecondsAgo: number,
): boolean {
  if (!node.draining || packet.response) return true;
  if (packet.cacheMissed && packet.cacheOrigin === node.id) return true;
  // Users still sent here by a cached DNS record: a removal waits for those to expire (D196).
  if (isRemoving(node) && state.nodes.get(packet.from)?.type === 'website') return true;
  if (node.draining.elapsed <= sentSecondsAgo + SIM_CONFIG.tickSeconds) return true;
  const sender = state.nodes.get(packet.from);
  if (sender?.type === 'loadBalancer') return true;
  return node.draining.then.kind === 'vm' && node.vmId !== null && sender?.vmId === node.vmId;
}

/** Requests a draining component must still see through: in its line, on their way to it, or due back. */
export function pendingRequests(state: SimState, node: SimNode): number {
  let pending = 0;
  for (const packet of state.packets) {
    if (
      packet.returnPath.includes(node.id) ||
      (packet.to === node.id &&
        acceptsWhileDraining(state, node, packet, packet.progress * SIM_CONFIG.hopSeconds))
    )
      pending++;
  }
  for (const [nodeId, line] of state.queues) {
    const fromBalancer = state.nodes.get(nodeId)?.type === 'loadBalancer';
    for (const request of line) {
      if (request.timedOut || request.probe) continue;
      const { then, packet } = request;
      if (
        nodeId === node.id ||
        packet.returnPath.includes(node.id) ||
        (fromBalancer && then.action === 'forward' && then.to === node.id)
      )
        pending++;
    }
  }
  return pending;
}
