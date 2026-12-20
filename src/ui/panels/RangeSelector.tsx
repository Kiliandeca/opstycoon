import { cx } from '../classNames';
import { GRAPH_RANGES, rangeLabel, setGraphRange, useGraphRange } from '../graphRange';
import styles from './RangeSelector.module.css';

/** The usage graphs' range, at the top of each Metrics tab: one choice for every card (D146). */
export function RangeSelector() {
  const range = useGraphRange();
  return (
    <div className={styles.bar} role="group" aria-label="Graph range">
      {GRAPH_RANGES.map((option) => (
        <button
          key={option}
          type="button"
          className={cx(styles.button, option === range && styles.active)}
          aria-pressed={option === range}
          onClick={() => setGraphRange(option)}
        >
          {rangeLabel(option)}
        </button>
      ))}
    </div>
  );
}
