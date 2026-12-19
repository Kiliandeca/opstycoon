// The only module allowed to use React Flow (D010). Everything else talks to the simulation.
import {
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  applyEdgeChanges,
  applyNodeChanges,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeChange,
  type EdgeMouseHandler,
  type IsValidConnection,
  type NodeChange,
  type NodeMouseHandler,
  type OnNodeDrag,
  type OnSelectionChangeFunc,
  type ReactFlowState,
  type XYPosition,
  useStore,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type ReactNode,
} from 'react';
import {
  canGroup,
  canUnlink,
  canWire,
  getDefinition,
  groupOfNode,
  lbLayerName,
  type EdgeId,
  type NodeId,
  type ReadonlySimState,
} from '../../sim';
import { isComponentDrag, readComponentDrag, type ComponentDrag } from '../dragAndDrop';
import { HostPicker } from '../panels/HostPicker';
import { useOnWorldLoaded, useSimRevision, useSimulation } from '../simulation/hooks';
import { cx } from '../classNames';
import controls from '../controls.module.css';
import styles from './DiagramView.module.css';
import {
  linkReplica,
  syncFlowEdges,
  syncFlowNodes,
  wireEdgeIds,
  type DiagramFlowNode,
  type FrozenMember,
} from './flowMapping';
import { NODE_HEIGHT, NODE_WIDTH } from './geometry';
import {
  FRAME_HEADER,
  FRAME_PADDING,
  contains,
  dropCandidateAt,
  frameRect,
  representative,
  slotUnder,
  type Rect,
} from './groupLayout';
import { GroupFrame, GroupNode } from './GroupNode';
import { InfraNode } from './InfraNode';
import { arrangeClusterGroupOf } from './arrangeCluster';
import { LinkDragLayer } from './LinkDragLayer';
import { LinkEdge } from './LinkEdge';
import { StaleEdge } from './StaleEdge';
import { PacketLayer } from './PacketLayer';
import { CardLayer } from './SelectionCard';
import { WirePopup } from './WirePopup';
import { WireEdge } from './WireEdge';
import { usePinnedScroll } from './usePinnedScroll';
import { viewportProps } from './viewportMemory';

const nodeTypes = { infra: InfraNode, groupStack: GroupNode, groupFrame: GroupFrame };
const edgeTypes = { wire: WireEdge, link: LinkEdge, stale: StaleEdge };
const DELETE_KEYS = ['Backspace', 'Delete'];

export interface DiagramViewProps {
  /** Closing the inspector sets this to null, which clears the selection on the diagram. */
  readonly selectedNodeId: NodeId | null;
  readonly onSelectNode: (nodeId: NodeId | null) => void;
  /** Nodes whose card stays open when the selection changes (D061). */
  readonly pinnedNodeIds: readonly NodeId[];
  /** Card shown just right of a selected or pinned node, following pan and zoom (D018). */
  readonly renderCard: (nodeId: NodeId) => ReactNode;
}

export function DiagramView(props: DiagramViewProps) {
  return (
    <ReactFlowProvider>
      <Diagram {...props} />
    </ReactFlowProvider>
  );
}

