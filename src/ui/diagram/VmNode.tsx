import type { NodeProps } from '@xyflow/react';
import { memo, useState, type CSSProperties, type DragEvent } from 'react';
import { canSetHost } from '../../sim';
import { cx } from '../classNames';
import { isHostDrag, readHostDrag, startHostDrag } from '../dragAndDrop';
import { COMPONENT_STYLE } from '../presenters/componentStyle';
import { presentNode } from '../presenters/nodePresenter';
import {
  arrivingOnVm,
  isInstalledOn,
  nodesOnVm,
  presentVmBars,
  type VmLoadLevel,
} from '../presenters/vmPresenter';
import { useFlashWhenDone, useSimulation } from '../simulation/hooks';
import { VM_BOX_WIDTH } from './geometry';
import { CHIP_ATTRIBUTE, useInfraNodeSelection } from './infraSelection';
import { ActionButton } from './ActionButton';
import { NodePromoteButton } from './NodePromoteButton';
import { NodeUpdateButton } from './NodeUpdateButton';
import { vmTransition } from '../presenters/startPresenter';
import { BootingButton, RestartButton, StartingButton } from './RestartButton';
import styles from './VmNode.module.css';
import type { VmFlowNode } from './vmFlowMapping';

/**
 * A VM box in the infrastructure view (D039): its name and state, and a chip per component running
 * on it. Drag a chip onto another box to move that component there (instant, D037). A down VM
 * shows a large Reboot button over it, then its boot's progress (D018, D116).
 */
