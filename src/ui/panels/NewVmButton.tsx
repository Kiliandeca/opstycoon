import { useSimulation } from '../simulation/hooks';
import styles from './Palette.module.css';

/** In the infrastructure view, where the palette would be: create an empty VM (D038). */
export function NewVmButton() {
  const simulation = useSimulation();
  return (
    <ul className={styles.palette} aria-label="Infrastructure">
      <li
        className={styles.tile}
        style={{ cursor: 'pointer' }}
        title="Create an empty VM, ready to receive components"
      >
        <button
          type="button"
          className={styles.tileButton}
          onClick={() => simulation.dispatch({ type: 'createVm' })}
        >
          <span className={styles.tag}>VM</span>
          <span className={styles.name}>+ New VM</span>
        </button>
      </li>
    </ul>
  );
}
