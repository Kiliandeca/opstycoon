import {
  Handle,
  Position,
  useConnection,
  useUpdateNodeInternals,
  type ConnectionState,
  type InternalNode,
  type NodeProps,
} from '@xyflow/react';
import { memo, useEffect, type CSSProperties, type PointerEvent } from 'react';
import {
  canLinkEnds,
  canWire,
  getDefinition,
  isSql,
  nodeOutputs,
  type NodeId,
  type Protocol,
  type SqlEngine,
} from '../../sim';
import { cx } from '../classNames';
import { useDebugActions } from '../displaySettings';
import { COMPONENT_STYLE, PROTOCOL_STYLE, type PortShape } from '../presenters/componentStyle';
import { presentNode } from '../presenters/nodePresenter';
import { useSimulation, useFlashWhenDone } from '../simulation/hooks';
import type { RestartTarget } from '../simulation/restart';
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
import { ActionButton } from './ActionButton';
import { NodePromoteButton } from './NodePromoteButton';
import { NodeUpdateButton } from './NodeUpdateButton';
import { RestartButton, StartingButton } from './RestartButton';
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
  const debug = useDebugActions();
  // React Flow measures ports once: re-measure when they change, e.g. a loaded save gives a node
  // with the same id other outputs, so wires to the new ones can attach.
  const updateNodeInternals = useUpdateNodeInternals();
  const portsKey = node
    ? `${getDefinition(node.type).input ?? ''}|${nodeOutputs(state, node).join(',')}`
    : '';
  useEffect(() => updateNodeInternals(data.nodeId), [portsKey, data.nodeId, updateNodeInternals]);
  // A finished start flashes it green: that's when it's really back (D111, D116).
  const justStarted = useFlashWhenDone(node?.starting !== undefined && node.up);
  if (!node) return null;

  const view = presentNode(state, node);
  const definition = getDefinition(node.type);
  const outputs = nodeOutputs(state, node);
  const { tag, accent } = COMPONENT_STYLE[node.type];
  const style = { width: NODE_WIDTH, height: NODE_HEIGHT, '--accent': accent } as CSSProperties;
  // Websites can't crash, so they never need a restart (same rule as the inspector). When the
  // process itself is fine but its VM is down, the button reboots the VM (D038, D116), named by the
  // badge; nothing while it boots.
  const restartable = !node.up && node.type !== 'website';
  const host = view.host;

  const restartTarget: RestartTarget | null = !node.up
    ? restartable
      ? { kind: 'node', id: node.id }
      : null
    : view.hostDown && host && !host.booting && !host.stopping
      ? { kind: 'vm', id: host.id }
      : null;

  return (
    <div
      className={cx(
        styles.node,
        styles[view.tone],
        selected && styles.selected,
        acceptsLink && styles.linkTarget,
        justStarted && styles.repaired,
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
        {view.clusterHealth !== null && (
          <span
            className={cx(styles.health, styles[view.clusterHealth])}
            role="img"
            aria-label={`Cluster health: ${view.clusterHealth}`}
            title={`Cluster health: ${view.clusterHealth}`}
          />
        )}
      </div>
      <div className={styles.footer}>
        {view.badges
          .filter(
            (badge) => !(restartable && (badge === 'down' || badge === 'stopped' || badge === 'crashed')),
          )
          .map((badge) => (
            <span key={badge} className={styles.badge}>
              {badge}
            </span>
          ))}
        <span className={styles.stats}>{view.stats}</span>
        <NodeUpdateButton nodes={[node]} />
        <NodePromoteButton nodes={[node]} />
        {/* A debug aid (D187), not in production builds. */}
        {debug && node.type === 'website' && (
          <ActionButton
            look="debug"
            command={{ type: 'publishRelease', nodeId: node.id }}
            title="Debug: its developers publish their next version now"
          >
            Release
          </ActionButton>
        )}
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
      {(view.starting || view.moving) && <StartingButton nodeId={node.id} />}
      {restartTarget && (
        <RestartButton
          target={restartTarget}
          label={
            restartTarget.kind === 'vm'
              ? host?.stopped
                ? 'Start VM'
                : 'Reboot VM'
              : node.stopped
                ? 'Start'
                : 'Restart'
          }
          calm={view.tone === 'stopped'}
          title={
            restartTarget.kind === 'vm' && host
              ? `${host.stopped ? 'Start' : 'Reboot'} VM ${host.name}: it boots, then everything on it starts`
              : undefined
          }
        />
      )}
      {(isSql(node) || node.type === 'elasticsearch') && (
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
export function LinkStarter({
  nodeId,
  engine,
}: {
  /** A node, or a collapsed cluster group (D096). */
  nodeId: string;
  engine: SqlEngine | 'elasticsearch';
}) {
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
      title={
        engine === 'elasticsearch'
          ? 'Cluster: drag onto another Elasticsearch node to make it join this cluster'
          : `Replication: drag onto another ${getDefinition(engine).displayName} to make it a replica of this cluster`
      }
      onPointerDown={start}
    />
  );
}

/** True while a replication link is dragged from another node that this node may join (D031). */
function useAcceptsLink(nodeId: NodeId): boolean {
  const simulation = useSimulation();
  const from = useLinkDragSource();
  if (from === null || from === nodeId) return false;
  return canLinkEnds(simulation.getState(), from, nodeId).ok;
}

/**
 * Invisible handles at the node center. Replication lines are React Flow edges (so they can be
 * clicked and deleted) and need handles to attach to; LinkEdge draws them border to border.
 */
export function LinkAnchors() {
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
