import { useState } from 'react';
import { vmSizeLabel, type VmId, type VmSizeId } from '../../sim';
import { costText } from '../presenters/moneyPresenter';
import { presentVmSizes } from '../presenters/vmSizePresenter';
import { useSimState, useSimulation } from '../simulation/hooks';
import { VmSizeCards } from './VmSizeCards';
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
        <span className={styles.value}>
          {vmSizeLabel(size)} · {costText(size)}
        </span>
        <button type="button" className={styles.button} onClick={() => setOpen(!open)}>
          {open ? 'Cancel' : 'Change size'}
        </button>
      </div>
      {open && (
        <VmSizeCards
          groups={presentVmSizes(state, size)}
          onPick={(picked) => {
            simulation.dispatch({ type: 'setVmSize', vmId, size: picked });
            setOpen(false);
          }}
        />
      )}
      {open && <p className={styles.hint}>Unlock bigger sizes in the Tech tab.</p>}
    </div>
  );
}
