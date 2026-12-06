import type { NodeProps } from '@xyflow/react';
import { memo, useState, type CSSProperties, type DragEvent, type MouseEvent } from 'react';
import { canSetHost } from '../../sim';
import { cx } from '../classNames';
import { isHostDrag, readHostDrag, startHostDrag } from '../dragAndDrop';
import { COMPONENT_STYLE } from '../presenters/componentStyle';
import { presentNode } from '../presenters/nodePresenter';
import { nodesOnVm } from '../presenters/vmPresenter';
import { useSimulation } from '../simulation/hooks';
import { VM_BOX_WIDTH } from './geometry';
import styles from './VmNode.module.css';
import type { VmFlowNode } from './vmFlowMapping';

/**
 * A VM box in the infrastructure view (D039): its name and state, and a chip per component running
 * on it. Drag a chip onto another box to move that component there (instant, D037). A down VM
 * shows a Repair button, like a broken node (D018).
 */
function VmNodeView({ data, selected }: NodeProps<VmFlowNode>) {
  const simulation = useSimulation();
  const state = simulation.getState();
  const [dropping, setDropping] = useState(false);
  const vm = state.vms.get(data.vmId);
  if (!vm) return null;
  const nodes = nodesOnVm(state, vm.id);

  const repair = (event: MouseEvent) => {
    event.stopPropagation();
    simulation.dispatch({ type: 'setVmUp', vmId: vm.id, up: true });
  };

  const onDragOver = (event: DragEvent) => {
    if (!isHostDrag(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDropping(true);
  };
  const onDrop = (event: DragEvent) => {
    setDropping(false);
    const nodeId = readHostDrag(event);
    if (!nodeId || !canSetHost(state, nodeId, vm.id).ok) return;
    event.preventDefault();
    simulation.dispatch({ type: 'setHost', nodeId, vmId: vm.id });
  };

  return (
    <div
      className={cx(
        styles.vm,
        !vm.up && styles.down,
        selected && styles.selected,
        dropping && styles.dropping,
      )}
      style={{ width: VM_BOX_WIDTH }}
      onDragOver={onDragOver}
      onDragLeave={() => setDropping(false)}
      onDrop={onDrop}
    >
      <div className={styles.header}>
        <span className={styles.tag}>VM</span>
        <span className={styles.name}>{vm.name}</span>
        {vm.up ? (
          <span className={styles.state}>running</span>
        ) : (
          <button
            type="button"
            className={cx(styles.repair, 'nodrag', 'nopan')}
            onClick={repair}
            title="Repair the VM: everything on it comes back"
          >
            Repair
          </button>
        )}
      </div>
      {nodes.length === 0 ? (
        <p className={styles.empty}>Empty: drag components here</p>
      ) : (
        <ul className={styles.chips}>
          {nodes.map((node) => {
            const view = presentNode(state, node);
            const { tag, accent } = COMPONENT_STYLE[node.type];
            return (
              <li
                key={node.id}
                className={cx(styles.chip, !view.running && styles.chipDown, 'nodrag', 'nopan')}
                style={{ '--accent': accent } as CSSProperties}
                draggable
                onDragStart={(event) => startHostDrag(event, node.id)}
                title={`${view.typeName} ${node.label}${node.up ? '' : ' (crashed)'}: drag onto another VM to move it`}
              >
                <span className={styles.chipTag}>{tag}</span>
                <span className={styles.chipLabel}>{node.label}</span>
                {!node.up && <span className={styles.chipState}>crashed</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export const VmNode = memo(VmNodeView);
