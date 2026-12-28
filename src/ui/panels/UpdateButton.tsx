import { canDeploy, type ReadonlySimNode } from '../../sim';
import { pendingVersion, updateEffect } from '../presenters/releasePresenter';
import { useSimulation } from '../simulation/hooks';

interface Props {
  readonly className?: string;
  readonly node: ReadonlySimNode;
}

/** Updates a component to its latest release (D185, D186, D203); nothing when it already runs it. */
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
      title={check.ok ? updateEffect(simulation.getState(), node) : check.error}
      onClick={() => simulation.dispatch({ type: 'deployRelease', nodeId: node.id })}
    >
      Update to {version}
    </button>
  );
}
