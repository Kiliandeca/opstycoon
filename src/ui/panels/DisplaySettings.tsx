import { cx } from '../classNames';
import { setWireStyle, useWireStyle, type WireStyle } from '../displaySettings';
import styles from './DisplaySettings.module.css';

const WIRE_STYLES: readonly { style: WireStyle; label: string }[] = [
  { style: 'straight', label: 'Straight' },
  { style: 'curved', label: 'Curved' },
];

/** Display preferences, kept per browser: the wire style (D078). A page of the Settings menu (D139). */
export function DisplaySettings() {
  const current = useWireStyle();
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
    </section>
  );
}
