import { useEffect, useReducer, type CSSProperties, type MouseEvent } from 'react';
import type { NodeId, VmId } from '../../sim';
import { cx } from '../classNames';
import { useSimulation } from '../simulation/hooks';
import { restartCommand, type RestartTarget } from '../simulation/restart';
import styles from './RestartButton.module.css';

interface Props {
  readonly target: RestartTarget;
  readonly label: string;
  readonly title?: string;
}

/**
 * Large Restart button centered over a crashed node, or Reboot over a down VM (D095, D116).
 * Clicking it restarts at once: the node then shows its start, the VM its boot.
 */
export function RestartButton({ target, label, title }: Props) {
  const simulation = useSimulation();
  const onClick = (event: MouseEvent) => {
    // Restarting must not also select the node or reach the double-click toggle.
    event.stopPropagation();
    simulation.dispatch(restartCommand(target));
  };
  return (
    <div className={styles.overlay}>
      <button
        type="button"
        className={cx(styles.button, 'nodrag', 'nopan')}
        onClick={onClick}
        onDoubleClick={(event) => event.stopPropagation()}
        title={title}
      >
        <span className={styles.label}>{label}</span>
      </button>
    </div>
  );
}

/**
 * The same button while a component starts (D111): "Starting" for a new, restarted or rebooted
 * component, "Restarting" after the OOM killer. It only shows progress: nothing to click.
 */
export function StartingButton({ nodeId }: { nodeId: NodeId }) {
  const simulation = useSimulation();
  const starting = simulation.getState().nodes.get(nodeId)?.starting;
  useTicking(starting !== undefined);
  // Waiting to be launched again after the OOM killer (D114): the node shows OOM killed meanwhile.
  if (!starting || (starting.waiting ?? 0) > 0) return null;
  const verb = starting.kind === 'restart' ? 'Restarting' : 'Starting';
  return <Progress label={verb} remaining={starting.remaining} total={starting.total} />;
}

/** The same button while a VM stops before a resize (D123), then boots (D116). */
export function BootingButton({ vmId }: { vmId: VmId }) {
  const simulation = useSimulation();
  const vm = simulation.getState().vms.get(vmId);
  const phase = vm?.stopping ?? vm?.booting;
  useTicking(phase !== undefined);
  if (!phase) return null;
  return (
    <Progress label={vm?.stopping ? 'Stopping' : 'Booting'} remaining={phase.remaining} total={phase.total} />
  );
}

/** Re-render a few times a second while active: progress moves with the game, not with changes. */
function useTicking(active: boolean): void {
  const [, tick] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    if (!active) return;
    const interval = window.setInterval(tick, 250);
    return () => window.clearInterval(interval);
  }, [active]);
}

/**
 * A start or boot in progress: the button fills from left to right with a countdown (D095). Its
 * width follows the game time (D110), so it pauses with the game and speeds up at 2× and 4×.
 */
function Progress({ label, remaining, total }: { label: string; remaining: number; total: number }) {
  const fraction = Math.min(1, Math.max(0, 1 - remaining / total));
  const style = { transform: `scaleX(${fraction})` } as CSSProperties;
  return (
    <div className={styles.overlay}>
      <div className={cx(styles.button, styles.progress)} role="status" aria-live="polite">
        <span className={styles.fill} style={style} />
        <span className={styles.label}>
          {label} {Math.max(1, Math.ceil(remaining))}s
        </span>
      </div>
    </div>
  );
}
