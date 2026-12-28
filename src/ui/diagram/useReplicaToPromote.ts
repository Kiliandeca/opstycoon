import { useSyncExternalStore } from 'react';
import {
  canPromote,
  databaseClusterStatus,
  isSql,
  type NodeId,
  type ReadonlySimNode,
  type ReadonlySimState,
} from '../../sim';
import { useSimulation } from '../simulation/hooks';

/** The first of these that can take over from a dead primary, or null. */
function replicaToPromote(state: ReadonlySimState, ids: readonly NodeId[]): NodeId | null {
  for (const id of ids) {
    const node = state.nodes.get(id);
    if (!node || !isSql(node) || !canPromote(state, id).ok) continue;
    if (databaseClusterStatus(state, node.cluster).status === 'noPrimary') return id;
  }
  return null;
}

/**
 * The replica to promote among these, live: it depends on another node, the primary, and the
 * replica's own node isn't redrawn when that one dies.
 */
export function useReplicaToPromote(nodes: readonly ReadonlySimNode[]): NodeId | null {
  const simulation = useSimulation();
  const ids = nodes.map((node) => node.id);
  return useSyncExternalStore(simulation.subscribe, () => replicaToPromote(simulation.getState(), ids));
}
