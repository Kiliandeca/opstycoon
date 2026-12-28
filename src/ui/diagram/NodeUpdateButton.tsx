import { canDeploy, isSql, searchNodeRole, type ReadonlySimNode, type ReadonlySimState } from '../../sim';
import { pendingVersion, updateEffect } from '../presenters/releasePresenter';
import { useSimulation } from '../simulation/hooks';
import { ActionButton } from './ActionButton';
import { useReplicaToPromote } from './useReplicaToPromote';

interface Props {
  /** One component, or every member of a stack. */
  readonly nodes: readonly ReadonlySimNode[];
}

/**
 * Small Update button on a component that is behind its latest release (D186, D203), so the
 * player needn't open its card. On a stack, each click updates one more member, so the others keep
 * serving. Nothing when no server can be updated right now.
 */
export function NodeUpdateButton({ nodes }: Props) {
  const simulation = useSimulation();
  const state = simulation.getState();
  // Its primary is down: the Promote button takes its place (D202).
  const promotable = useReplicaToPromote(nodes) !== null;
  const waiting = nodes.filter((node) => canDeploy(state, node.id).ok);
  const next = waiting.find((node) => !leads(state, node)) ?? waiting[0];
  const version = next && pendingVersion(state, next);
  if (promotable || !next || !version) return null;
  const stack = nodes.length > 1;
  return (
    <ActionButton
      command={{ type: 'deployRelease', nodeId: next.id }}
      title={
        stack
          ? `Update ${next.label} to ${version}: one server per click, ${waiting.length} to update`
          : `Update to ${version}. ${updateEffect(state, next)}`
      }
    >
      {stack ? `Update (${waiting.length})` : 'Update'}
    </ActionButton>
  );
}

/** A cluster's primary or elected master is updated last, as the real software asks. */
function leads(state: ReadonlySimState, node: ReadonlySimNode): boolean {
  if (isSql(node)) return node.role === 'primary';
  return node.type === 'elasticsearch' && (searchNodeRole(state, node.id)?.master ?? false);
}
