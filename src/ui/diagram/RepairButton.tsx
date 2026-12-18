import { useState, type CSSProperties, type MouseEvent } from 'react';
import { cx } from '../classNames';
import { REPAIR_DURATION_MS, type RepairTarget } from '../simulation/repairs';
import { useRepair } from '../simulation/hooks';
import styles from './RepairButton.module.css';

interface Props {
  readonly target: RepairTarget;
  readonly label: string;
  readonly title?: string;
}

/**
 * Large Repair button centered over a broken node or VM (D095). Clicking it starts a 5 s repair that
 * can't be cancelled: the button fills from left to right like a progress bar, with a countdown.
 */
export function RepairButton({ target, label, title }: Props) {
  const repair = useRepair(target);
  const onClick = (event: MouseEvent) => {
    // Repairing must not also select the node or reach the double-click toggle.
    event.stopPropagation();
    repair.start();
  };
  return (
    <div className={styles.overlay}>
      <button
        type="button"
        className={cx(styles.button, repair.repairing && styles.repairing, 'nodrag', 'nopan')}
        onClick={onClick}
        onDoubleClick={(event) => event.stopPropagation()}
        title={repair.repairing ? undefined : title}
        aria-live="polite"
      >
        {repair.repairing && <RepairFill elapsedMs={repair.elapsedMs} />}
        <span className={styles.label}>{repair.repairing ? `Repairing ${repair.secondsLeft}s` : label}</span>
      </button>
    </div>
  );
}

/**
 * The fill of a repair in progress: a CSS animation over the whole repair. A negative delay resumes it
 * where the repair is when it mounts (the node scrolled back into view, say). The delay is read only
 * once: changing it on a running animation would shift it again, and the bar would fill twice as fast.
 */
function RepairFill({ elapsedMs }: { elapsedMs: number }) {
  const [startDelayMs] = useState(elapsedMs);
  const style = {
    '--repair-duration': `${REPAIR_DURATION_MS}ms`,
    animationDelay: `-${startDelayMs}ms`,
  } as CSSProperties;
  return <span className={styles.fill} style={style} />;
}
