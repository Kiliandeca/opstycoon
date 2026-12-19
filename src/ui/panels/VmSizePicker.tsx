import { useState } from 'react';
import { VM_SIZES, vmSizeLabel, type VmId, type VmSizeId } from '../../sim';
import { cx } from '../classNames';
import { useSimulation } from '../simulation/hooks';
import styles from './VmSizePicker.module.css';

interface Props {
  readonly vmId: VmId;
  readonly size: VmSizeId;
}

/**
 * The VM's size as text, with a Change size button that opens one card per size (D121). A click
 * on another card resizes at once: a running or booting VM reboots with it (D118).
 */
export function VmSizePicker({ vmId, size }: Props) {
  const simulation = useSimulation();
  const [open, setOpen] = useState(false);

  return (
    <div>
      <div className={styles.current}>
        <span className={styles.value}>{vmSizeLabel(size)}</span>
        <button type="button" className={styles.button} onClick={() => setOpen(!open)}>
          {open ? 'Cancel' : 'Change size'}
        </button>
      </div>
      {open && (
        <div className={styles.grid} role="group" aria-label="VM sizes">
          {VM_SIZES.map((option) => {
            const current = option.id === size;
            return (
              <button
                key={option.id}
                type="button"
                className={cx(styles.card, current && styles.cardCurrent)}
                aria-pressed={current}
                onClick={() => {
                  if (current) return;
                  simulation.dispatch({ type: 'setVmSize', vmId, size: option.id });
                  setOpen(false);
                }}
              >
                <span className={styles.cpu}>{option.vcpus} vCPU</span>
                <span className={styles.memory}>
                  {option.memoryMb / 1024} GB{current ? ' · current' : ''}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
