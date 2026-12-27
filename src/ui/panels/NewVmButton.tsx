import { SIM_CONFIG } from '../../sim';
import { costText, newVmRefusal } from '../presenters/moneyPresenter';
import { useSimState, useSimulation } from '../simulation/hooks';
import styles from './Palette.module.css';

/** In the infrastructure view, where the palette would be: create an empty VM (D038). */
export function NewVmButton() {
  const simulation = useSimulation();
  const refusal = newVmRefusal(useSimState());
  const cost = costText(SIM_CONFIG.resources.defaultVmSize);
  return (
    <ul className={styles.palette} aria-label="Infrastructure">
      <li
        className={styles.tile}
        style={refusal ? { cursor: 'not-allowed', opacity: 0.45 } : { cursor: 'pointer' }}
        title={refusal ?? `Create an empty VM, ready to receive components. It costs ${cost}`}
      >
        <button
          type="button"
          className={styles.tileButton}
          disabled={refusal !== null}
          onClick={() => simulation.dispatch({ type: 'createVm' })}
        >
          <span className={styles.tag}>VM</span>
          <span className={styles.name}>+ New VM</span>
        </button>
      </li>
    </ul>
  );
}
