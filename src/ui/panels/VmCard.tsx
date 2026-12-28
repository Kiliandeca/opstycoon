import { useEffect, useState } from 'react';
import { canRemoveVm, VM_SIZES, type VmId } from '../../sim';
import { cx } from '../classNames';
import { presentNode } from '../presenters/nodePresenter';
import { nodesOnVm, presentVmUsage } from '../presenters/vmPresenter';
import { useSimState, useSimulation } from '../simulation/hooks';
import { autoRebootSeconds } from '../presenters/startPresenter';
import styles from './Inspector.module.css';
import { PinButton } from './PinButton';
import { DRAG_HANDLE } from './useDraggableCard';
import { CardTabs, type CardTab } from './CardTabs';
import { KillButton } from './KillButton';
import { RestartActionButton } from './RestartActionButton';
import { RangeSelector } from './RangeSelector';
import { UsageGraph } from './UsageGraph';
import { VmSizePicker } from './VmSizePicker';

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
  const [tab, setTab] = useState<VmTab>('overview');
  const vm = selectedVmId === null ? undefined : state.vms.get(selectedVmId);
  if (!vm) return null;
  const nodes = nodesOnVm(state, vm.id);
  const removal = canRemoveVm(state, vm.id);
  const rebootsIn = autoRebootSeconds(vm);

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
      <p
        className={cx(
          styles.status,
          vm.up ? styles.ok : vm.booting || vm.stopping || vm.stopped ? styles.starting : styles.down,
        )}
      >
        {vm.draining
          ? 'Draining: its components finish their pending requests, then it stops'
          : vm.up
            ? 'Running'
            : vm.stopping
              ? 'Stopping: it boots with its new size once stopped'
              : vm.booting
                ? vm.booting.provisioning !== undefined
                  ? 'Provisioning: the cloud prepares it, then it boots'
                  : 'Booting: everything on it starts once it is up'
                : vm.suspended
                  ? 'Stopped by the cloud provider for debt. It costs nothing, and you can start it once you are above $0'
                  : vm.stopped
                    ? 'Stopped: everything on it is down until you start it. It costs nothing meanwhile'
                    : rebootsIn !== null
                      ? `${vm.failed ? 'Failed' : 'Down'}: it reboots on its own in ${rebootsIn}s`
                      : vm.failed
                        ? 'Failed: like any server, a VM can fail on its own. Everything on it is down until you reboot it'
                        : 'Down: everything on it is down'}
      </p>

      <CardTabs tabs={VM_TABS} active={tab} onChange={setTab}>
        {tab === 'usage' ? (
          <UsageSection vmId={vm.id} />
        ) : (
          <>
            <section className={styles.section}>
              <h3 className={styles.heading}>Size</h3>
              <VmSizePicker key={vm.id} vmId={vm.id} size={vm.size} />
              {vm.up && (
                <p className={styles.muted}>
                  Resizing stops the VM: it boots with its new size, then everything on it starts.
                </p>
              )}
            </section>

            <section className={styles.section}>
              <h3 className={styles.heading}>Runs</h3>
              {nodes.length === 0 ? (
                <p className={styles.muted}>
                  Nothing. Drag a component here, or pick this VM when placing one.
                </p>
              ) : (
                <ul className={styles.backends}>
                  {nodes.map((node) => {
                    const view = presentNode(state, node);
                    // On a booting VM, what was running starts once it is up (D116).
                    const waitsForBoot =
                      !view.running &&
                      !view.starting &&
                      node.up &&
                      (vm.booting !== undefined || vm.stopping !== undefined);
                    return (
                      <li
                        key={node.id}
                        className={
                          view.running
                            ? styles.ok
                            : view.starting || waitsForBoot || view.tone === 'stopped'
                              ? styles.starting
                              : styles.down
                        }
                      >
                        <span>{node.label}</span>
                        <span>
                          {view.running
                            ? view.typeName
                            : view.starting && vm.up
                              ? view.starting
                              : node.oomKilled
                                ? 'OOM killed'
                                : waitsForBoot
                                  ? 'starts after boot'
                                  : node.up
                                    ? 'down with the VM'
                                    : node.stopped
                                      ? 'stopped'
                                      : 'crashed'}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        )}
      </CardTabs>

      <div className={styles.actions}>
        {vm.up || vm.booting || vm.stopping ? (
          <button
            type="button"
            className={styles.button}
            disabled={vm.draining?.then.kind === 'stop' || vm.booting?.provisioning !== undefined}
            title="Everything on it stops, and it stays down until you start it. It costs nothing meanwhile"
            onClick={() => simulation.dispatch({ type: 'stopVm', vmId: vm.id })}
          >
            Stop
          </button>
        ) : (
          <RestartActionButton
            className={styles.button}
            target={{ kind: 'vm', id: vm.id }}
            label={vm.suspended || vm.stopped ? 'Start' : 'Reboot'}
          />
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
        {(vm.up || vm.booting || vm.stopping) && vm.booting?.provisioning === undefined && (
          <KillButton command={{ type: 'setVmUp', vmId: vm.id, up: false }} />
        )}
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

/** The VM card's tabs (D120): what it is and runs, and what it uses. */
type VmTab = 'overview' | 'usage';

const VM_TABS: readonly CardTab<VmTab>[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'usage', label: 'Metrics' },
];

/** Colors of the components in the usage breakdown, in order (D102, mockup 1D). */
const BREAKDOWN_COLORS = ['#8b9cc9', '#336791', '#c084fc', '#f472b6', '#2dd4bf', '#fbbf24'];

/**
 * The Metrics tab (D102, D120, D159): CPU and memory now, their last two minutes, and the split per
 * component (mockup 1D).
 */
function UsageSection({ vmId }: { vmId: VmId }) {
  const state = useSimState();
  const usage = presentVmUsage(state, vmId);
  const vm = state.vms.get(vmId);
  if (!vm) return null;
  const history = state.vmHistory.get(vmId) ?? [];
  // A booting VM shows its OS starting (D122); only a down one uses nothing.
  if ((!vm.up && !vm.booting && !vm.stopping) || !usage)
    return (
      <section className={styles.section}>
        <RangeSelector />
        <p className={styles.muted}>Down: no usage right now.</p>
        <UsageGraph samples={history} metric="cpu" now={state.time} label="CPU" />
        <UsageGraph samples={history} metric="memory" now={state.time} label="Memory" />
      </section>
    );
  const memoryMb = VM_SIZES.find((size) => size.id === vm.size)?.memoryMb ?? 1;
  const color = (index: number) => BREAKDOWN_COLORS[index % BREAKDOWN_COLORS.length];
  const osMb = usage.os.memoryMb;
  const cpuScale = Math.max(
    100,
    usage.rows.reduce((sum, row) => sum + row.cpuPercent, usage.os.cpuPercent),
  );
  const memoryScale = Math.max(
    memoryMb,
    usage.rows.reduce((sum, row) => sum + row.memoryMb, osMb),
  );
  return (
    <section className={styles.section}>
      <RangeSelector />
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
            key={`${row.nodeId}-${index}`}
            style={{ width: `${(row.cpuPercent / cpuScale) * 100}%`, background: color(index) }}
          />
        ))}
        <i
          style={{
            width: `${(usage.os.cpuPercent / cpuScale) * 100}%`,
            background: 'var(--color-muted)',
          }}
        />
      </div>
      <UsageGraph samples={history} metric="cpu" now={state.time} label="CPU" />
      <div className={styles.usageRow}>
        <span>Memory</span>
        <span className={usage.memoryOver ? styles.danger : undefined}>{usage.memoryLabel}</span>
      </div>
      <div className={styles.stackBar}>
        {usage.rows.map((row, index) => (
          <i
            key={`${row.nodeId}-${index}`}
            style={{ width: `${(row.memoryMb / memoryScale) * 100}%`, background: color(index) }}
          />
        ))}
        <i style={{ width: `${(osMb / memoryScale) * 100}%`, background: 'var(--color-muted)' }} />
      </div>
      <UsageGraph samples={history} metric="memory" now={state.time} label="Memory" />
      <ul className={styles.backends}>
        {usage.rows.map((row, index) => (
          <li key={`${row.nodeId}-${index}`}>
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
          <span className={styles.usageNumbers}>
            {usage.os.cpuPercent > 0 && `${usage.os.cpuPercent}% CPU · `}
            {formatMb(osMb)}
          </span>
        </li>
      </ul>
    </section>
  );
}

const formatMb = (mb: number): string => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`);
