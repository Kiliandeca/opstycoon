import { useEffect, useReducer, type CSSProperties, type MouseEvent } from 'react';
import type { NodeId, VmId } from '../../sim';
import { cx } from '../classNames';
import { useSimulation } from '../simulation/hooks';
import { restartCommand, type RestartTarget } from '../simulation/restart';
import {
  autoRebootSeconds,
  bootProgressOf,
  movePhaseOf,
  startProgressOf,
} from '../presenters/startPresenter';
import styles from './RestartButton.module.css';

interface Props {
  readonly target: RestartTarget;
  readonly label: string;
  readonly title?: string;
  /** Stopped by the player (D187): not in the color of a failure. */
  readonly calm?: boolean;
}

/**
 * Large Restart button centered over a crashed node, or Reboot over a down VM (D095, D116).
 * Clicking it restarts at once: the node then shows its start, the VM its boot. With Auto reboot
 * (D167), a down VM's counts down to its own reboot, and a click doesn't wait for it.
 */
export function RestartButton({ target, label, title, calm = false }: Props) {
  const simulation = useSimulation();
  const isVm = target.kind === 'vm';
  useTicking(isVm);
  const seconds = isVm ? autoRebootSeconds(simulation.getState().vms.get(target.id)) : null;
  const onClick = (event: MouseEvent) => {
    // Restarting must not also select the node or reach the double-click toggle.
    event.stopPropagation();
    simulation.dispatch(restartCommand(target));
  };
  return (
    <div className={styles.overlay}>
      <button
        type="button"
        className={cx(styles.button, calm && styles.calm, 'nodrag', 'nopan')}
        onClick={onClick}
        onDoubleClick={(event) => event.stopPropagation()}
        title={seconds === null ? title : 'It reboots on its own; click to reboot it now'}
      >
        <span className={styles.label}>{seconds === null ? label : `Auto reboot ${seconds}s`}</span>
      </button>
    </div>
  );
}

/**
 * The same button while a component starts (D111): one bar over the whole sequence, a move's
 * stop, an install and the start (D155 to D157), its text naming the phase ("Stopping",
 * "Installing", "Starting"), or "Restarting" after the OOM killer. It only shows progress: nothing
 * to click. `compact`: small, inside a component's row in the infrastructure view (D191).
 */
export function StartingButton({ nodeId, compact = false }: { nodeId: NodeId; compact?: boolean }) {
  const simulation = useSimulation();
  const state = simulation.getState();
  const node = state.nodes.get(nodeId);
  const host = node?.vmId ? state.vms.get(node.vmId) : null;
  useTicking(node !== undefined && (node.starting !== undefined || movePhaseOf(node) !== null));
  // Waiting to be launched again after the OOM killer (D114): the node shows OOM killed meanwhile.
  const progress = node && startProgressOf(node, host);
  if (!progress) return null;
  return (
    <Progress
      label={progress.label}
      remaining={progress.remaining}
      total={progress.total}
      compact={compact}
    />
  );
}

/**
 * The same button while a VM stops before a resize (D123), then boots (D116): one bar over both,
 * its text naming the phase (D160).
 */
export function BootingButton({ vmId }: { vmId: VmId }) {
  const simulation = useSimulation();
  const vm = simulation.getState().vms.get(vmId);
  useTicking(vm?.stopping !== undefined || vm?.booting !== undefined);
  const progress = vm && bootProgressOf(vm);
  if (!progress) return null;
  return <Progress label={progress.label} remaining={progress.remaining} total={progress.total} />;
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
function Progress({
  label,
  remaining,
  total,
  compact = false,
}: {
  label: string;
  remaining: number | null;
  total: number;
  compact?: boolean;
}) {
  const fraction = Math.min(1, remaining === null ? 0 : Math.max(0, 1 - remaining / total));
  const style = { transform: `scaleX(${fraction})` } as CSSProperties;
  const bar = (
    <div
      className={cx(styles.button, styles.progress, compact && styles.compact)}
      role="status"
      aria-live="polite"
    >
      <span className={styles.fill} style={style} />
      <span className={styles.label}>
        {label}
        {remaining !== null && ` ${Math.max(1, Math.ceil(remaining))}s`}
      </span>
    </div>
  );
  return compact ? bar : <div className={styles.overlay}>{bar}</div>;
}
