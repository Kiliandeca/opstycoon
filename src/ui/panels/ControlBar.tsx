import { emptyScenario, starterScenario } from '../../sim';
import type { WorldView } from '../App';
import { cx } from '../classNames';
import { GAME_SPEEDS, type GameSpeed } from '../simulation/gameLoop';
import { useGameSpeed, useSimulation } from '../simulation/hooks';
import styles from './ControlBar.module.css';
import { DisplayMenu } from './DisplayMenu';
import { SaveMenus } from './SaveMenus';

const speedLabel = (speed: GameSpeed) => (speed === 0 ? 'Pause' : `${speed}×`);

/** Top bar: view toggle (D033), game speed, world reset, display settings (D078), export and import (D028). Traffic comes from each website's users (D019). */
interface Props {
  readonly view: WorldView;
  readonly onViewChange: (view: WorldView) => void;
}

const VIEWS: readonly { view: WorldView; label: string; title: string }[] = [
  { view: 'logical', label: 'Logical', title: 'Components and wires: build and wire here' },
  { view: 'infrastructure', label: 'Infrastructure', title: 'VMs and what runs on each' },
];

export function ControlBar({ view, onViewChange }: Props) {
  const simulation = useSimulation();
  const [speed, setSpeed] = useGameSpeed();

  return (
    <header className={styles.bar}>
      <h1 className={styles.title}>Ops Tycoon</h1>

      <div className={styles.group} role="group" aria-label="View">
        {VIEWS.map((option) => (
          <button
            key={option.view}
            type="button"
            className={cx(styles.button, option.view === view && styles.active)}
            aria-pressed={option.view === view}
            title={option.title}
            onClick={() => onViewChange(option.view)}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className={styles.group} role="group" aria-label="Game speed">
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

      <div className={styles.group}>
        <button
          type="button"
          className={styles.button}
          onClick={() => simulation.dispatch({ type: 'loadScenario', scenario: starterScenario })}
        >
          Reset
        </button>
        <button
          type="button"
          className={styles.button}
          onClick={() => simulation.dispatch({ type: 'loadScenario', scenario: emptyScenario })}
        >
          Clear
        </button>
      </div>

      <DisplayMenu />
      <SaveMenus />
    </header>
  );
}
