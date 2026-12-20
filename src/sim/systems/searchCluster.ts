import { markChanged } from '../changes';
import { SIM_CONFIG } from '../config';
import { hopNetworkSeconds } from '../network';
import { allocateHeap, chargeCpu } from '../resources';
import type { Rng } from '../rng';
import { copyOn, findIndex, isElasticsearch, leastLoadedNode, searchNodesOf } from '../search';
import type {
  NodeId,
  Packet,
  SearchCluster,
  SearchIndex,
  SearchStreamPacket,
  SimNode,
  SimState,
} from '../types';
import { isRunning } from '../vms';

/**
 * The life of every Elasticsearch cluster, once per tick (D084 to D087), in the order a real
 * cluster goes through it:
 * 1. Fault detection: a node that stopped answering is noticed at once if its process died (its
 *    connections close), after `faultDetectionSeconds` of failed checks if its VM died (D085).
 * 2. Election: without a master, the running nodes of the voting configuration elect one if they
 *    are more than half of it. A master that loses that majority steps down.
 * 3. The master removes the nodes found dead (their primaries' replicas are promoted, their missing
 *    replicas wait `delayedAllocationSeconds`, D087), accepts the nodes that join, and updates the
 *    voting configuration (odd size, auto-shrinking but never below 3).
 * 4. Allocation: missing copies go to running nodes, never beside their primary, balanced; a node
 *    back in time gets its own copy back. Recovery copies shards at `recoveryBytesPerSecond`.
 */
export function runSearchClusters(state: SimState, rng: Rng, dt: number): void {
  for (const node of state.nodes.values()) {
    if (!isElasticsearch(node)) continue;
    const running = isRunning(state, node);
    if (running && node.downSince !== null) node.downSince = null;
    else if (!running && node.downSince === null) node.downSince = state.time;
  }
  syncClusterList(state);
  for (const cluster of state.searchClusters.values()) {
    const before = clusterSignature(cluster);
    runCluster(state, rng, cluster, dt);
    if (clusterSignature(cluster) !== before) markClusterChanged(state, cluster);
  }
}

/** One cluster object per cluster name in use; a cluster whose nodes are all gone disappears. */
function syncClusterList(state: SimState): void {
  const names = new Set<string>();
  for (const node of state.nodes.values()) if (isElasticsearch(node)) names.add(node.cluster);
  for (const name of [...state.searchClusters.keys()]) {
    if (!names.has(name)) state.searchClusters.delete(name);
  }
  for (const name of names) {
    if (!state.searchClusters.has(name)) {
      state.searchClusters.set(name, { name, master: null, members: [], votingConfig: [], indices: [] });
    }
  }
}

/**
 * True once the rest of the cluster has noticed the node is gone (D085): deleted, moved to another
 * cluster, its process dead, or its VM dead for longer than the fault-detection timeouts.
 */
function noticedGone(state: SimState, cluster: SearchCluster, id: NodeId): boolean {
  const node = state.nodes.get(id);
  if (!node || !isElasticsearch(node) || node.cluster !== cluster.name) return true;
  if (isRunning(state, node)) return false;
  if (!node.up) return true;
  return node.downSince !== null && state.time - node.downSince >= SIM_CONFIG.search.faultDetectionSeconds;
}

function runCluster(state: SimState, rng: Rng, cluster: SearchCluster, dt: number): void {
  // A brand-new node bootstraps itself as a single-node cluster (no discovery settings).
  if (cluster.votingConfig.length === 0) {
    const first = searchNodesOf(state, cluster.name).find((node) => isRunning(state, node));
    if (!first) return;
    cluster.votingConfig = [first.id];
    cluster.members = [first.id];
    cluster.master = first.id;
  }
  if (cluster.master !== null && noticedGone(state, cluster, cluster.master)) cluster.master = null;
  const runningVoters = cluster.votingConfig.filter((id) => {
    const node = state.nodes.get(id);
    return (
      node !== undefined && isElasticsearch(node) && node.cluster === cluster.name && isRunning(state, node)
    );
  });
  const quorum = runningVoters.length * 2 > cluster.votingConfig.length;
  if (!quorum) {
    cluster.master = null;
    return;
  }
  if (cluster.master === null) cluster.master = runningVoters[rng.int(runningVoters.length)] ?? null;
  if (cluster.master === null) return;

  updateMembers(state, cluster);
  reconfigureVoting(state, cluster);
  for (const index of cluster.indices) allocate(state, cluster, index);
  rebalance(state, cluster);
  recover(state, cluster, dt);
}

