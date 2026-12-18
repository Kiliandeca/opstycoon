import { cx } from '../classNames';
import { setWireStyle, useWireStyle, type WireStyle } from '../displaySettings';
import styles from './DisplayMenu.module.css';
import { Dropdown } from './Dropdown';

const WIRE_STYLES: readonly { style: WireStyle; label: string }[] = [
  { style: 'straight', label: 'Straight' },
  { style: 'curved', label: 'Curved' },
];

/** Top-bar menu of display preferences, kept per browser: the wire style (D078). */
export function DisplayMenu() {
  return <Dropdown label="Display">{() => <WireStyleChoice />}</Dropdown>;
}

function WireStyleChoice() {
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
