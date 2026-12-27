import { canDeploy, type ReadonlySimNode } from '../../sim';
import { pendingVersion, updateEffect } from '../presenters/releasePresenter';
import { useSimulation } from '../simulation/hooks';

interface Props {
  readonly className?: string;
  readonly node: ReadonlySimNode;
}

/** Updates an app server to the latest release (D185, D186); nothing when it already runs it. */
export function UpdateButton({ className, node }: Props) {
  const simulation = useSimulation();
  const version = pendingVersion(simulation.getState(), node);
  if (version === null) return null;
  const check = canDeploy(simulation.getState(), node.id);
  return (
    <button
      type="button"
      className={className}
      disabled={!check.ok}
      title={check.ok ? updateEffect(simulation.getState()) : check.error}
      onClick={() => simulation.dispatch({ type: 'deployRelease', nodeId: node.id })}
    >
      Update to {version}
    </button>
  );
}
