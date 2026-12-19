import { clusterMembers } from '../clusters';
import { SIM_CONFIG } from '../config';
import { chargeCpu } from '../resources';
import { isRunning } from '../vms';
import type { NodeId, ReplicationPacket, SimNode, SimState } from '../types';

/**
 * Replication packets (D079): each write a SQL primary serves streams one change record to every
 * running replica of its cluster (at most one packet per `minPacketSpacing` of the line, D080), like Postgres WAL records pushed by the walsender or MySQL
 * binlog events sent by the binlog dump thread. Reads produce none. Async replication: nothing
 * waits for them and nothing comes back; they only show the stream. A replica that is down gets
 * nothing (its connection is gone); there is no lag or catch-up yet (I-127).
 */
export function streamWrite(state: SimState, primary: SimNode): void {
  if (primary.type !== 'postgres' && primary.type !== 'mysql') return;
  if (primary.role !== 'primary') return;
  for (const replica of clusterMembers(state, primary.cluster)) {
    if (replica.id === primary.id || replica.role !== 'replica' || !isRunning(state, replica)) continue;
    countStream(state, replica.id);
    chargeCpu(state, replica.id, SIM_CONFIG.resources.cpuSeconds.sqlReplicaApply);
    if (!tooClose(state, primary.id, replica.id)) {
      state.replicationPackets.push({ from: primary.id, to: replica.id, progress: 0 });
    }
  }
}

/**
 * Move replication packets along their replication line; they take one hop, like a request. A
 * packet whose replica died, was deleted or left the cluster on the way is dropped: it's lost
 * with the connection, not a failed request.
 */
export function advanceReplication(state: SimState, dt: number): void {
  const step = dt / SIM_CONFIG.hopSeconds;
  const survivors: ReplicationPacket[] = [];
  for (const packet of state.replicationPackets) {
    packet.progress += step;
    const replica = state.nodes.get(packet.to);
    const lost = !state.nodes.has(packet.from) || !replica || !isRunning(state, replica);
    if (packet.progress < 1 && !lost) survivors.push(packet);
  }
  state.replicationPackets = survivors;
}

/**
 * True if the last packet sent on this line is still within `minPacketSpacing` of the start
 * (D080): the new write rides with it instead of drawing a dot on top of it.
 */
function tooClose(state: SimState, from: NodeId, to: NodeId): boolean {
  for (let i = state.replicationPackets.length - 1; i >= 0; i--) {
    const packet = state.replicationPackets[i];
    if (packet?.from === from && packet.to === to) {
      return packet.progress < SIM_CONFIG.replication.minPacketSpacing;
    }
  }
  return false;
}

/** Count a record streamed to this replica, for its line's rate (D079, like D062). */
function countStream(state: SimState, replicaId: NodeId): void {
  state.replicationCounters.set(replicaId, (state.replicationCounters.get(replicaId) ?? 0) + 1);
}
