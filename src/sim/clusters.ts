import { markChanged } from './changes';
import type { DeepReadonly, NodeId, ReadonlySimState, SimNode, SimState, SqlEngine, SqlNode } from './types';

// SQL clusters (D031, D051): nodes sharing a cluster name, like the members of one Patroni `scope`.
// The player builds them by linking; the replication lines drawn are derived from roles. Postgres
// and MySQL clusters work the same way; a cluster holds one engine.

type View = DeepReadonly<Pick<SimState, 'nodes' | 'outgoing'>>;

/** Component types that are SQL databases (D051). */
export const SQL_TYPES: readonly SqlEngine[] = ['postgres', 'mysql'];

export function isSql(node: SimNode): node is SqlNode;
export function isSql(node: DeepReadonly<SimNode>): node is DeepReadonly<SqlNode>;
export function isSql(node: DeepReadonly<SimNode>): boolean {
  return node.type === 'postgres' || node.type === 'mysql';
}

/** SQL nodes of the named cluster, in creation order. */
export function clusterMembers(state: SimState, cluster: string): SqlNode[] {
  const members: SqlNode[] = [];
  for (const node of state.nodes.values()) {
    if (isSql(node) && node.cluster === cluster) members.push(node);
  }
  return members;
}

/** Names of the clusters an app server is wired to (normally zero or one: an app uses one cluster). */
export function clustersOfApp(state: View, appId: NodeId): Set<string> {
  const clusters = new Set<string>();
  for (const id of state.outgoing.get(appId) ?? []) {
    const node = state.nodes.get(id);
    if (node && isSql(node)) clusters.add(node.cluster);
  }
  return clusters;
}

/** A cluster name not used yet: cluster-1, cluster-2... */
export function newClusterName(state: View): string {
  const used = new Set<string>();
  for (const node of state.nodes.values()) if (isSql(node)) used.add(node.cluster);
  let index = 1;
  while (used.has(`cluster-${index}`)) index++;
  return `cluster-${index}`;
}

/**
 * Move a SQL node into a cluster. It becomes a replica if that cluster has a primary (it is
 * re-cloned from it, like pg_basebackup or a MySQL clone); otherwise it keeps its role.
 */
export function joinCluster(state: SimState, node: SqlNode, cluster: string): void {
  const hasPrimary = clusterMembers(state, cluster).some((db) => db.id !== node.id && db.role === 'primary');
  node.cluster = cluster;
  // It follows another cluster now: a promotion in progress no longer makes sense.
  delete node.promoting;
  if (hasPrimary) node.role = 'replica';
  markChanged(state, node);
}

/**
 * One drawn cluster line. SQL: WAL (Postgres) or the binlog (MySQL) streams from `upstream` to
 * `replica` (D031). Elasticsearch: between two nodes of its cluster, every pair (D090);
 * `replica` is the end deleting the line detaches.
 */
export interface ReplicationLink {
  readonly id: string;
  /** The cluster's primary (or elected master), or its first member while it has none. */
  readonly upstream: NodeId;
  readonly replica: NodeId;
}

/**
 * The replication lines of every cluster: a star from the primary to each other member, like
 * Patroni re-pointing replicas at the leader. After a promotion they follow the new primary.
 * A cluster without a primary is drawn from its first member so it still reads as one group.
 */
export function replicationLinks(state: ReadonlySimState): ReplicationLink[] {
  const byCluster = new Map<string, DeepReadonly<SqlNode>[]>();
  const bySearchCluster = new Map<string, NodeId[]>();
  for (const node of state.nodes.values()) {
    if (isSql(node)) byCluster.set(node.cluster, [...(byCluster.get(node.cluster) ?? []), node]);
    if (node.type === 'elasticsearch') {
      bySearchCluster.set(node.cluster, [...(bySearchCluster.get(node.cluster) ?? []), node.id]);
    }
  }
  const links: ReplicationLink[] = [];
  // Elasticsearch nodes all talk to each other (transport port 9300): a line between every pair
  // (D090). Deleting one detaches the end that isn't the master, or the newer of two other nodes.
  for (const [name, members] of bySearchCluster) {
    const master = state.searchClusters.get(name)?.master;
    members.forEach((older, i) => {
      for (const newer of members.slice(i + 1)) {
        const [upstream, replica] = newer === master ? [newer, older] : [older, newer];
        links.push({ id: `link:${upstream}:${replica}`, upstream, replica });
      }
    });
  }
  for (const members of byCluster.values()) {
    const upstream = members.find((db) => db.role === 'primary') ?? members[0];
    if (!upstream) continue;
    for (const db of members) {
      if (db.id !== upstream.id) {
        links.push({ id: `link:${upstream.id}:${db.id}`, upstream: upstream.id, replica: db.id });
      }
    }
  }
  return links;
}
