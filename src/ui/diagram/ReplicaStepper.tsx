import { useCallback, useState, type MouseEvent, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import { canAddReplica, replicaToRemove, type GroupId, type VmSizeId } from '../../sim';
import { cx } from '../classNames';
import { HostPicker } from '../panels/HostPicker';
import { pickerPosition } from '../panels/hostPickerPosition';
import { removeReplicaTitle, replicasText } from '../presenters/groupPresenter';
import { useOnWorldLoaded, useSimulation } from '../simulation/hooks';
import { arrangeClusterGroupOf } from './arrangeCluster';
import { freeSlot } from './groupLayout';
import styles from './ReplicaStepper.module.css';

interface Props {
  readonly groupId: GroupId;
}

const stop = (event: SyntheticEvent) => event.stopPropagation();

/**
 * "− 3 replicas +" on a group (D194, D196): − removes a member, + asks for a VM and adds one.
 * The picker opens in the page's body, so the diagram's zoom doesn't scale it.
 */
export function ReplicaStepper({ groupId }: Props) {
  const simulation = useSimulation();
  const state = simulation.getState();
  const [picking, setPicking] = useState<{ x: number; y: number } | null>(null);
  const cancel = useCallback(() => setPicking(null), []);
  useOnWorldLoaded(cancel);
  const group = state.groups.get(groupId);
  if (!group) return null;

  const add = canAddReplica(state, groupId);
  const removal = replicaToRemove(state, groupId);
  const click = (action: (event: MouseEvent) => void) => (event: MouseEvent) => {
    // Acting must not also select the group or expand it.
    event.stopPropagation();
    action(event);
  };
  const place = (host: string, size?: VmSizeId) => {
    simulation.dispatch({
      type: 'addReplica',
      groupId,
      host,
      size,
      position: freeSlot(state, group.members),
    });
    // A cluster group is laid out again, so its cluster lines show when expanded (D097).
    arrangeClusterGroupOf(simulation, groupId);
    setPicking(null);
  };

  return (
    <span className={cx(styles.stepper, 'nodrag', 'nopan')} onDoubleClick={stop}>
      <button
        type="button"
        className={styles.step}
        aria-label={`Remove a replica from ${group.name}`}
        title={removal.ok ? removeReplicaTitle(state, removal.nodeId) : removal.error}
        disabled={!removal.ok}
        onClick={click(() => simulation.dispatch({ type: 'removeReplica', groupId }))}
      >
        −
      </button>
      <span className={styles.count}>{replicasText(state, group)}</span>
      <button
        type="button"
        className={styles.step}
        aria-label={`Add a replica to ${group.name}`}
        title={add.ok ? 'Add a replica: pick its VM' : add.error}
        disabled={!add.ok}
        onClick={click((event) => setPicking({ x: event.clientX, y: event.clientY }))}
      >
        +
      </button>
      {picking &&
        createPortal(
          // React events cross the portal: keep them from the group underneath.
          <div
            className={styles.picker}
            style={pickerPosition(picking, { width: window.innerWidth, height: window.innerHeight })}
            onClick={stop}
            onDoubleClick={stop}
            onKeyDown={stop}
            onPointerDown={stop}
            onMouseDown={stop}
          >
            <HostPicker componentName="the new replica" onPick={place} onCancel={cancel} />
          </div>,
          document.body,
        )}
    </span>
  );
}
