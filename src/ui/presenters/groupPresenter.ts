import {
  getDefinition,
  type Group,
  type NodeMetrics,
  type ReadonlySimNode,
  type ReadonlySimState,
} from '../../sim';
import { presentNode, trafficStats, type NodeTone, type NodeView } from './nodePresenter';

/** Up to this many members, the stack shows one health dot each; above, a count (D066). */
export const MAX_HEALTH_DOTS = 10;

export interface GroupMemberView {
  readonly node: ReadonlySimNode;
  readonly view: NodeView;
}

export interface GroupView {
  readonly name: string;
  /** What its members are, e.g. "App server". */
  readonly typeName: string;
  readonly members: readonly GroupMemberView[];
  readonly running: number;
  /** Down when every member is down; warning when some are (D066). */
  readonly tone: NodeTone;
  /** Summed traffic of the members. */
  readonly metrics: NodeMetrics;
  readonly stats: string;
}

/** Everything the UI shows about a group (D066, D067), derived from simulation state. */
export function presentGroup(
  state: ReadonlySimState,
  group: Readonly<Pick<Group, 'name'>> & { readonly members: readonly string[] },
): GroupView {
  const members = group.members.flatMap((id) => {
    const node = state.nodes.get(id);
    return node ? [{ node, view: presentNode(state, node) }] : [];
  });
  const running = members.filter((member) => member.view.running).length;
  const metrics: NodeMetrics = { servedPerSecond: 0, failedPerSecond: 0, forwardedPerSecond: 0 };
  for (const { node } of members) {
    metrics.servedPerSecond += node.metrics.servedPerSecond;
    metrics.failedPerSecond += node.metrics.failedPerSecond;
    metrics.forwardedPerSecond += node.metrics.forwardedPerSecond;
  }
  const first = members[0]?.node;
  return {
    name: group.name,
    typeName: first ? getDefinition(first.type).displayName : 'Group',
    members,
    running,
    tone: running === 0 ? 'down' : running < members.length ? 'warning' : 'ok',
    metrics,
    stats: trafficStats(metrics),
  };
}
