import {
  getDefinition,
  isSql,
  isUnlocked,
  type Group,
  type IndexHealth,
  type NodeMetrics,
  type ReadonlySimNode,
  type ReadonlySimState,
} from '../../sim';
import {
  presentNode,
  showsForwarded,
  sqlRoleName,
  trafficStats,
  type NodeTone,
  type NodeView,
} from './nodePresenter';

/** Up to this many members, the stack shows one health dot each; above, a count (D066). */
export const MAX_HEALTH_DOTS = 10;
/** Fewer for a cluster group, whose count by role takes more room beside them (D196). */
export const MAX_CLUSTER_DOTS = 4;

export interface GroupMemberView {
  readonly node: ReadonlySimNode;
  readonly view: NodeView;
}

export interface GroupView {
  readonly name: string;
  /** What its members are, e.g. "App server". */
  readonly typeName: string;
  /** App server groups show no forwards (D136). */
  readonly showsForwarded: boolean;
  readonly members: readonly GroupMemberView[];
  /**
   * The member on the front card: a cluster group's primary (SQL) or elected master
   * (Elasticsearch) when it is a member, otherwise the first member (D096).
   */
  readonly front: GroupMemberView | undefined;
  /** A cluster group's members by role, e.g. "1 primary + 2 replicas" or "3 nodes" (D096); else null. */
  readonly roles: string | null;
  /** An Elasticsearch group's cluster health (D094); else null. */
  readonly clusterHealth: IndexHealth | null;
  readonly running: number;
  /**
   * Down when every member is down; warning when some are (D066). A cluster group is also down
   * when its front card's primary or master is (D096).
   */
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
  const front = members.find(({ node }) => isLeader(state, node)) ?? members[0];
  const leaderDown = front !== undefined && isLeader(state, front.node) && !front.view.running;
  return {
    name: group.name,
    typeName: first ? getDefinition(first.type).displayName : 'Group',
    showsForwarded: showsForwarded(first?.type),
    members,
    front,
    roles: rolesOf(members.map(({ node }) => node)),
    clusterHealth: front?.view.clusterHealth ?? null,
    running,
    tone: running === 0 || leaderDown ? 'down' : running < members.length ? 'warning' : 'ok',
    metrics,
    stats: trafficStats(metrics, first?.type),
  };
}

/** What a group has, between its − and + (D195, D196): "3 replicas", "1 primary + 2 replicas", "3 nodes". */
export function replicasText(
  state: ReadonlySimState,
  group: { readonly members: readonly string[] },
): string {
  const nodes = group.members.flatMap((id) => state.nodes.get(id) ?? []);
  return rolesOf(nodes) ?? plural(nodes.length, 'replica');
}

/** What − on a group does (D194): which one goes, and what's left behind. */
export function removeReplicaTitle(state: ReadonlySimState, nodeId: string): string {
  const node = state.nodes.get(nodeId);
  if (!node) return '';
  const vm = node.vmId === null ? undefined : state.vms.get(node.vmId);
  const how = isUnlocked(state, 'rolloutGraceful') ? ' once its requests are done' : '';
  return `Remove ${node.label}${how}.${vm ? ` Its VM ${vm.name} stays, and is still billed.` : ''}`;
}

/** True for a SQL primary or an elected Elasticsearch master (D031, D085). */
function isLeader(state: ReadonlySimState, node: ReadonlySimNode): boolean {
  if (isSql(node)) return node.role === 'primary';
  if (node.type === 'elasticsearch') return state.searchClusters.get(node.cluster)?.master === node.id;
  return false;
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** "1 primary + 2 replicas" (MySQL: "source"), "3 nodes" for Elasticsearch, null for other kinds (D096). */
function rolesOf(members: readonly ReadonlySimNode[]): string | null {
  const first = members[0];
  if (!first) return null;
  if (first.type === 'elasticsearch') return plural(members.length, 'node');
  if (!isSql(first)) return null;
  const primaries = members.filter((node) => isSql(node) && node.role === 'primary').length;
  const replicas = members.length - primaries;
  const parts = [
    primaries > 0 ? plural(primaries, sqlRoleName(first.type, 'primary')) : null,
    replicas > 0 ? plural(replicas, 'replica') : null,
  ];
  return parts.filter((part) => part !== null).join(' + ');
}
