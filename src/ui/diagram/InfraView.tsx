// The infrastructure view (D033, D039): VM boxes and what runs on each. Uses React Flow for pan,
// zoom and dragging boxes, like the logical diagram (D010).
import {
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  applyNodeChanges,
  type NodeChange,
  type OnSelectionChangeFunc,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { VmId } from '../../sim';
import { useSimRevision, useSimulation } from '../simulation/hooks';
import styles from './DiagramView.module.css';
import { CardLayer } from './SelectionCard';
import { usePinnedScroll } from './usePinnedScroll';
import { VmNode } from './VmNode';
import { syncVmNodes, type VmFlowNode } from './vmFlowMapping';

const nodeTypes = { vm: VmNode };

export interface InfraViewProps {
  readonly selectedVmId: VmId | null;
  readonly onSelectVm: (vmId: VmId | null) => void;
  /** VMs whose card stays open when the selection changes (D061). */
  readonly pinnedVmIds: readonly VmId[];
  /** Card shown next to a selected or pinned VM, like the logical view's inspector (D018). */
  readonly renderCard: (vmId: VmId) => ReactNode;
}

export function InfraView(props: InfraViewProps) {
  return (
    <ReactFlowProvider>
      <Infra {...props} />
    </ReactFlowProvider>
  );
}

function Infra({ selectedVmId, onSelectVm, pinnedVmIds, renderCard }: InfraViewProps) {
  const simulation = useSimulation();
  const revision = useSimRevision();
  const containerRef = useRef<HTMLDivElement>(null);
  usePinnedScroll(containerRef, '.react-flow');
  const [nodes, setNodes] = useState<VmFlowNode[]>(() => syncVmNodes([], simulation.getState()));

  useEffect(() => {
    setNodes((previous) => syncVmNodes(previous, simulation.getState()));
  }, [simulation, revision]);

  useEffect(() => {
    if (selectedVmId !== null) return;
    setNodes((previous) =>
      previous.some((node) => node.selected)
        ? previous.map((node) => (node.selected ? { ...node, selected: false } : node))
        : previous,
    );
  }, [selectedVmId]);

  const onNodesChange = useCallback(
    (changes: NodeChange<VmFlowNode>[]) => {
      for (const change of changes) {
        if (change.type === 'position' && change.position) {
          simulation.dispatch({ type: 'moveVm', vmId: change.id, position: change.position });
        }
      }
      setNodes((previous) => applyNodeChanges(changes, previous));
    },
    [simulation],
  );

  const onSelectionChange = useCallback<OnSelectionChangeFunc>(
    ({ nodes: selected }) => onSelectVm(selected[0]?.id ?? null),
    [onSelectVm],
  );

  return (
    <div ref={containerRef} className={styles.container}>
      <ReactFlow<VmFlowNode>
        nodes={nodes}
        edges={[]}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onSelectionChange={onSelectionChange}
        // VMs are deleted from their card, and only when empty (D038): no keyboard deletion.
        deleteKeyCode={null}
        zoomOnDoubleClick={false}
        minZoom={0.1}
        fitView
        fitViewOptions={{ padding: 0.15 }}
        colorMode="dark"
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} color="var(--color-grid)" />
        <Controls position="top-left" showInteractive={false} />
      </ReactFlow>
      <CardLayer selectedId={selectedVmId} pinnedIds={pinnedVmIds} renderCard={renderCard} />
    </div>
  );
}