function Diagram({ selectedNodeId, onSelectNode, pinnedNodeIds, renderCard }: DiagramViewProps) {
  const simulation = useSimulation();
  const revision = useSimRevision();
  const { screenToFlowPosition } = useReactFlow();
  const containerRef = useRef<HTMLDivElement>(null);
  // Back where the player left this view, after a reload or a tab switch (D141).
  const [viewport] = useState(() => viewportProps('logical'));
  usePinnedScroll(containerRef, '.react-flow');
  const [nodes, setNodes] = useState<DiagramFlowNode[]>(() => syncFlowNodes([], simulation.getState()));
  const [edges, setEdges] = useState<Edge[]>(() => syncFlowEdges([], simulation.getState()));
  /** A component dropped but not placed yet: the host picker asks for its VM (D035). */
  const [pendingDrop, setPendingDrop] = useState<{
    drag: ComponentDrag;
    position: XYPosition;
    screen: XYPosition;
  } | null>(null);
  /** A member of an expanded group being dragged: its frame stays put meanwhile (D070). */
  const [frozen, setFrozen] = useState<FrozenMember>(null);
  /** What dropping the dragged node right now would do (D068 to D070), shown on the target. */
  const [dropHint, setDropHint] = useState<DropIntent | null>(null);
  /** Nodes and groups selected together, for the Group button (D068). */
  const [selectedItems, setSelectedItems] = useState<readonly string[]>([]);
  const [groupError, setGroupError] = useState<string | null>(null);
  /** The wire the player clicked, and where, to show its delete button (D026). */
  const [clickedWire, setClickedWire] = useState<{ edgeId: EdgeId; point: XYPosition } | null>(null);

  // Pull simulation changes into React Flow's local state.
  useEffect(() => {
    const state = simulation.getState();
    setNodes((previous) => syncFlowNodes(previous, state, frozen));
    setEdges((previous) => syncFlowEdges(previous, state));
  }, [simulation, revision, frozen]);

  // React Flow owns selection (multi-select included); only an outside "deselect" is pushed in.
  useEffect(() => {
    if (selectedNodeId !== null) return;
    setNodes((previous) =>
      previous.some((node) => node.selected)
        ? previous.map((node) => (node.selected ? { ...node, selected: false } : node))
        : previous,
    );
  }, [selectedNodeId]);

  const onNodesChange = useCallback(
    (changes: NodeChange<DiagramFlowNode>[]) => {
      const state = simulation.getState();
      for (const change of changes) {
        if (change.type !== 'position' || !change.position) continue;
        const group = state.groups.get(change.id);
        if (!group) {
          simulation.dispatch({ type: 'moveNode', nodeId: change.id, position: change.position });
          continue;
        }
        // Moving a stack or a frame moves every member (the frame sits around them).
        const { x, y } = change.position;
        const position = group.expanded
          ? { x: x + FRAME_PADDING, y: y + FRAME_PADDING + FRAME_HEADER }
          : { x, y };
        simulation.dispatch({ type: 'moveGroup', groupId: group.id, position });
      }
      setNodes((previous) => applyNodeChanges(changes, previous));
    },
    [simulation],
  );

  const onEdgesChange = useCallback((changes: EdgeChange[]) => {
    setEdges((previous) => applyEdgeChanges(changes, previous));
  }, []);

  const onConnect = useCallback(
    (connection: Connection) => {
      simulation.dispatch({ type: 'connect', source: connection.source, target: connection.target });
    },
    [simulation],
  );

  // A wire must join an output and an input of the same protocol (D023; same shape and color, D032).
  const isValidConnection = useCallback<IsValidConnection>(
    (connection) => {
      const state = simulation.getState();
      const target = representative(state, connection.target);
      if (!target || connection.sourceHandle !== getDefinition(target.type).input) return false;
      return canWire(state, connection.source, connection.target).ok;
    },
    [simulation],
  );

  const onNodesDelete = useCallback(
    (deleted: DiagramFlowNode[]) => {
      for (const node of deleted) {
        if (node.type === 'infra') simulation.dispatch({ type: 'removeNode', nodeId: node.id });
      }
    },
    [simulation],
  );

  // Keep replication lines the engine would refuse to remove (an app wired to both clusters).
  const onBeforeDelete = useCallback(
    async ({ nodes: doomedNodes, edges: doomedEdges }: { nodes: DiagramFlowNode[]; edges: Edge[] }) => {
      const state = simulation.getState();
      const removedNodes = new Set(doomedNodes.map((node) => node.id));
      return {
        nodes: doomedNodes,
        edges: doomedEdges.filter((edge) => {
          const replica = linkReplica(edge);
          if (replica === null) return true;
          // Replication lines are derived: a deleted node's lines go away on their own. Unlinking
          // here would wrongly detach the replica of a deleted primary.
          if (removedNodes.has(edge.source) || removedNodes.has(edge.target)) return false;
          return canUnlink(state, replica).ok;
        }),
      };
    },
    [simulation],
  );

  // Deleting a replication line detaches its replica from the cluster (D031). Deleting a group's
  // wire deletes it from every member (D065): the engine fans one out to all.
  const removeEdge = useCallback(
    (edge: Edge) => {
      const replica = linkReplica(edge);
      const [edgeId] = wireEdgeIds(edge);
      if (replica !== null) simulation.dispatch({ type: 'unlink', nodeId: replica });
      else if (edgeId !== undefined) simulation.dispatch({ type: 'disconnect', edgeId });
    },
    [simulation],
  );

  const onEdgesDelete = useCallback(
    (deleted: Edge[]) => {
      // Wires of a deleted node are already gone; the command then fails harmlessly.
      for (const edge of deleted) removeEdge(edge);
    },
    [removeEdge],
  );

  const onEdgeClick = useCallback<EdgeMouseHandler>(
    (event, edge) => {
      if (edge.type === 'stale') return; // a ghost path can't be deleted (D041)
      setClickedWire({
        edgeId: edge.id,
        // React Flow snaps to a 15 px grid by default; the button must sit at the exact click point.
        point: screenToFlowPosition({ x: event.clientX, y: event.clientY }, { snapToGrid: false }),
      });
    },
    [screenToFlowPosition],
  );
  const dismissWire = useCallback(() => setClickedWire(null), []);

  const deleteClickedWire = useCallback(() => {
    const edge = clickedWire && edges.find((candidate) => candidate.id === clickedWire.edgeId);
    if (edge) removeEdge(edge);
    setClickedWire(null);
  }, [clickedWire, edges, removeEdge]);

  // Escape closes the delete button; it also goes away if the wire disappears (e.g. node deleted).
  useEffect(() => {
    if (!clickedWire) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setClickedWire(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clickedWire]);
  // A loaded world (save, Reset, Clear) closes the delete button too (D029).
  useOnWorldLoaded(dismissWire);
  const wireExists = clickedWire !== null && edges.some((edge) => edge.id === clickedWire.edgeId);
  const clickedEdge = clickedWire && edges.find((edge) => edge.id === clickedWire.edgeId);
  // A group's wire shows the members' summed rate (D065).
  const wireRate = (rates: ReadonlyMap<string, number>) =>
    clickedEdge?.type === 'wire'
      ? wireEdgeIds(clickedEdge).reduce((sum, id) => sum + (rates.get(id) ?? 0), 0)
      : null;
  const wireRequestRate = wireRate(simulation.getState().edgeRates);
  // EXPERIMENT (I-130): responses coming back over the wire.
  const wireResponseRate = wireRate(simulation.getState().edgeResponseRates);
  // A replication line's stream (D095): WAL for Postgres, the binlog for MySQL.
  const streamText = (() => {
    const replica = linkReplica(clickedEdge ?? undefined);
    if (replica === null) return null;
    const state = simulation.getState();
    if (state.nodes.get(replica)?.type === 'elasticsearch') return 'Cluster transport (port 9300)';
    const log = state.nodes.get(replica)?.type === 'mysql' ? 'Replication Binlog' : 'Replication WAL';
    return `${log} ${Math.round(state.replicationRates.get(replica) ?? 0)}/s`;
  })();
  const wireRefusal = (() => {
    const replica = linkReplica(edges.find((edge) => edge.id === clickedWire?.edgeId));
    if (replica === null) return null;
    const check = canUnlink(simulation.getState(), replica);
    return check.ok ? null : check.error;
  })();

  // Double-click kills a node or restarts it (D116), and expands a stack (D067).
  const onNodeDoubleClick = useCallback<NodeMouseHandler<DiagramFlowNode>>(
    (_event, flowNode) => {
      if (flowNode.type === 'groupStack') {
        simulation.dispatch({ type: 'setGroupExpanded', groupId: flowNode.id, expanded: true });
        return;
      }
      if (flowNode.type !== 'infra') return;
      const node = simulation.getState().nodes.get(flowNode.id);
      if (!node) return;
      if (node.up) simulation.dispatch({ type: 'setNodeUp', nodeId: node.id, up: false });
      else if (node.type !== 'website') simulation.dispatch({ type: 'setNodeUp', nodeId: node.id, up: true });
    },
    [simulation],
  );

  const onSelectionChange = useCallback<OnSelectionChangeFunc>(
    ({ nodes: selected }) => {
      onSelectNode(selected[0]?.id ?? null);
      const ids = selected.map((node) => node.id);
      setSelectedItems((previous) => (previous.join(',') === ids.join(',') ? previous : ids));
      setGroupError(null);
    },
    [onSelectNode],
  );

  // Group the selected nodes and groups (D068). Refused with the reason when they differ (D064).
  const groupSelection = useCallback(() => {
    const result = simulation.dispatch({ type: 'group', items: selectedItems });
    setGroupError(result.ok ? null : result.error);
    if (result.ok && selectedItems[0] !== undefined) arrangeClusterGroupOf(simulation, selectedItems[0]);
  }, [simulation, selectedItems]);
  useEffect(() => {
    if (selectedItems.length < 2) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'g') return;
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select')) return;
      event.preventDefault();
      groupSelection();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedItems, groupSelection]);

  // Dragging a node onto an identical one groups them (D068); onto a group, it joins (D069); a
  // member dragged out of its frame leaves (D070).
  const flowPoint = useCallback(
    (event: { clientX?: number; clientY?: number }) =>
      event.clientX === undefined || event.clientY === undefined
        ? null
        : screenToFlowPosition({ x: event.clientX, y: event.clientY }, { snapToGrid: false }),
    [screenToFlowPosition],
  );
  const onNodeDragStart = useCallback<OnNodeDrag<DiagramFlowNode>>(
    (_event, node, dragged) => {
      if (dragged.length !== 1 || node.type !== 'infra') return;
      if (groupOfNode(simulation.getState().groups, node.id)) {
        setFrozen({ nodeId: node.id, position: { ...node.position } });
      }
    },
    [simulation],
  );
  const onNodeDrag = useCallback<OnNodeDrag<DiagramFlowNode>>(
    (event, node, dragged) => {
      const point = flowPoint(event);
      const intent =
        point && dragged.length === 1 ? dropIntent(simulation.getState(), node, point, frozen) : null;
      setDropHint((previous) => (previous?.key === intent?.key ? previous : intent));
    },
    [simulation, flowPoint, frozen],
  );
  const onNodeDragStop = useCallback<OnNodeDrag<DiagramFlowNode>>(
    (event, node, dragged) => {
      const point = flowPoint(event);
      const state = simulation.getState();
      const intent = point && dragged.length === 1 ? dropIntent(state, node, point, frozen) : null;
      setFrozen(null);
      setDropHint(null);
      if (!intent) return;
      if (intent.action === 'leave') {
        simulation.dispatch({ type: 'leaveGroup', nodeId: node.id });
        return;
      }
      if (intent.error !== null) return;
      // The newcomer goes under the target's members, so the expanded frame reads as a column.
      const slot = slotUnder(state, intent.targetMembers);
      if (node.type === 'groupStack')
        simulation.dispatch({ type: 'moveGroup', groupId: node.id, position: slot });
      else simulation.dispatch({ type: 'moveNode', nodeId: node.id, position: slot });
      const result = simulation.dispatch({ type: 'group', items: [intent.targetId, node.id] });
      // A cluster group is then laid out so its cluster lines show when expanded (D097).
      if (result.ok) arrangeClusterGroupOf(simulation, intent.targetId);
    },
    [simulation, flowPoint, frozen],
  );

  const onDragOver = useCallback((event: DragEvent) => {
    if (!isComponentDrag(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }, []);

  const onDrop = useCallback(
    (event: DragEvent) => {
      const drag = readComponentDrag(event);
      if (!drag) return;
      event.preventDefault();
      const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      const position = { x: point.x - NODE_WIDTH / 2, y: point.y - NODE_HEIGHT / 2 };
      // A website runs on no VM (D039): placed at once. Everything else asks for its host (D035).
      if (drag.componentType === 'website') {
        simulation.dispatch({ type: 'addNode', ...drag, position });
        return;
      }
      const bounds = containerRef.current?.getBoundingClientRect();
      const screen = { x: event.clientX - (bounds?.left ?? 0), y: event.clientY - (bounds?.top ?? 0) };
      setPendingDrop({ drag, position, screen });
    },
    [simulation, screenToFlowPosition],
  );

  const placePending = useCallback(
    (host: string) => {
      if (!pendingDrop) return;
      simulation.dispatch({ type: 'addNode', ...pendingDrop.drag, position: pendingDrop.position, host });
      setPendingDrop(null);
    },
    [simulation, pendingDrop],
  );
  const cancelPending = useCallback(() => setPendingDrop(null), []);
  useOnWorldLoaded(cancelPending);

  return (
    <div ref={containerRef} className={styles.container} onDragOver={onDragOver} onDrop={onDrop}>
      <ReactFlow<DiagramFlowNode>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        isValidConnection={isValidConnection}
        onNodesDelete={onNodesDelete}
        onBeforeDelete={onBeforeDelete}
        onEdgesDelete={onEdgesDelete}
        onNodeDoubleClick={onNodeDoubleClick}
        onNodeDragStart={onNodeDragStart}
        onNodeDrag={onNodeDrag}
        onNodeDragStop={onNodeDragStop}
        elevateNodesOnSelect={false}
        onEdgeClick={onEdgeClick}
        onPaneClick={dismissWire}
        onNodeClick={dismissWire}
        onSelectionChange={onSelectionChange}
        deleteKeyCode={DELETE_KEYS}
        zoomOnDoubleClick={false}
        minZoom={0.1}
        {...viewport}
        colorMode="dark"
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} color="var(--color-grid)" />
        <Controls position="top-left" showInteractive={false} />
      </ReactFlow>
      <PacketLayer />
      {dropHint && <DropHint intent={dropHint} />}
      {selectedItems.length >= 2 && (
        <div className={styles.groupBar} role="toolbar" aria-label="Selection">
          <span className={groupError ? styles.groupBarError : styles.groupBarText}>
            {groupError ?? `${selectedItems.length} selected`}
          </span>
          <button
            type="button"
            className={controls.button}
            title="Group them: identical components shown as one stack (Ctrl+G)"
            onClick={groupSelection}
          >
            Group
          </button>
        </div>
      )}
      <LinkDragLayer containerRef={containerRef} />
      {clickedWire && wireExists && (
        <WirePopup
          point={clickedWire.point}
          requestRate={wireRequestRate}
          responseRate={wireResponseRate}
          streamText={streamText}
          onDelete={deleteClickedWire}
          refusal={wireRefusal}
        />
      )}
      {pendingDrop && (
        <div className={styles.hostPicker} style={pickerPosition(pendingDrop.screen, containerRef.current)}>
          <HostPicker
            componentName={
              pendingDrop.drag.layer === undefined
                ? getDefinition(pendingDrop.drag.componentType).displayName
                : lbLayerName(pendingDrop.drag.layer)
            }
            onPick={placePending}
            onCancel={cancelPending}
          />
        </div>
      )}
      <CardLayer selectedId={selectedNodeId} pinnedIds={pinnedNodeIds} renderCard={renderCard} />
    </div>
  );
}

/** What dropping a dragged node or stack right now would do (D068 to D070). */
type DropIntent = { readonly key: string; readonly rect: Rect; readonly label: string } & (
  | { readonly action: 'leave' }
  | {
      readonly action: 'group';
      readonly targetId: string;
      /** The target's members (or the target alone), to place the newcomer under them. */
      readonly targetMembers: readonly NodeId[];
      /** Why it can't group, or null if it can. */
      readonly error: string | null;
    }
);

function dropIntent(
  state: ReadonlySimState,
  node: DiagramFlowNode,
  point: XYPosition,
  frozen: FrozenMember,
): DropIntent | null {
  if (node.type === 'groupFrame') return null; // moving a whole expanded group
  const ownGroup =
    node.type === 'groupStack' ? state.groups.get(node.id) : groupOfNode(state.groups, node.id);
  if (node.type === 'infra' && ownGroup) {
    const frame = frameRect(state, ownGroup, frozen);
    if (contains(frame, point)) return null;
    return { key: `leave:${ownGroup.id}`, rect: frame, label: `Leave ${ownGroup.name}`, action: 'leave' };
  }
  const ignore = new Set<string>([node.id, ...(ownGroup?.members ?? [])]);
  const target = dropCandidateAt(state, point, ignore);
  if (!target) return null;
  const targetGroup = state.groups.get(target.id) ?? groupOfNode(state.groups, target.id);
  const check = canGroup(state, [target.id, node.id]);
  const label = check.ok
    ? targetGroup
      ? `${node.type === 'groupStack' ? 'Merge into' : 'Join'} ${targetGroup.name}`
      : `Group with ${state.nodes.get(target.id)?.label ?? target.id}`
    : check.error;
  return {
    key: `group:${target.id}:${check.ok}`,
    rect: targetGroup?.expanded ? frameRect(state, targetGroup) : target.rect,
    label,
    action: 'group',
    targetId: target.id,
    targetMembers: targetGroup ? targetGroup.members : [target.id],
    error: check.ok ? null : check.error,
  };
}

const selectTransform = (state: ReactFlowState) => state.transform;

/** Outline on what the dragged node would group with, green or red with the reason (D068). */
function DropHint({ intent }: { intent: DropIntent }) {
  const [x, y, zoom] = useStore(selectTransform);
  const refused = intent.action === 'group' && intent.error !== null;
  return (
    <div
      className={cx(styles.dropHint, (refused || intent.action === 'leave') && styles.dropHintRefused)}
      style={{
        transform: `translate(${intent.rect.x * zoom + x}px, ${intent.rect.y * zoom + y}px)`,
        width: intent.rect.width * zoom,
        height: intent.rect.height * zoom,
      }}
    >
      <span className={styles.dropHintLabel}>{intent.label}</span>
    </div>
  );
}

/** Popover at the drop point (D039), kept inside the diagram. */
function pickerPosition(point: XYPosition, container: HTMLElement | null): CSSProperties {
  const width = container?.clientWidth ?? Infinity;
  const height = container?.clientHeight ?? Infinity;
  // Just below-right of the cursor, so the pointer doesn't sit on an option.
  const left = Math.max(8, Math.min(point.x + 12, width - PICKER_WIDTH - 8));
  const top = Math.max(8, Math.min(point.y + 12, height - PICKER_MAX_HEIGHT - 8));
  return { transform: `translate(${left}px, ${top}px)` };
}

/** Matches HostPicker.module.css (width) and a generous height, to keep the popover on screen. */
const PICKER_WIDTH = 240;
const PICKER_MAX_HEIGHT = 340;
