import { SIM_CONFIG } from '../config';
import { chargeCpu } from '../resources';
import { incomingStartCores, isLaunched, startCpuCores } from '../starts';
import type { DeepReadonly, NodeId, QueuedRequest, SimNode, SimState, VmId } from '../types';
import { isRunning } from '../vms';

/** What happens to a request whose processing is done, or that fails in a line. */
export interface QueueHandlers {
  /**
   * The component processed it: it goes on, unless it timed out (D131). `finishedAt` is the game
   * time it finished, within the step, for its latency (D101).
   */
  done(node: SimNode, request: QueuedRequest, finishedAt: number): void;
  fail(node: SimNode, request: QueuedRequest, reason: 'timeout' | 'nodeDown'): void;
}

/** Put a request in a component's waiting line (D130). */
export function enqueue(state: SimState, nodeId: NodeId, request: QueuedRequest): void {
  const line = state.queues.get(nodeId);
  if (line) line.push(request);
  else state.queues.set(nodeId, [request]);
}

/** Requests in a component's line, the timed-out ones included (they still take its CPU, D131). */
export function queueLength(state: SimState, nodeId: NodeId): number {
  return state.queues.get(nodeId)?.length ?? 0;
}

/**
 * Is this component's line full (D133)? Elasticsearch has its own limits per thread pool instead
 * (`searchPoolFull`).
 */
export function lineFull(state: SimState, node: SimNode): boolean {
  if (node.type === 'elasticsearch' || node.type === 'website') return false;
  return queueLength(state, node.id) >= SIM_CONFIG.queues.limits[node.type];
}

/** A component's waiting line as its card shows it. */
export interface LineDetails {
  /** `line`, or Elasticsearch's `search` and `write` thread pool queues. */
  readonly pool: 'line' | 'search' | 'write';
  /** Requests in it, the timed-out ones included (they still hold a place, D131). */
  readonly waiting: number;
  /** Past it, new requests are refused (D133) or rejected (429). */
  readonly limit: number;
  /** How long its oldest request has waited, in seconds; 0 when empty. */
  readonly oldestSeconds: number;
}

/** A component's waiting line, or Elasticsearch's two (D130, D133), for its card. */
export function lineDetails(state: DeepReadonly<SimState>, nodeId: NodeId): LineDetails[] {
  const node = state.nodes.get(nodeId);
  if (!node || node.type === 'website') return [];
  const line = state.queues.get(nodeId) ?? [];
  const details = (pool: LineDetails['pool'], limit: number, inPool: (indexing: boolean) => boolean) => {
    let waiting = 0;
    let oldest: number | null = null;
    for (const request of line) {
      if (!inPool(request.packet.searchOp === 'index')) continue;
      waiting++;
      oldest = Math.min(oldest ?? request.since, request.since);
    }
    return { pool, waiting, limit, oldestSeconds: oldest === null ? 0 : state.time - oldest };
  };
  if (node.type !== 'elasticsearch')
    return [details('line', SIM_CONFIG.queues.limits[node.type], () => true)];
  return [
    details('search', SIM_CONFIG.queues.searchQueueSize, (indexing) => !indexing),
    details('write', SIM_CONFIG.queues.writeQueueSize, (indexing) => indexing),
  ];
}

/**
 * How full a component's line is, 0..1, against its limit (D133), for the diagram's gauge (D134).
 * Elasticsearch: the fuller of its search and write thread pool queues.
 */
export function lineFullness(state: DeepReadonly<SimState>, nodeId: NodeId): number {
  const line = state.queues.get(nodeId);
  const node = state.nodes.get(nodeId);
  if (!line || !node || node.type === 'website') return 0;
  if (node.type !== 'elasticsearch') return Math.min(1, line.length / SIM_CONFIG.queues.limits[node.type]);
  let indexing = 0;
  for (const request of line) if (request.packet.searchOp === 'index') indexing++;
  return Math.min(
    1,
    Math.max(
      (line.length - indexing) / SIM_CONFIG.queues.searchQueueSize,
      indexing / SIM_CONFIG.queues.writeQueueSize,
    ),
  );
}

/**
 * Elasticsearch's thread pool queues (D131): a search, or a coordination, waits in the search
 * pool; indexing in the write pool. Is that pool's queue full for this request?
 */
export function searchPoolFull(state: SimState, nodeId: NodeId, indexing: boolean): boolean {
  const line = state.queues.get(nodeId);
  if (!line) return false;
  const size = indexing ? SIM_CONFIG.queues.writeQueueSize : SIM_CONFIG.queues.searchQueueSize;
  if (line.length < size) return false;
  let count = 0;
  for (const request of line) if ((request.packet.searchOp === 'index') === indexing) count++;
  return count >= size;
}

