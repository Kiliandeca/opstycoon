import {
  Handle,
  Position,
  useConnection,
  type ConnectionState,
  type InternalNode,
  type NodeProps,
} from '@xyflow/react';
import { memo, type CSSProperties, type MouseEvent, type PointerEvent } from 'react';
import {
  canLink,
  canWire,
  getDefinition,
  isSql,
  nodeOutputs,
  type NodeId,
  type Protocol,
  type SqlEngine,
} from '../../sim';
import { cx } from '../classNames';
import { COMPONENT_STYLE, PROTOCOL_STYLE, type PortShape } from '../presenters/componentStyle';
import { presentNode } from '../presenters/nodePresenter';
import { useSimulation } from '../simulation/hooks';
import type { InfraFlowNode } from './flowMapping';
import {
  INPUT_OFFSET,
  NODE_HEIGHT,
  NODE_WIDTH,
  PORT_CIRCLE_DIAMETER,
  PORT_DIAMOND_BOX,
  PORT_SQUARE_SIDE,
  PORT_TRIANGLE_CENTROID_SHIFT,
  PORT_TRIANGLE_HEIGHT,
  PORT_TRIANGLE_SIDE,
  outputOffset,
} from './geometry';
import { setLinkDrag, useLinkDragSource } from './linkDrag';
import styles from './InfraNode.module.css';

/**
 * One infrastructure component on the diagram. Reads live state; it re-renders when `data.rev`
 * changes (see flowMapping.ts), so unchanged nodes cost nothing.
 */
function InfraNodeView({ data, selected }: NodeProps<InfraFlowNode>) {
  const simulation = useSimulation();
  const state = simulation.getState();
  const acceptsLink = useAcceptsLink(data.nodeId);
  const node = state.nodes.get(data.nodeId);
  if (!node) return null;

  const view = presentNode(state, node);
  const definition = getDefinition(node.type);
  const outputs = nodeOutputs(state, node);
  const { tag, accent } = COMPONENT_STYLE[node.type];
  const style = { width: NODE_WIDTH, height: NODE_HEIGHT, '--accent': accent } as CSSProperties;
  // Websites can't break, so they never need a repair (same rule as the inspector). When the
  // process itself is fine but its VM is down, the button repairs the VM (D038), named by the badge.
  const repairable = !node.up && node.type !== 'website';
  const host = view.host;

  const repair = (event: MouseEvent) => {
    // Repairing must not also select the node or reach the double-click toggle.
    event.stopPropagation();
    if (!node.up) simulation.dispatch({ type: 'setNodeUp', nodeId: node.id, up: true });
    else if (host && !host.up) simulation.dispatch({ type: 'setVmUp', vmId: host.id, up: true });
  };

  return (
    <div
      className={cx(
        styles.node,
        styles[view.tone],
        selected && styles.selected,
        acceptsLink && styles.linkTarget,
      )}
      style={style}
    >
      {definition.input !== null && (
        <Port nodeId={node.id} type="target" protocol={definition.input} offset={INPUT_OFFSET} />
      )}
      <div className={styles.header}>
        <span className={styles.tag}>{tag}</span>
        <span className={styles.title}>{view.title}</span>
        {view.subtitle !== null && (
          <span className={styles.subtitle} title={view.subtitle}>
            {view.subtitle}
          </span>
        )}
      </div>
      <div className={styles.footer}>
        {(repairable || view.hostDown) && (
          <button
            type="button"
            className={cx(styles.repair, 'nodrag', 'nopan')}
            onClick={repair}
            onDoubleClick={(event) => event.stopPropagation()}
            title={view.hostDown && host ? `Repair VM ${host.name}: everything on it comes back` : undefined}
          >
            {view.hostDown ? 'Repair VM' : 'Repair'}
          </button>
        )}
        {view.badges
          .filter((badge) => !(repairable && badge === 'down'))
          .map((badge) => (
            <span key={badge} className={styles.badge}>
              {badge}
            </span>
          ))}
        <span className={styles.stats}>{view.stats}</span>
      </div>
      {outputs.map((protocol) => (
        <Port
          key={protocol}
          nodeId={node.id}
          type="source"
          protocol={protocol}
          offset={outputOffset(outputs, protocol)}
        />
      ))}
      {isSql(node) && (
        <>
          <LinkAnchors />
          <LinkStarter nodeId={node.id} engine={node.type} />
        </>
      )}
    </div>
  );
}

export const InfraNode = memo(InfraNodeView);

/**
 * Diamond on the right side of a SQL node, shown on hover (D031). Drag it onto another node of the
 * same engine (anywhere on the node): that node joins this cluster as a replica. Not a React Flow
 * handle: the drag is handled by the diagram (LinkDragLayer), since the drop target is the whole node.
 */
