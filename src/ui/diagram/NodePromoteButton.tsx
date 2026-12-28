import type { ReadonlySimNode } from '../../sim';
import { useSimulation } from '../simulation/hooks';
import { ActionButton } from './ActionButton';
import { useReplicaToPromote } from './useReplicaToPromote';

interface Props {
  /** One database, or every member of a collapsed cluster. */
  readonly nodes: readonly ReadonlySimNode[];
}

/**
 * Small Promote button on a SQL replica whose cluster has no running primary (D202), so the player
 * can fail over without opening its card. With a healthy primary, Promote stays in the card.
 */
export function NodePromoteButton({ nodes }: Props) {
  const simulation = useSimulation();
  const nextId = useReplicaToPromote(nodes);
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
