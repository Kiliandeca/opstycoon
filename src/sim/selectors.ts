import { isSql } from './clusters';
import { outputProtocols } from './components/registry';
import { isRunning } from './vms';
import type { NodeId, Protocol, ReadonlySimNode, ReadonlySimState, SqlEngine } from './types';

export type DatabaseClusterStatus =
  | { readonly status: 'healthy' }
  /** No running primary: writes fail until the player promotes a replica (D031). */
  | { readonly status: 'noPrimary'; readonly canPromote: boolean };

export type NamedClusterStatus = DatabaseClusterStatus & {
  readonly cluster: string;
  readonly engine: SqlEngine;
};

/** Primary status of every SQL cluster, sorted by name, for banners and inspectors. */
export function databaseClusters(state: ReadonlySimState): NamedClusterStatus[] {
  const engines = new Map<string, SqlEngine>();
  for (const node of state.nodes.values()) if (isSql(node)) engines.set(node.cluster, node.type);
  return [...engines]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([cluster, engine]) => ({ cluster, engine, ...databaseClusterStatus(state, cluster) }));
}

/** Primary status of one SQL cluster. */
export function databaseClusterStatus(state: ReadonlySimState, cluster: string): DatabaseClusterStatus {
  const members = [...state.nodes.values()].filter(isSql).filter((n) => n.cluster === cluster);
  if (members.some((db) => db.role === 'primary' && isRunning(state, db))) return { status: 'healthy' };
  const canPromote = members.some((db) => db.role === 'replica' && isRunning(state, db));
  return { status: 'noPrimary', canPromote };
}

/** True if at least one load balancer currently routes around this node. */
export function isMarkedUnhealthy(state: ReadonlySimState, nodeId: NodeId): boolean {
  for (const node of state.nodes.values()) {
    if (node.type === 'loadBalancer' && node.backends[nodeId]?.healthy === false) return true;
  }
  return false;
}

/** Share of requests served in the last metrics window, or null without traffic. */
export function availability(state: ReadonlySimState): number | null {
  const { servedPerSecond, failedPerSecond } = state.metrics;
  const total = servedPerSecond + failedPerSecond;
  return total > 0 ? servedPerSecond / total : null;
}

export function findNode(state: ReadonlySimState, nodeId: NodeId | null): ReadonlySimNode | undefined {
  return nodeId ? state.nodes.get(nodeId) : undefined;
}

/**
 * The outputs a node shows, in order (D023). An app server shows only what its application uses
 * (D051): its SQL engine, then Redis if the app uses it. Without a website it shows them all.
 */
export function nodeOutputs(state: ReadonlySimState, node: ReadonlySimNode): Protocol[] {
  const all = outputProtocols(node.type);
  if (node.type !== 'appServer' || node.websiteId === null) return all;
  const website = state.nodes.get(node.websiteId);
  if (website?.type !== 'website') return all;
  const { sql, redis, search } = website.app;
  return all.filter(
    (protocol) =>
      protocol === sql ||
      (protocol === 'redis' && redis !== 'none') ||
      (protocol === 'elasticsearch' && search),
  );
}
