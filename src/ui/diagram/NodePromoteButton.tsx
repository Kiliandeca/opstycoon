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
import { ActionButton } from './ActionButton';

interface Props {
  /** One database, or every member of a collapsed cluster. */
  readonly nodes: readonly ReadonlySimNode[];
}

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
 * Small Promote button on a SQL replica whose cluster has no running primary (D202), so the player
 * can fail over without opening its card. With a healthy primary, Promote stays in the card.
 */
export function NodePromoteButton({ nodes }: Props) {
  const simulation = useSimulation();
  const ids = nodes.map((node) => node.id);
  // It depends on another node, the primary: the replica's own node isn't redrawn when that one dies.
  const nextId = useSyncExternalStore(simulation.subscribe, () =>
    replicaToPromote(simulation.getState(), ids),
  );
  const next = nextId === null ? undefined : simulation.getState().nodes.get(nextId);
  if (!next) return null;
  const role = next.type === 'mysql' ? 'source' : 'primary';
  return (
    <ActionButton
      command={{ type: 'promote', nodeId: next.id }}
      title={`The ${role} is down, so its queries fail: make ${next.label} the ${role}`}
    >
      Promote
    </ActionButton>
  );
}
