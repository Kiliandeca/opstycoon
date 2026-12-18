import { useEffect, useState } from 'react';
import { canRemoveVm, type VmId } from '../../sim';
import { cx } from '../classNames';
import { presentNode } from '../presenters/nodePresenter';
import { nodesOnVm } from '../presenters/vmPresenter';
import { useSimState, useSimulation } from '../simulation/hooks';
import styles from './Inspector.module.css';
import { PinButton } from './PinButton';
import { DRAG_HANDLE } from './useDraggableCard';
import { RepairActionButton } from './RepairActionButton';

interface Props {
  readonly selectedVmId: VmId | null;
  readonly onClose: () => void;
  /** A pinned card stays open when the selection changes (D061). */
  readonly pinned: boolean;
  readonly onTogglePin: () => void;
}

/**
 * Card of the selected VM in the infrastructure view (D038): rename, kill or repair, and delete
 * once it's empty. Renders nothing when no VM is selected.
 */
export function VmCard({ selectedVmId, onClose, pinned, onTogglePin }: Props) {
  const state = useSimState();
  const simulation = useSimulation();
  const vm = selectedVmId === null ? undefined : state.vms.get(selectedVmId);
  if (!vm) return null;
  const nodes = nodesOnVm(state, vm.id);
  const removal = canRemoveVm(state, vm.id);

  return (
    <aside className={styles.inspector} aria-label="VM">
      <header className={styles.header} {...DRAG_HANDLE}>
        <h2 className={styles.heading}>Virtual machine</h2>
        <div className={styles.headerButtons}>
          <PinButton pinned={pinned} onToggle={onTogglePin} />
          <button type="button" className={styles.close} aria-label="Close VM card" onClick={onClose}>
            ×
          </button>
        </div>
      </header>
      <NameControl key={vm.id} vmId={vm.id} name={vm.name} />
      <p className={cx(styles.status, vm.up ? styles.ok : styles.down)}>
        {vm.up ? 'Running' : 'Down: everything on it is down'}
      </p>

      <section className={styles.section}>
        <h3 className={styles.heading}>Runs</h3>
        {nodes.length === 0 ? (
          <p className={styles.muted}>Nothing. Drag a component here, or pick this VM when placing one.</p>
        ) : (
          <ul className={styles.backends}>
            {nodes.map((node) => {
              const view = presentNode(state, node);
              return (
                <li key={node.id} className={view.running ? styles.ok : styles.down}>
                  <span>{node.label}</span>
                  <span>{view.running ? view.typeName : node.up ? 'down with the VM' : 'crashed'}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className={styles.actions}>
        {vm.up ? (
          <button
            type="button"
            className={styles.button}
            onClick={() => simulation.dispatch({ type: 'setVmUp', vmId: vm.id, up: false })}
          >
            Kill
          </button>
        ) : (
          <RepairActionButton className={styles.button} target={{ kind: 'vm', id: vm.id }} label="Repair" />
        )}
        <button
          type="button"
          className={cx(styles.button, styles.dangerButton)}
          disabled={!removal.ok}
          title={removal.ok ? 'Delete this empty VM' : removal.error}
          onClick={() => {
            if (simulation.dispatch({ type: 'removeVm', vmId: vm.id }).ok) onClose();
          }}
        >
          Delete
        </button>
      </div>
    </aside>
  );
}

/** The VM's hostname, editable (D038). */
function NameControl({ vmId, name }: { vmId: VmId; name: string }) {
  const simulation = useSimulation();
  const [draft, setDraft] = useState(name);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setDraft(name), [name]);

  const apply = () => {
    const result = simulation.dispatch({ type: 'renameVm', vmId, name: draft });
    setError(result.ok ? null : result.error);
    if (!result.ok) setDraft(name);
  };

  return (
    <section className={styles.section}>
      <input
        className={styles.textInput}
        aria-label="VM name"
        value={draft}
        spellCheck={false}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={apply}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') {
            setDraft(name);
            setError(null);
          }
        }}
      />
      {error && <p className={styles.danger}>{error}</p>}
    </section>
  );
}