function VmNodeView({ data, selected }: NodeProps<VmFlowNode>) {
  const simulation = useSimulation();
  const state = simulation.getState();
  const [dropping, setDropping] = useState(false);
  const chipSelection = useInfraNodeSelection();
  const vm = state.vms.get(data.vmId);
  // It flashes green once booted (D116).
  const justBooted = useFlashWhenDone(vm?.booting !== undefined);
  if (!vm) return null;
  // Down as the player asked: stopped, resized or new (D201), not in the color of a failure.
  const planned = vm.stopped || vm.stopping !== undefined || vm.booting?.afterStop !== undefined;
  const nodes = nodesOnVm(state, vm.id);
  // Components moving here while they still serve from their old VM (D155's upgrades, D163).
  const incoming = arrivingOnVm(state, vm.id);
  // A booting VM shows its OS starting (D122).
  const usage = vm.up || vm.booting || vm.stopping ? presentVmBars(state, vm.id) : null;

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
        !vm.up && (planned ? styles.stopped : styles.down),
        selected && styles.selected,
        dropping && styles.dropping,
        justBooted && styles.repaired,
        usage?.cpuLevel === 'busy' && styles.busy,
        usage?.cpuLevel === 'full' && styles.full,
      )}
      style={{ width: VM_BOX_WIDTH }}
      onDragOver={onDragOver}
      onDragLeave={() => setDropping(false)}
      onDrop={onDrop}
    >
      <div className={styles.header}>
        <span className={styles.tag}>VM</span>
        <span className={styles.name}>{vm.name}</span>
        <span
          className={cx(
            styles.state,
            !vm.up && (vm.booting || vm.stopping || vm.stopped ? styles.stateTransition : styles.stateDown),
          )}
        >
          {vm.draining
            ? 'draining'
            : vm.up
              ? 'running'
              : (vmTransition(vm) ??
                (vm.suspended || vm.stopped ? 'stopped' : vm.failed ? 'failed' : 'down'))}
        </span>
        {vm.up && vm.draining?.then.kind !== 'stop' && (
          <ActionButton
            className={styles.onHover}
            look="quiet"
            command={{ type: 'stopVm', vmId: vm.id }}
            title="Stop this VM and everything on it, until you start it. It costs nothing meanwhile"
          >
            Stop
          </ActionButton>
        )}
      </div>
      {usage && (
        <div className={styles.usage}>
          <UsageBar label="CPU" percent={usage.cpuPercent} level={usage.cpuLevel} title={usage.cpuLabel} />
          <UsageBar
            label="MEM"
            percent={usage.memoryPercent}
            level={usage.memoryLevel}
            title={usage.memoryLabel}
          />
        </div>
      )}
      {nodes.length + incoming.length === 0 ? (
        <p className={styles.empty}>Empty: drag components here</p>
      ) : (
        <ul className={styles.chips}>
          {nodes.map((node) => {
            const view = presentNode(state, node);
            const { tag, accent } = COMPONENT_STYLE[node.type];
            return (
              <li
                key={node.id}
                {...{ [CHIP_ATTRIBUTE]: node.id }}
                className={cx(
                  styles.chip,
                  !view.running && !view.starting && view.tone !== 'stopped' && styles.chipDown,
                  // A component installing on this VM is not there yet: a dashed ghost (D155, D156).
                  (view.starting === 'installing' || (view.starting && !vm.up)) && styles.chipGhost,
                  chipSelection.selectedNodeId === node.id && styles.chipSelected,
                  'nodrag',
                  'nopan',
                )}
                onClick={(event) => {
                  // Open the component's card, not the VM's (D108).
                  event.stopPropagation();
                  chipSelection.onSelectNode(node.id);
                }}
                style={{ '--accent': accent } as CSSProperties}
                draggable
                onDragStart={(event) => startHostDrag(event, node.id)}
                title={`${view.typeName} ${node.label}${node.up ? '' : node.stopped ? ' (stopped)' : ' (crashed)'}: click for its details, drag onto another VM to move it`}
              >
                <span className={styles.chipTag}>{tag}</span>
                <span className={styles.chipLabel}>{node.label}</span>
                {/* What it belongs to, as on its node in the logical view: an app's website, a database's cluster. */}
                {view.subtitle !== null && (
                  <span className={styles.chipSubtitle} title={view.subtitle}>
                    {view.subtitle}
                  </span>
                )}
                {view.movingTo && node.relocating ? (
                  // Still serving here while it moves (D155's upgrades): where it goes, with its progress there.
                  <span className={styles.chipStarting}>→ {view.movingTo.name}</span>
                ) : (view.starting && vm.up) || view.moving ? (
                  <StartingButton nodeId={node.id} compact />
                ) : (
                  // Its button says it's down when it can be brought back from here (D190).
                  ((!node.up && !vm.up) || node.oomKilled) && (
                    <span className={node.stopped ? styles.chipStarting : styles.chipState}>
                      {node.oomKilled ? 'OOM killed' : node.stopped ? 'stopped' : 'crashed'}
                    </span>
                  )
                )}
                <NodeUpdateButton nodes={[node]} />
                <NodePromoteButton nodes={[node]} />
                {vm.up && !node.up && (
                  <ActionButton
                    command={{ type: 'setNodeUp', nodeId: node.id, up: true }}
                    title={`${node.stopped ? 'Start' : 'Restart'} ${node.label}`}
                    look={node.stopped ? 'quiet' : 'main'}
                  >
                    {node.stopped ? 'Start' : 'Restart'}
                  </ActionButton>
                )}
              </li>
            );
          })}
          {incoming.map((node) => {
            const view = presentNode(state, node);
            const { tag, accent } = COMPONENT_STYLE[node.type];
            return (
              <li
                key={`incoming-${node.id}`}
                className={cx(
                  styles.chip,
                  // Not here yet: a dashed ghost while it installs, then starts, here (D155, D156).
                  styles.chipGhost,
                  chipSelection.selectedNodeId === node.id && styles.chipSelected,
                  'nodrag',
                  'nopan',
                )}
                onClick={(event) => {
                  event.stopPropagation();
                  chipSelection.onSelectNode(node.id);
                }}
                style={{ '--accent': accent } as CSSProperties}
                title={`${view.typeName} ${node.label}: moving here, still serving from ${view.host?.name ?? 'its VM'}`}
              >
                <span className={styles.chipTag}>{tag}</span>
                <span className={styles.chipLabel}>{node.label}</span>
                {view.subtitle !== null && (
                  <span className={styles.chipSubtitle} title={view.subtitle}>
                    {view.subtitle}
                  </span>
                )}
                {isInstalledOn(node, vm.id) ? (
                  // Its old copy drains and stops first: that progress is on the old VM.
                  <span className={styles.chipStarting}>installed</span>
                ) : (
                  <StartingButton nodeId={node.id} compact />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {vm.booting || vm.stopping || vm.draining ? (
        <BootingButton vmId={vm.id} />
      ) : (
        !vm.up && (
          <RestartButton
            target={{ kind: 'vm', id: vm.id }}
            label={vm.suspended || vm.stopped ? 'Start' : 'Reboot'}
            calm={vm.stopped}
            title={
              vm.suspended
                ? 'Stopped by the cloud provider for debt: start it once you are above $0'
                : 'It boots, then everything on it starts'
            }
          />
        )
      )}
    </div>
  );
}

/** One of the two bars at the top of a VM box (D103): a label, the bar and its percentage. */
function UsageBar({
  label,
  percent,
  level,
  title,
}: {
  label: string;
  percent: number;
  level: VmLoadLevel;
  title: string;
}) {
  return (
    <div
      className={cx(
        styles.usageBar,
        level === 'busy' && styles.levelBusy,
        level === 'full' && styles.levelFull,
      )}
      title={`${label}: ${title}`}
    >
      <span className={styles.usageLabel}>{label}</span>
      <span className={styles.usageTrack}>
        <span className={styles.usageFill} style={{ width: `${Math.min(100, percent)}%` }} />
      </span>
      <span className={styles.usageValue}>{percent}%</span>
    </div>
  );
}

export const VmNode = memo(VmNodeView);
