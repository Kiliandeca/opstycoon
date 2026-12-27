import { canDeploy, type ReadonlySimNode } from '../../sim';
import { pendingVersion, updateEffect } from '../presenters/releasePresenter';
import { useSimulation } from '../simulation/hooks';
import { ActionButton } from './ActionButton';

interface Props {
  /** One app server, or every member of a stack. */
  readonly nodes: readonly ReadonlySimNode[];
}

/**
 * Small Update button on an app server that is behind its website's latest release (D186), so the
 * player needn't open its card. On a stack, each click updates one more member, so the others keep
 * serving. Nothing when no server can be updated right now.
 */
export function NodeUpdateButton({ nodes }: Props) {
  const simulation = useSimulation();
  const state = simulation.getState();
  const waiting = nodes.filter((node) => canDeploy(state, node.id).ok);
  const next = waiting[0];
  const version = next && pendingVersion(state, next);
  if (!next || !version) return null;
  const stack = nodes.length > 1;
  return (
    <ActionButton
      command={{ type: 'deployRelease', nodeId: next.id }}
      title={
        stack
          ? `Update ${next.label} to ${version}: one server per click, ${waiting.length} to update`
          : `Update to ${version}. ${updateEffect(state)}`
      }
    >
      {stack ? `Update (${waiting.length})` : 'Update'}
    </ActionButton>
  );
}
