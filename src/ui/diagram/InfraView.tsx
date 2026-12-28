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
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { NodeId, VmId } from '../../sim';
import { useSimRevision, useSimulation } from '../simulation/hooks';
import styles from './DiagramView.module.css';
import { CHIP_ATTRIBUTE, InfraNodeSelectionContext } from './infraSelection';
import { CardLayer, type AnchorRect } from './SelectionCard';
import { useFitOnRotate } from './useFitOnRotate';
import { usePinnedScroll } from './usePinnedScroll';
import { VmNode } from './VmNode';
import { syncVmNodes, type VmFlowNode } from './vmFlowMapping';
import { SHOWCASE_VIEWPORT, viewportProps } from './viewportMemory';

const nodeTypes = { vm: VmNode };

export interface InfraViewProps {
  readonly selectedVmId: VmId | null;
  readonly onSelectVm: (vmId: VmId | null) => void;
  /** VMs whose card stays open when the selection changes (D061). */
  readonly pinnedVmIds: readonly VmId[];
  /** Card shown next to a selected or pinned VM, like the logical view's inspector (D018). */
  readonly renderCard: (vmId: VmId) => ReactNode;
  /** Component whose chip is selected (D108): its card is the logical view's component card. */
  readonly selectedNodeId: NodeId | null;
  readonly onSelectNode: (nodeId: NodeId | null) => void;
  readonly pinnedNodeIds: readonly NodeId[];
  readonly renderNodeCard: (nodeId: NodeId) => ReactNode;
  /** Behind the main menu (D205): the whole diagram, no controls, and the player's own view is left alone. */
  readonly showcase?: boolean;
}

export function InfraView(props: InfraViewProps) {
  return (
    <ReactFlowProvider>
      <Infra {...props} />
    </ReactFlowProvider>
  );
}

function Infra({
  selectedVmId,
  onSelectVm,
  pinnedVmIds,
  renderCard,
  selectedNodeId,
  onSelectNode,
  pinnedNodeIds,
  renderNodeCard,
  showcase = false,
}: InfraViewProps) {
  const simulation = useSimulation();
  const revision = useSimRevision();
  const containerRef = useRef<HTMLDivElement>(null);
  // Back where the player left this view, after a reload or a tab switch (D141).
  const [viewport] = useState(() => (showcase ? SHOWCASE_VIEWPORT : viewportProps('infrastructure')));
  useFitOnRotate();
  usePinnedScroll(containerRef, '.react-flow');
  // A VM opened from elsewhere (a CPU pressure notice, D152) starts selected, so React Flow's first
  // selection report keeps it.
  const [nodes, setNodes] = useState<VmFlowNode[]>(() =>
    syncVmNodes([], simulation.getState()).map((node) =>
      node.id === selectedVmId ? { ...node, selected: true } : node,
    ),
  );

  useEffect(() => {
    setNodes((previous) => syncVmNodes(previous, simulation.getState()));
  }, [simulation, revision]);

  useEffect(() => {
    setNodes((previous) =>
      previous.some((node) => !!node.selected !== (node.id === selectedVmId))
        ? previous.map((node) =>
            !!node.selected !== (node.id === selectedVmId)
              ? { ...node, selected: node.id === selectedVmId }
              : node,
          )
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
    ({ nodes: selected }) => {
      const vmId = selected[0]?.id ?? null;
      onSelectVm(vmId);
      // A VM box and a component chip aren't selected together (D108).
      if (vmId !== null) onSelectNode(null);
    },
    [onSelectVm, onSelectNode],
  );

  const chipSelection = useMemo(
    () => ({
      selectedNodeId,
      onSelectNode: (nodeId: NodeId) => {
        onSelectNode(nodeId);
        onSelectVm(null);
      },
    }),
    [selectedNodeId, onSelectNode, onSelectVm],
  );

  // A chip's card sits next to the chip inside its VM box (D108).
  const chipAnchor = useCallback(
    (nodeId: NodeId) => (): AnchorRect | null => {
      const container = containerRef.current;
      const chip = container?.querySelector(`[${CHIP_ATTRIBUTE}="${CSS.escape(nodeId)}"]`);
      const box = chip?.closest('.react-flow__node');
      if (!container || !chip || !box) return null;
      const origin = container.getBoundingClientRect();
      const chipRect = chip.getBoundingClientRect();
      const boxRect = box.getBoundingClientRect();
      return {
        left: boxRect.left - origin.left,
        right: boxRect.right - origin.left,
        top: chipRect.top - origin.top,
      };
    },
    [],
  );

  return (
    <InfraNodeSelectionContext.Provider value={chipSelection}>
      <div ref={containerRef} className={styles.container}>
        <ReactFlow<VmFlowNode>
          nodes={nodes}
          edges={[]}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onSelectionChange={onSelectionChange}
          onPaneClick={() => onSelectNode(null)}
          // VMs are deleted from their card, and only when empty (D038): no keyboard deletion.
          deleteKeyCode={null}
          zoomOnDoubleClick={false}
          minZoom={0.1}
          {...viewport}
          colorMode="dark"
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={24} color="var(--color-grid)" />
          {!showcase && <Controls position="top-left" showInteractive={false} />}
        </ReactFlow>
        <CardLayer selectedId={selectedVmId} pinnedIds={pinnedVmIds} renderCard={renderCard} />
        <CardLayer
          selectedId={selectedNodeId}
          pinnedIds={pinnedNodeIds}
          renderCard={renderNodeCard}
          anchorOf={chipAnchor}
        />
      </div>
    </InfraNodeSelectionContext.Provider>
  );
}
