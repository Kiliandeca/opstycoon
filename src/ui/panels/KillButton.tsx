import type { Command } from '../../sim';
import { useDebugActions } from '../displaySettings';
import { useSimulation } from '../simulation/hooks';
import styles from './Inspector.module.css';

/**
 * Crashes a component or a VM, to see what a failure does. A debug aid (D187), not in production
 * builds: the player stops things on purpose with Stop.
 */
export function KillButton({ command }: { readonly command: Command }) {
  const simulation = useSimulation();
  const debug = useDebugActions();
  if (!debug) return null;
  return (
    <button
      type="button"
      className={styles.debugButton}
      title="Crash it, as a failure would"
      onClick={() => simulation.dispatch(command)}
    >
      Kill (debug)
    </button>
  );
}