/** The master removes the nodes noticed gone and accepts the running nodes that join. */
function updateMembers(state: SimState, cluster: SearchCluster): void {
  for (const id of [...cluster.members]) {
    if (id === cluster.master || !noticedGone(state, cluster, id)) continue;
    cluster.members = cluster.members.filter((member) => member !== id);
    const node = state.nodes.get(id);
    const keepsDisk = node !== undefined && isElasticsearch(node) && node.cluster === cluster.name;
    for (const index of cluster.indices) nodeLeft(state, index, id, keepsDisk);
  }
  for (const node of searchNodesOf(state, cluster.name)) {
    if (!cluster.members.includes(node.id) && isRunning(state, node)) cluster.members.push(node.id);
  }
}

/**
 * A node left (D087): its copies go. A started replica takes over each primary it held, at once.
 * Its missing replicas wait for it until `delayedUntil`. If it still exists in this cluster, its
 * copies stay on its disk, reusable when it comes back.
 */
function nodeLeft(state: SimState, index: SearchIndex, id: NodeId, keepsDisk: boolean): void {
  const copy = copyOn(index, id);
  if (!copy) return;
  index.copies = index.copies.filter((other) => other !== copy);
  // A relocation from or to it is cancelled.
  for (const other of index.copies) if (other.relocatingFrom === id) delete other.relocatingFrom;
  if (keepsDisk && copy.relocatingFrom === undefined) {
    index.staleCopies.push({ nodeId: id, bytes: index.bytes, inSync: copy.state === 'started' });
  }
  if (copy.relocatingFrom !== undefined) return;
  index.delayedUntil = state.time + SIM_CONFIG.search.delayedAllocationSeconds;
  if (copy.primary) promoteReplica(index);
}

/** Promote a started replica to primary, as the master does when a primary is lost. */
function promoteReplica(index: SearchIndex): void {
  const replica = index.copies.find(
    (copy) => !copy.primary && copy.state === 'started' && copy.relocatingFrom === undefined,
  );
  if (replica) replica.primary = true;
}

/**
 * Elasticsearch's voting configuration rules (D085): the master first, then the members already
 * voting, then the other members, then departed voters only as needed to keep at least 3 once it
 * has had 3 (`cluster.auto_shrink_voting_configuration`); always an odd size.
 */
function reconfigureVoting(state: SimState, cluster: SearchCluster): void {
  const master = cluster.master;
  if (master === null) return;
  const live = cluster.members;
  const departed = cluster.votingConfig.filter((id) => {
    const node = state.nodes.get(id);
    return !live.includes(id) && node !== undefined && isElasticsearch(node) && node.cluster === cluster.name;
  });
  const ordered = [
    master,
    ...cluster.votingConfig.filter((id) => id !== master && live.includes(id)),
    ...live.filter((id) => id !== master && !cluster.votingConfig.includes(id)),
    ...departed,
  ];
  const minimum = cluster.votingConfig.length >= 3 ? 3 : 1;
  const oddLive = live.length % 2 === 0 ? live.length - 1 : live.length;
  const size = Math.max(oddLive, minimum);
  const next = ordered.slice(0, size);
  if (next.length % 2 === 0) next.pop();
  cluster.votingConfig = next;
}

/** Bring an index's copies to what it needs: a started primary, then its replicas (D086, D087). */
function allocate(state: SimState, cluster: SearchCluster, index: SearchIndex): void {
  const isMember = (id: NodeId): boolean => {
    const node = state.nodes.get(id);
    return cluster.members.includes(id) && node !== undefined && isRunning(state, node);
  };
  index.staleCopies = index.staleCopies.filter((stale) => {
    const node = state.nodes.get(stale.nodeId);
    return node !== undefined && isElasticsearch(node) && node.cluster === cluster.name;
  });

  if (!index.copies.some((copy) => copy.primary && copy.state === 'started')) {
    promoteReplica(index);
    if (!index.copies.some((copy) => copy.primary)) restorePrimary(state, cluster, index, isMember);
  }
  const primary = index.copies.find((copy) => copy.primary && copy.state === 'started');
  if (primary) {
    const placed = (): ShardCopyLike[] =>
      index.copies.filter((copy) => !copy.primary && copy.relocatingFrom === undefined);
    while (placed().length < index.replicas) {
      const back = index.staleCopies.find((stale) => isMember(stale.nodeId) && !copyOn(index, stale.nodeId));
      if (back) {
        // Its own copy, back in time: it only catches up on what it missed.
        index.copies.push({
          nodeId: back.nodeId,
          primary: false,
          state: 'initializing',
          recoveredBytes: back.bytes,
        });
        continue;
      }
      if (state.time < index.delayedUntil) break;
      const target = leastLoadedNode(state, cluster, index);
      if (target === null) break;
      index.copies.push({ nodeId: target, primary: false, state: 'initializing', recoveredBytes: 0 });
    }
    // Fewer replicas wanted: drop the extra ones, the least advanced first.
    while (placed().length > index.replicas) {
      const extra = [...placed()].sort((a, b) => stateRank(a) - stateRank(b))[0];
      index.copies = index.copies.filter((copy) => copy !== extra && copy.relocatingFrom !== extra?.nodeId);
    }
  }
  // Leftover copies on members that came back are deleted (no longer needed).
  index.staleCopies = index.staleCopies.filter((stale) => !isMember(stale.nodeId));
}

