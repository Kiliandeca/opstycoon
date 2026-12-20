import type { NodeId, ReadonlySimState, VmId } from '../../sim';
import { cpuPressure } from '../presenters/cpuPressurePresenter';
import styles from './Inspector.module.css';

/**
 * A component under CPU pressure (D152): what it gets against what it wants, the full VM that
 * causes it, and a way to open that VM. Nothing when it gets what it wants.
 */
export function CpuPressureNotice({
  state,
  nodeId,
  onOpenVm,
}: {
  state: ReadonlySimState;
  nodeId: NodeId;
  onOpenVm?: (vmId: VmId) => void;
}) {
  const pressure = cpuPressure(state, nodeId);
  if (!pressure) return null;
  return (
    <div className={styles.notice} role="status">
      <p className={styles.noticeText}>{pressure.text}</p>
      {onOpenVm && (
        <button type="button" className={styles.button} onClick={() => onOpenVm(pressure.vmId)}>
          Open {pressure.vmName}
        </button>
      )}
    </div>
  );
}
