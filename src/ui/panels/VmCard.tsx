import { useEffect, useState } from 'react';
import { canRemoveVm, SIM_CONFIG, VM_SIZES, vmSizeLabel, type VmId, type VmSizeId } from '../../sim';
import { cx } from '../classNames';
import { presentNode } from '../presenters/nodePresenter';
import { nodesOnVm, presentVmUsage } from '../presenters/vmPresenter';
import { useSimState, useSimulation } from '../simulation/hooks';
import styles from './Inspector.module.css';
import { PinButton } from './PinButton';
import { DRAG_HANDLE } from './useDraggableCard';
import { RestartActionButton } from './RestartActionButton';

interface Props {
  readonly selectedVmId: VmId | null;
  readonly onClose: () => void;
  /** A pinned card stays open when the selection changes (D061). */
  readonly pinned: boolean;
  readonly onTogglePin: () => void;
}

/**
 * Card of the selected VM in the infrastructure view (D038): rename, kill or reboot, and delete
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
        {vm.up
          ? 'Running'
          : vm.booting
            ? 'Booting: everything on it starts once it is up'
            : 'Down: everything on it is down'}
      </p>

      <section className={styles.section}>
        <h3 className={styles.heading}>Size</h3>
        <select
          className={styles.textInput}
          aria-label="VM size"
          value={vm.size}
          onChange={(event) => {
            simulation.dispatch({
              type: 'setVmSize',
              vmId: vm.id,
              size: event.currentTarget.value as VmSizeId,
            });
          }}
        >
          {VM_SIZES.map((size) => (
            <option key={size.id} value={size.id}>
              {vmSizeLabel(size.id)}
            </option>
          ))}
        </select>
        {vm.up && (
          <p className={styles.muted}>
            Resizing stops the VM: it boots with its new size, then everything on it starts.
          </p>
        )}
      </section>

      {vm.up && <UsageSection vmId={vm.id} />}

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
                  <span>
                    {view.running
                      ? view.typeName
                      : view.starting
                        ? `${view.starting === 'restart' ? 'restarting' : 'starting'}`
                        : node.oomKilled
                          ? 'OOM killed'
                          : node.up
                            ? 'down with the VM'
                            : 'crashed'}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className={styles.actions}>
        {vm.up || vm.booting ? (
          <button
            type="button"
            className={styles.button}
            onClick={() => simulation.dispatch({ type: 'setVmUp', vmId: vm.id, up: false })}
          >
            Kill
          </button>
        ) : (
          <RestartActionButton className={styles.button} target={{ kind: 'vm', id: vm.id }} label="Reboot" />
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

/** Colors of the components in the usage breakdown, in order (D102, mockup 1D). */
const BREAKDOWN_COLORS = ['#8b9cc9', '#336791', '#c084fc', '#f472b6', '#2dd4bf', '#fbbf24'];

/** CPU and memory of the VM, split per component (D102, mockup 1D). */
function UsageSection({ vmId }: { vmId: VmId }) {
  const state = useSimState();
  const usage = presentVmUsage(state, vmId);
  const vm = state.vms.get(vmId);
  if (!usage || !vm) return null;
  const memoryMb = VM_SIZES.find((size) => size.id === vm.size)?.memoryMb ?? 1;
  const color = (index: number) => BREAKDOWN_COLORS[index % BREAKDOWN_COLORS.length];
  const osMb: number = SIM_CONFIG.resources.memory.osMb;
  const cpuScale = Math.max(
    100,
    usage.rows.reduce((sum, row) => sum + row.cpuPercent, 0),
  );
  const memoryScale = Math.max(
    memoryMb,
    usage.rows.reduce((sum, row) => sum + row.memoryMb, osMb),
  );
  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>Usage</h3>
      <div className={styles.usageRow}>
        <span>CPU</span>
        <span
          className={
            usage.cpuLevel === 'ok' ? undefined : usage.cpuLevel === 'busy' ? styles.warning : styles.danger
          }
        >
          {usage.cpuLabel}
          {usage.cpuLevel === 'full' && ': starved'}
        </span>
      </div>
      <div className={styles.stackBar}>
        {usage.rows.map((row, index) => (
          // A starved VM's components want more than 100%: show their shares of what they want.
          <i
            key={row.nodeId}
            style={{ width: `${(row.cpuPercent / cpuScale) * 100}%`, background: color(index) }}
          />
        ))}
      </div>
      <div className={styles.usageRow}>
        <span>Memory</span>
        <span className={usage.memoryOver ? styles.danger : undefined}>{usage.memoryLabel}</span>
      </div>
      <div className={styles.stackBar}>
        {usage.rows.map((row, index) => (
          <i
            key={row.nodeId}
            style={{ width: `${(row.memoryMb / memoryScale) * 100}%`, background: color(index) }}
          />
        ))}
        <i style={{ width: `${(osMb / memoryScale) * 100}%`, background: 'var(--color-muted)' }} />
      </div>
      <ul className={styles.backends}>
        {usage.rows.map((row, index) => (
          <li key={row.nodeId}>
            <span>
              <span className={styles.swatch} style={{ background: color(index) }} />
              {row.label}
            </span>
            <span className={styles.usageNumbers}>
              {row.cpuPercent}% CPU · {formatMb(row.memoryMb)}
            </span>
          </li>
        ))}
        <li>
          <span>
            <span className={styles.swatch} style={{ background: 'var(--color-muted)' }} />
            Linux
          </span>
          <span className={styles.usageNumbers}>{formatMb(SIM_CONFIG.resources.memory.osMb)}</span>
        </li>
      </ul>
    </section>
  );
}

const formatMb = (mb: number): string => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`);
