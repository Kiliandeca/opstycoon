import { cx } from '../classNames';
import { GAME_SPEEDS, type GameSpeed } from '../simulation/gameLoop';
import { useGameSpeed } from '../simulation/hooks';
import styles from './SpeedControls.module.css';

const speedLabel = (speed: GameSpeed) => (speed === 0 ? 'Pause' : `${speed}×`);

/** Game speed, at the right end of the bottom bar (D139). */
export function SpeedControls() {
  const [speed, setSpeed] = useGameSpeed();
  return (
    <div className={styles.bar} role="group" aria-label="Game speed">
      {GAME_SPEEDS.map((option) => (
        <button
          key={option}
          type="button"
          className={cx(styles.button, option === speed && styles.active)}
          aria-pressed={option === speed}
          onClick={() => setSpeed(option)}
        >
          {speedLabel(option)}
        </button>
      ))}
    </div>
  );
}