type ShardCopyLike = SearchIndex['copies'][number];
const stateRank = (copy: ShardCopyLike): number => (copy.state === 'initializing' ? 0 : 1);

/**
 * The index has no copy left to promote (red, D087). A node holding an in-sync copy on its disk
 * that is back becomes the primary again. If no such node exists any more, the data is gone: the
 * index starts again empty.
 */
function restorePrimary(
  state: SimState,
  cluster: SearchCluster,
  index: SearchIndex,
  isMember: (id: NodeId) => boolean,
): void {
  const back = index.staleCopies.find((stale) => stale.inSync && isMember(stale.nodeId));
  if (back) {
    index.copies.push({ nodeId: back.nodeId, primary: true, state: 'started', recoveredBytes: back.bytes });
    index.staleCopies = index.staleCopies.filter((stale) => stale !== back);
    return;
  }
  if (index.staleCopies.some((stale) => stale.inSync)) return; // red: waiting for that node
  const target = leastLoadedNode(state, cluster, index);
  if (target === null) return;
  index.bytes = 0;
  index.staleCopies = [];
  index.copies.push({ nodeId: target, primary: true, state: 'started', recoveredBytes: 0 });
}

/**
 * Rebalancing (D086): while nothing else is being copied, move one copy from the node holding the
 * most to the one holding the fewest, when they differ by two or more. The new copy is built by
 * recovery, then replaces the old one.
 */
function rebalance(state: SimState, cluster: SearchCluster): void {
  if (cluster.indices.some((index) => index.copies.some((copy) => copy.state === 'initializing'))) return;
  const counts = new Map<NodeId, number>();
  for (const id of cluster.members) {
    const node = state.nodes.get(id);
    if (node && isRunning(state, node)) counts.set(id, 0);
  }
  for (const index of cluster.indices) {
    for (const copy of index.copies)
      if (counts.has(copy.nodeId)) counts.set(copy.nodeId, (counts.get(copy.nodeId) ?? 0) + 1);
  }
  if (counts.size < 2) return;
  const sorted = [...counts].sort((a, b) => a[1] - b[1]);
  const [low, lowCount] = sorted[0] ?? [];
  const [high, highCount] = sorted[sorted.length - 1] ?? [];
  if (low === undefined || high === undefined || lowCount === undefined || highCount === undefined) return;
  if (highCount - lowCount < 2) return;
  // Prefer moving a replica: a primary would need a handoff.
  const candidates = cluster.indices.filter((index) => copyOn(index, high) && !copyOn(index, low));
  const index = candidates.find((candidate) => copyOn(candidate, high)?.primary === false) ?? candidates[0];
  if (!index) return;
  index.copies.push({
    nodeId: low,
    primary: false,
    state: 'initializing',
    recoveredBytes: 0,
    relocatingFrom: high,
  });
}

/** Initializing copies copy from their primary; a finished relocation replaces its source. */
function recover(state: SimState, cluster: SearchCluster, dt: number): void {
  for (const index of cluster.indices) {
    const primary = index.copies.find((copy) => copy.primary && copy.state === 'started');
    const source = primary ? state.nodes.get(primary.nodeId) : undefined;
    if (!primary || !source || !isRunning(state, source)) continue;
    for (const copy of index.copies) {
      if (copy.state !== 'initializing') continue;
      const target = state.nodes.get(copy.nodeId);
      if (!target || !isRunning(state, target)) continue;
      copy.recoveredBytes += SIM_CONFIG.search.recoveryBytesPerSecond * dt;
      if (copy.recoveredBytes < index.bytes) {
        streamRecovery(state, source.id, copy.nodeId);
        continue;
      }
      copy.recoveredBytes = index.bytes;
      copy.state = 'started';
      if (copy.relocatingFrom !== undefined) {
        const replaced = copyOn(index, copy.relocatingFrom);
        delete copy.relocatingFrom;
        if (replaced) {
          copy.primary = replaced.primary;
          index.copies = index.copies.filter((other) => other !== replaced);
        }
      }
    }
  }
}

/** A shape of the cluster that changes when anything shown about it changes. */
function clusterSignature(cluster: SearchCluster): string {
  const copies = cluster.indices
    .map(
      (index) =>
        `${index.name}:${index.replicas}:${index.copies.map((c) => `${c.nodeId}${c.primary ? 'P' : 'R'}${c.state[0]}`).join(',')}`,
    )
    .join(';');
  return `${cluster.master}|${cluster.members.join(',')}|${cluster.votingConfig.join(',')}|${copies}`;
}

