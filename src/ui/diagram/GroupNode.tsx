import type { NodeProps } from '@xyflow/react';
import { memo, type CSSProperties, type MouseEvent } from 'react';
import { getDefinition, isSql, nodeOutputs } from '../../sim';
import { cx } from '../classNames';
import { COMPONENT_STYLE } from '../presenters/componentStyle';
import { MAX_CLUSTER_DOTS, MAX_HEALTH_DOTS, presentGroup } from '../presenters/groupPresenter';
import { useSimulation } from '../simulation/hooks';
import type { FrameFlowNode, GroupFlowNode } from './flowMapping';
import { INPUT_OFFSET, outputOffset } from './geometry';
import { STACK_BACK_CARDS, STACK_OFFSET } from './groupLayout';
import { LinkAnchors, LinkStarter, Port } from './InfraNode';
import { ReplicaStepper } from './ReplicaStepper';
import { STACK_HEIGHT, STACK_WIDTH } from './nodeSize';
import { NodePromoteButton } from './NodePromoteButton';
import { NodeUpdateButton } from './NodeUpdateButton';
import nodeStyles from './InfraNode.module.css';
import styles from './GroupNode.module.css';

/**
 * A collapsed group (D066, D195): a bigger card than its members', with up to two offset cards
 * behind it, its summed traffic, then a health dot per member and their count. A back card turns red when some members are down; the front card
 * when all are. Its ports stand for every member: a wire drawn here goes to all of them (D065).
 */
function GroupNodeView({ data, selected }: NodeProps<GroupFlowNode>) {
  const simulation = useSimulation();
  const state = simulation.getState();
  const group = state.groups.get(data.groupId);
  const view = group && presentGroup(state, group);
  // A cluster group shows its primary or master in front (D096).
  const first = view?.front?.node;
  if (!group || !view || !first) return null;

  const definition = getDefinition(first.type);
  const outputs = nodeOutputs(state, first);
  const { tag, accent } = COMPONENT_STYLE[first.type];
  const count = view.members.length;
  const backCards = Math.min(STACK_BACK_CARDS, count - 1);
  const style = { width: STACK_WIDTH, height: STACK_HEIGHT, '--accent': accent } as CSSProperties;
  const expand = (event: MouseEvent) => {
    event.stopPropagation();
    simulation.dispatch({ type: 'setGroupExpanded', groupId: group.id, expanded: true });
  };

  return (
    <div className={styles.stack} style={style}>
      {Array.from({ length: backCards }, (_, i) => backCards - i).map((depth) => (
        <div
          key={depth}
          className={cx(styles.backCard, depth === 1 && view.tone === 'warning' && styles.backCardDown)}
          style={{ transform: `translate(${depth * STACK_OFFSET}px, ${-depth * STACK_OFFSET}px)` }}
          aria-hidden="true"
        />
      ))}
      <div
        className={cx(
          nodeStyles.node,
          styles.front,
          view.tone === 'down' && nodeStyles.down,
          selected && nodeStyles.selected,
        )}
        style={{ '--accent': accent } as CSSProperties}
      >
        {definition.input !== null && (
          <Port nodeId={group.id} type="target" protocol={definition.input} offset={INPUT_OFFSET} />
        )}
        <div className={nodeStyles.header}>
          <span className={nodeStyles.tag}>{tag}</span>
          <span className={cx(nodeStyles.title, styles.title)} title={view.name}>
            {view.name}
          </span>
          {view.clusterHealth !== null && (
            <span
              className={cx(nodeStyles.health, nodeStyles[view.clusterHealth])}
              role="img"
              aria-label={`Cluster health: ${view.clusterHealth}`}
              title={`Cluster health: ${view.clusterHealth}`}
            />
          )}
          <button
            type="button"
            className={cx(styles.chevron, 'nodrag', 'nopan')}
            title="Expand: show the members"
            aria-label={`Expand ${view.name}`}
            onClick={expand}
            onDoubleClick={(event) => event.stopPropagation()}
          >
            ▸
          </button>
        </div>
        <div className={nodeStyles.footer}>
          <span className={nodeStyles.stats} title={view.stats}>
            {view.stats}
          </span>
          <NodeUpdateButton nodes={view.members.map((member) => member.node)} />
          <NodePromoteButton nodes={view.members.map((member) => member.node)} />
        </div>
        <div className={cx(nodeStyles.footer, styles.members)}>
          <Health
            running={view.running}
            members={view.members.map((member) => member.view.running)}
            maxDots={view.roles === null ? MAX_HEALTH_DOTS : MAX_CLUSTER_DOTS}
          />
          <ReplicaStepper groupId={group.id} />
        </div>
        {outputs.map((protocol) => (
          <Port
            key={protocol}
            nodeId={group.id}
            type="source"
            protocol={protocol}
            offset={outputOffset(outputs, protocol)}
          />
        ))}
        {(isSql(first) || first.type === 'elasticsearch') && (
          <>
            <LinkAnchors />
            <LinkStarter nodeId={group.id} engine={first.type} />
          </>
        )}
      </div>
    </div>
  );
}

export const GroupNode = memo(GroupNodeView);

/** One dot per member (green up, red down), or a count when there are many (D066). */
function Health({
  running,
  members,
  maxDots,
}: {
  running: number;
  members: readonly boolean[];
  maxDots: number;
}) {
  const label = `${running}/${members.length} up`;
  if (members.length > maxDots) {
    return <span className={running < members.length ? styles.countDown : undefined}>{label}</span>;
  }
  return (
    <span className={styles.dots} role="img" aria-label={label} title={label}>
      {members.map((up, i) => (
        <span key={i} className={cx(styles.dot, !up && styles.dotDown)} />
      ))}
    </span>
  );
}

/**
 * An expanded group (D067): a dashed frame behind its members, with the group's name and a
 * chevron to collapse it. Only the header takes the mouse, so wires inside stay clickable; drag
 * the header to move the whole group.
 */
function GroupFrameView({ data, selected }: NodeProps<FrameFlowNode>) {
  const simulation = useSimulation();
  const state = simulation.getState();
  const group = state.groups.get(data.groupId);
  const first = group && state.nodes.get(group.members[0] ?? '');
  if (!group || !first) return null;
  const collapse = (event: MouseEvent) => {
    event.stopPropagation();
    simulation.dispatch({ type: 'setGroupExpanded', groupId: group.id, expanded: false });
  };
  const style = {
    width: data.width,
    height: data.height,
    '--accent': COMPONENT_STYLE[first.type].accent,
  } as CSSProperties;
  return (
    <div className={cx(styles.frame, selected && styles.frameSelected)} style={style}>
      <div className={styles.frameHeader} onDoubleClick={collapse}>
        <span className={styles.frameName}>{group.name}</span>
        <ReplicaStepper groupId={group.id} />
        {/* Top right, where the stack's expand chevron is. */}
        <button
          type="button"
          className={cx(styles.chevron, 'nodrag', 'nopan')}
          title="Collapse into a stack"
          aria-label={`Collapse ${group.name}`}
          onClick={collapse}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          ▾
        </button>
      </div>
    </div>
  );
}

export const GroupFrame = memo(GroupFrameView);