/**
 * Process every component's waiting line for one step (D130, D131).
 * - On each VM, the components with requests waiting share its vCPUs (minus what starts use) in
 *   proportion to what each wants: one core per waiting request, up to the VM's vCPUs. That's how
 *   Linux's fair scheduler shares a full CPU between runnable threads.
 * - Each component spends its share on its line in order; one request uses at most one core.
 * - A request still in the line `timeoutSeconds` after it arrived fails there, but stays in the
 *   line and is still processed, for nothing (D131). If the component hadn't started on it, it
 *   only costs `abandonedCostShare` of its CPU: the closed connection is dropped (D132).
 * - A component that isn't running drops its line: what was waiting fails.
 */
export function processQueues(state: SimState, dt: number, handlers: QueueHandlers): void {
  if (state.queues.size === 0) return;
  const byVm = new Map<VmId | null, SimNode[]>();
  for (const [nodeId, line] of state.queues) {
    const node = state.nodes.get(nodeId);
    if (!node) {
      state.queues.delete(nodeId);
      continue;
    }
    if (!isRunning(state, node)) {
      state.queues.delete(nodeId);
      for (const request of line) if (!request.timedOut) handlers.fail(node, request, 'nodeDown');
      continue;
    }
    const onVm = byVm.get(node.vmId);
    if (onVm) onVm.push(node);
    else byVm.set(node.vmId, [node]);
  }
  for (const [vmId, nodes] of byVm) {
    const vcpus = vmId === null ? Infinity : vcpusOf(state, vmId);
    const capacity = Math.max(0, vcpus - startCores(state, vmId));
    const wants = nodes.map((node) => Math.min(state.queues.get(node.id)?.length ?? 0, vcpus));
    const total = wants.reduce((sum, want) => sum + want, 0);
    const scale = total > capacity ? capacity / total : 1;
    nodes.forEach((node, i) => processLine(state, node, (wants[i] ?? 0) * scale * dt, dt, handlers));
  }
}

function processLine(
  state: SimState,
  node: SimNode,
  budget: number,
  dt: number,
  handlers: QueueHandlers,
): void {
  const line = state.queues.get(node.id);
  if (!line) return;
  // Several cores work on several requests at once, so a short one can finish before a long one
  // ahead of it.
  // When in the step each request finishes (D101): the budget's cores work through the line side
  // by side, and a request takes at least its own work.
  let left = budget;
  const cores = budget / dt;
  const done: { request: QueuedRequest; finishedAt: number }[] = [];
  const waiting: QueuedRequest[] = [];
  for (const request of line) {
    let work = 0;
    if (request.cpuLeft > 0 && left > 0) {
      request.started = true;
      work = Math.min(request.cpuLeft, dt, left);
      request.cpuLeft -= work;
      left -= work;
      if (request.cpuLeft <= 1e-12) request.cpuLeft = 0;
    }
    if (request.cpuLeft === 0) {
      const offset = cores > 0 ? Math.max(work, (budget - left) / cores) : 0;
      done.push({ request, finishedAt: state.time + Math.min(dt, offset) });
    } else waiting.push(request);
  }
  chargeCpu(state, node.id, budget - left);
  for (const request of waiting) {
    const timeout = request.timeoutSeconds ?? SIM_CONFIG.queues.timeoutSeconds;
    if (request.timedOut || state.time + dt - request.since < timeout) continue;
    request.timedOut = true;
    // Not started yet: the component will see the closed connection and drop it cheaply (D132).
    if (!request.started) request.cpuLeft *= SIM_CONFIG.queues.abandonedCostShare;
    handlers.fail(node, request, 'timeout');
  }
  if (waiting.length === 0) state.queues.delete(node.id);
  else state.queues.set(node.id, waiting);
  for (const { request, finishedAt } of done) handlers.done(node, request, finishedAt);
}

function vcpusOf(state: SimState, vmId: VmId): number {
  const size = state.vms.get(vmId)?.size;
  return SIM_CONFIG.resources.vmSizes.find((s) => s.id === size)?.vcpus ?? 1;
}

/** CPU the starts on a VM take this step (D115), left out of what its lines share. */
function startCores(state: SimState, vmId: VmId | null): number {
  if (vmId === null) return 0;
  let cores = 0;
  for (const node of state.nodes.values()) {
    if (node.vmId === vmId && node.up && isLaunched(node)) cores += startCpuCores(node);
    // A start first's new copy starting here (D155's upgrades).
    cores += incomingStartCores(node, vmId);
  }
  return cores;
}