function markClusterChanged(state: SimState, cluster: SearchCluster): void {
  for (const node of searchNodesOf(state, cluster.name)) markChanged(state, node);
  markChanged(state);
}

// --- Messages inside the cluster (D088) ---

/** True if the last packet of this kind on this line is still within the spacing (D080). */
function lastOnLine(
  state: SimState,
  kind: SearchStreamPacket['kind'],
  from: NodeId,
  to: NodeId,
): SearchStreamPacket | undefined {
  for (let i = state.searchPackets.length - 1; i >= 0; i--) {
    const packet = state.searchPackets[i];
    if (packet?.kind === kind && packet.from === from && packet.to === to) return packet;
  }
  return undefined;
}

function sendStream(
  state: SimState,
  kind: SearchStreamPacket['kind'],
  from: NodeId,
  to: NodeId,
): SearchStreamPacket {
  const packet: SearchStreamPacket = { id: state.ids.nextSearchPacket++, kind, from, to, progress: 0 };
  state.searchPackets.push(packet);
  return packet;
}

function streamRecovery(state: SimState, from: NodeId, to: NodeId): void {
  const last = lastOnLine(state, 'recovery', from, to);
  if (!last || last.progress >= SIM_CONFIG.replication.minPacketSpacing)
    sendStream(state, 'recovery', from, to);
}

/**
 * An indexed write served by its primary (D088): it's sent to every other copy of the shard in
 * parallel, and its response waits for their acknowledgements. A write close behind the previous
 * one rides the same packet (D080). A copy on a node that doesn't answer fails: the primary has the
 * master drop it from the in-sync copies, and doesn't wait for it.
 */
export function replicateIndexWrite(state: SimState, primary: SimNode, packet: Packet): void {
  if (!isElasticsearch(primary) || packet.searchIndex === undefined) return;
  const cluster = state.searchClusters.get(primary.cluster);
  const index = cluster ? findIndex(cluster, packet.searchIndex) : undefined;
  if (!cluster || !index) return;
  const waiting: number[] = [];
  // The slowest replica's network sets the wait: none for one on the primary's VM (D150).
  let network = 0;
  for (const copy of [...index.copies]) {
    if (copy.nodeId === primary.id) continue;
    const replica = state.nodes.get(copy.nodeId);
    if (!replica || !isRunning(state, replica)) {
      index.copies = index.copies.filter((other) => other !== copy);
      markClusterChanged(state, cluster);
      continue;
    }
    chargeCpu(state, copy.nodeId, SIM_CONFIG.resources.cpuSeconds.searchIndex);
    allocateHeap(state, replica, SIM_CONFIG.resources.heapAllocationMb.searchIndex);
    network = Math.max(network, hopNetworkSeconds(state, primary.id, copy.nodeId));
    const last = lastOnLine(state, 'replicate', primary.id, copy.nodeId);
    const ride = last && last.progress < SIM_CONFIG.replication.minPacketSpacing ? last : undefined;
    waiting.push((ride ?? sendStream(state, 'replicate', primary.id, copy.nodeId)).id);
  }
  if (waiting.length > 0) {
    packet.waitingFor = waiting;
    // Its response waits for the replicas, which index it in parallel (D101): a round trip and
    // their indexing.
    packet.latency = (packet.latency ?? 0) + 2 * network + SIM_CONFIG.resources.cpuSeconds.searchIndex;
  }
}

/**
 * Move the cluster's messages: a write reaching a running replica turns into its acknowledgement;
 * an acknowledgement or a recovery chunk ends on arrival. A message to or from a node that
 * disappeared or stopped is lost (the writes waiting on it go on).
 */
export function advanceSearchPackets(state: SimState, dt: number): void {
  const step = dt / SIM_CONFIG.hopSeconds;
  const survivors: SearchStreamPacket[] = [];
  for (const packet of state.searchPackets) {
    packet.progress += step;
    const to = state.nodes.get(packet.to);
    if (!state.nodes.has(packet.from) || !to || !isRunning(state, to)) continue;
    if (packet.progress < 1) {
      survivors.push(packet);
      continue;
    }
    if (packet.kind === 'replicate') {
      packet.kind = 'ack';
      [packet.from, packet.to] = [packet.to, packet.from];
      packet.progress -= 1;
      survivors.push(packet);
    }
  }
  state.searchPackets = survivors;
}

/** Ids of the replicate packets whose acknowledgement hasn't arrived yet. */
export function pendingAcks(state: SimState): Set<number> {
  return new Set(state.searchPackets.filter((p) => p.kind !== 'recovery').map((p) => p.id));
}
