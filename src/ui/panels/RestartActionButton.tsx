import { useSimulation } from '../simulation/hooks';
import { restartCommand, type RestartTarget } from '../simulation/restart';

interface Props {
  readonly className?: string;
  readonly target: RestartTarget;
  readonly label: string;
  readonly title?: string;
}

/** A card's Restart or Reboot button: the same restart as the one on the node (D116). */
export function RestartActionButton({ className, target, label, title }: Props) {
  const simulation = useSimulation();
  return (
    <button
      type="button"
      className={className}
      title={title}
      onClick={() => simulation.dispatch(restartCommand(target))}
    >
      {label}
    </button>
  );
}
