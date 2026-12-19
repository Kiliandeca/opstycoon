import { FpsCounter } from './FpsCounter';
import styles from './ControlBar.module.css';
import { SettingsMenu } from './SettingsMenu';

/**
 * Top bar: the title, then at the right the frame rate (D137) and one Settings menu (D139). The
 * views are tabs of their own (D138); the game speed is in the bottom bar (D139).
 */
export function ControlBar() {
  return (
    <header className={styles.bar}>
      <h1 className={styles.title}>Ops Tycoon</h1>
      <span className={styles.spacer} />
      <FpsCounter />
      <SettingsMenu />
    </header>
  );
}
