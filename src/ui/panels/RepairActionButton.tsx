import { useRepair } from '../simulation/hooks';
import type { RepairTarget } from '../simulation/repairs';

interface Props {
  readonly className?: string;
  readonly target: RepairTarget;
  readonly label: string;
  readonly title?: string;
}

/** A card's Repair button: starts the same 5 s repair as the one on the node (D095). */
export function RepairActionButton({ className, target, label, title }: Props) {
  const repair = useRepair(target);
  return (
    <button
      type="button"
      className={className}
      title={repair.repairing ? undefined : title}
      aria-disabled={repair.repairing}
      onClick={repair.start}
    >
      {repair.repairing ? `Repairing ${repair.secondsLeft}s` : label}
    </button>
  );
}
