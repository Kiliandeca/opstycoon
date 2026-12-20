import { useState } from 'react';
import { vmSizeLabel, type VmId, type VmSizeId } from '../../sim';
import { cx } from '../classNames';
import { presentVmSizes } from '../presenters/vmSizePresenter';
import { useSimState, useSimulation } from '../simulation/hooks';
import styles from './VmSizePicker.module.css';

interface Props {
  readonly vmId: VmId;
  readonly size: VmSizeId;
}

/**
 * The VM's size as text, with a Change size button that opens one card per size (D121), grouped
 * by Azure family. A click on another card resizes at once: a running or booting VM reboots with
 * it (D118). Sizes not unlocked in the tech tree show greyed (D164).
 */
export function VmSizePicker({ vmId, size }: Props) {
  const simulation = useSimulation();
  const state = useSimState();
  const [open, setOpen] = useState(false);

  return (
    <div>
      <div className={styles.current}>
        <span className={styles.value}>{vmSizeLabel(size)}</span>
        <button type="button" className={styles.button} onClick={() => setOpen(!open)}>
          {open ? 'Cancel' : 'Change size'}
        </button>
      </div>
      {open &&
        presentVmSizes(state, size).map((group) => (
          <div key={group.family} className={styles.group}>
            <div className={styles.groupTitle}>{group.title}</div>
            <div className={styles.grid} role="group" aria-label={`${group.title} sizes`}>
              {group.options.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className={cx(
                    styles.card,
                    option.current && styles.cardCurrent,
                    option.locked && styles.cardLocked,
                  )}
                  aria-pressed={option.current}
                  disabled={option.locked}
                  title={option.locked ? `Unlock ${option.techName} in the Tech tab` : undefined}
                  onClick={() => {
                    if (option.current || option.locked) return;
                    simulation.dispatch({ type: 'setVmSize', vmId, size: option.id });
                    setOpen(false);
                  }}
                >
                  <span className={styles.cpu}>{option.vcpus} vCPU</span>
                  <span className={styles.memory}>
                    {option.memoryGb} GB
                    {option.current ? ' · current' : option.locked ? ' · locked' : ''}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ))}
      {open && <p className={styles.hint}>Unlock bigger sizes in the Tech tab.</p>}
    </div>
  );
}