function LinkStarter({ nodeId, engine }: { nodeId: NodeId; engine: SqlEngine }) {
  const dragging = useLinkDragSource() === nodeId;
  const start = (event: PointerEvent<HTMLSpanElement>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    setLinkDrag({ from: nodeId, clientX: event.clientX, clientY: event.clientY });
  };
  return (
    <span
      className={cx(styles.linkStarter, dragging && styles.shown, 'nodrag', 'nopan')}
      style={
        {
          width: PORT_DIAMOND_BOX,
          height: PORT_DIAMOND_BOX,
          '--port-color': PROTOCOL_STYLE[engine].color,
        } as CSSProperties
      }
      title={`Replication: drag onto another ${getDefinition(engine).displayName} to make it a replica of this cluster`}
      onPointerDown={start}
    />
  );
}

/** True while a replication link is dragged from another node that this node may join (D031). */
function useAcceptsLink(nodeId: NodeId): boolean {
  const simulation = useSimulation();
  const from = useLinkDragSource();
  if (from === null || from === nodeId) return false;
  return canLink(simulation.getState(), from, nodeId).ok;
}

/**
 * Invisible handles at the node center. Replication lines are React Flow edges (so they can be
 * clicked and deleted) and need handles to attach to; LinkEdge draws them border to border.
 */
function LinkAnchors() {
  return (
    <>
      <Handle
        id="replication"
        type="target"
        position={Position.Top}
        className={styles.anchor}
        isConnectable={false}
      />
      <Handle
        id="replication"
        type="source"
        position={Position.Top}
        className={styles.anchor}
        isConnectable={false}
      />
    </>
  );
}

/** Optically equal port sizes, all derived from the square (see geometry.ts). */
const PORT_BOX: Readonly<Record<PortShape, { width: number; height: number; shift: number }>> = {
  square: { width: PORT_SQUARE_SIDE, height: PORT_SQUARE_SIDE, shift: 0 },
  circle: { width: PORT_CIRCLE_DIAMETER, height: PORT_CIRCLE_DIAMETER, shift: 0 },
  triangle: { width: PORT_TRIANGLE_SIDE, height: PORT_TRIANGLE_HEIGHT, shift: PORT_TRIANGLE_CENTROID_SHIFT },
};

interface PortProps {
  /** The node, or the group for a collapsed group's stack (D065). */
  readonly nodeId: NodeId;
  readonly type: 'source' | 'target';
  readonly protocol: Protocol;
  /** Vertical position as a fraction of the node height. */
  readonly offset: number;
}

/**
 * One input or output (D023). Its id is the protocol. The shape is the protocol's family (D032):
 * circle for HTTP, square for data stores (Postgres, MySQL, Redis); the color tells which protocol.
 */
export function Port({ nodeId, type, protocol, offset }: PortProps) {
  const { shape, color, label } = PROTOCOL_STYLE[protocol];
  const { width, height, shift } = PORT_BOX[shape];
  const accepts = useAcceptsWireInProgress(nodeId, type, protocol);
  const top = `calc(${offset * 100}% - ${shift}px)`;
  return (
    <>
      {accepts && (
        <span
          className={cx(styles.portHalo, type === 'target' ? styles.haloLeft : styles.haloRight)}
          style={{ top: `${offset * 100}%`, '--port-color': color } as CSSProperties}
          aria-hidden="true"
        />
      )}
      <Handle
        id={protocol}
        type={type}
        position={type === 'target' ? Position.Left : Position.Right}
        className={cx(styles.handle, styles[shape])}
        style={
          {
            top,
            width,
            height,
            '--port-color': color,
          } as CSSProperties
        }
        title={`${label} ${type === 'target' ? 'input' : 'output'}`}
      />
    </>
  );
}

/** The wire being dragged, as "node|handle|side", or null. A string so nodes re-render only when it starts or ends. */
const selectWireStart = (connection: ConnectionState<InternalNode>): string | null =>
  connection.inProgress
    ? `${connection.fromNode.id}|${connection.fromHandle.id ?? ''}|${connection.fromHandle.type}`
    : null;

/**
 * True while the player drags a wire that this port would accept (D025): the other end has the
 * same protocol and the wiring rules allow it (e.g. not a second SQL cluster).
 */
function useAcceptsWireInProgress(nodeId: NodeId, type: 'source' | 'target', protocol: Protocol): boolean {
  const simulation = useSimulation();
  const start = useConnection(selectWireStart);
  if (start === null) return false;
  const [fromNode = '', fromProtocol, fromSide] = start.split('|');
  if (fromSide === type || fromProtocol !== protocol || fromNode === nodeId) return false;
  const [source, target] = type === 'target' ? [fromNode, nodeId] : [nodeId, fromNode];
  return canWire(simulation.getState(), source, target).ok;
}
