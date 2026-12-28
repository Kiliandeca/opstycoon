import { cx } from '../classNames';
import {
  setMenuBackground,
  setWireStyle,
  useMenuBackground,
  useWireStyle,
  type WireStyle,
} from '../displaySettings';
import styles from './DisplaySettings.module.css';

const WIRE_STYLES: readonly { style: WireStyle; label: string }[] = [
  { style: 'straight', label: 'Straight' },
  { style: 'curved', label: 'Curved' },
];

/** Display preferences, kept per browser: the wire style (D078) and the main menu's live game (D205). A page of the Settings menu (D139). */
export function DisplaySettings() {
  const current = useWireStyle();
  const background = useMenuBackground();
  return (
    <section className={styles.section}>
      <h2 className={styles.heading}>Wires</h2>
      <div className={styles.group} role="group" aria-label="Wires">
        {WIRE_STYLES.map((option) => (
          <button
            key={option.style}
            type="button"
            className={cx(styles.button, option.style === current && styles.active)}
            aria-pressed={option.style === current}
            onClick={() => setWireStyle(option.style)}
          >
            {option.label}
          </button>
        ))}
      </div>
      <h2 className={styles.heading}>Game behind the main menu</h2>
      <div className={styles.group} role="group" aria-label="Game behind the main menu">
        {[true, false].map((on) => (
          <button
            key={String(on)}
            type="button"
            className={cx(styles.button, on === background && styles.active)}
            aria-pressed={on === background}
            onClick={() => setMenuBackground(on)}
          >
            {on ? 'On' : 'Off'}
          </button>
        ))}
      </div>
    </section>
  );
}
