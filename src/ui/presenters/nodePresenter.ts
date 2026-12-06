import {
  getDefinition,
  isMarkedUnhealthy,
  isRunning,
  isSql,
  SIM_CONFIG,
  writeRatioOf,
  type AppNeeds,
  type AppTraits,
  type NodeMetrics,
  type ReadonlySimNode,
  type ReadonlySimState,
  type SqlEngine,
  type SqlRole,
  type Vm,
} from '../../sim';
import { formatBytes, formatRate, formatUsers } from './format';

export type NodeTone = 'ok' | 'warning' | 'down';

export interface NodeView {
  readonly title: string;
  /**
   * What the node belongs to or needs: an app server's website (D021), a SQL node's cluster (D022),
   * a website's app needs (D051).
   */
  readonly subtitle: string | null;
  readonly typeName: string;
  readonly tone: NodeTone;
  readonly badges: readonly string[];
  /** One-line traffic summary. */
  readonly stats: string;
  /** True if it answers right now: its process and its VM are up. */
  readonly running: boolean;
  /** The VM it runs on (D033), or null for a website. */
  readonly host: Readonly<Vm> | null;
  /** Its own process runs but its VM is down: repairing the VM brings it back (D038). */
  readonly hostDown: boolean;
}

/** Everything the UI shows about a node, derived from simulation state (no React here). */
export function presentNode(state: ReadonlySimState, node: ReadonlySimNode): NodeView {
  const unhealthy = isMarkedUnhealthy(state, node.id);
  const running = isRunning(state, node);
  const host = node.vmId === null ? null : (state.vms.get(node.vmId) ?? null);
  const hostDown = node.up && host !== null && !host.up;
  return {
    title: node.label,
    subtitle: subtitleOf(state, node),
    typeName: getDefinition(node.type).displayName,
    tone: toneOf(node, running, unhealthy),
    badges: badgesOf(node, running, hostDown ? host : null, unhealthy),
    stats: statsOf(node),
    running,
    host,
    hostDown,
  };
}

/** A SQL role in the engine's own words: MySQL calls the primary the source (D051). */
export function sqlRoleName(engine: SqlEngine, role: SqlRole): string {
  return engine === 'mysql' && role === 'primary' ? 'source' : role;
}

const REDIS_USE_TEXT = { none: null, cache: 'Redis cache', store: 'Redis store' } as const;

/** What a website's application needs, short: "MySQL + Redis cache" (D051). */
export function appNeedsText(needs: Readonly<AppNeeds>): string {
  const redis = REDIS_USE_TEXT[needs.redis];
  const sql = getDefinition(needs.sql).displayName;
  return redis ? `${sql} + ${redis}` : sql;
}

/** The same, as a sentence for the inspector. */
export function appNeedsSentence(needs: Readonly<AppNeeds>): string {
  const sql = getDefinition(needs.sql).displayName;
  switch (needs.redis) {
    case 'none':
      return `Needs ${sql}. Doesn't use Redis.`;
    case 'cache':
      return `Needs ${sql}. Uses Redis as a cache: optional, reads fall back to ${sql} without it.`;
    case 'store':
      return `Needs ${sql} and Redis, used as a data store: without Redis, the requests whose data lives there fail.`;
  }
}

/**
 * A website's application traits as a sentence (D057, D058): "30% of its requests are writes
 * (balanced); each write adds about 2.00 kB of data."
 */
export function appTraitsSentence(traits: Readonly<AppTraits>): string {
  const writes = Math.round(writeRatioOf(traits) * 100);
  const kind = writes >= 40 ? 'write-heavy' : writes <= 20 ? 'read-heavy' : 'balanced';
  const perWrite = formatBytes(SIM_CONFIG.data.bytesPerWrite * traits.dataSize);
  return `${writes}% of its requests are writes (${kind}); each write adds about ${perWrite} of data.`;
}

function subtitleOf(state: ReadonlySimState, node: ReadonlySimNode): string | null {
  if (isSql(node)) return node.cluster;
  if (node.type === 'website') return appNeedsText(node.app);
  if (node.type === 'appServer') {
    return node.websiteId === null ? null : (state.nodes.get(node.websiteId)?.label ?? null);
  }
  return null;
}

function toneOf(node: ReadonlySimNode, running: boolean, unhealthy: boolean): NodeTone {
  if (!running) return 'down';
  if (unhealthy || node.metrics.failedPerSecond > 0) return 'warning';
  return 'ok';
}

function badgesOf(
  node: ReadonlySimNode,
  running: boolean,
  downHost: Readonly<Vm> | null,
  unhealthy: boolean,
): string[] {
  const badges: string[] = [];
  if (downHost) badges.push(`${downHost.name} down`);
  else if (!running) badges.push('down');
  if (node.type === 'website' && node.dnsOutageRemaining > 0) badges.push('DNS down');
  if (isSql(node)) badges.push(sqlRoleName(node.type, node.role));
  if (node.type === 'appServer' && node.websiteId === null) badges.push('no app');
  if (node.type === 'loadBalancer') {
    badges.push(`L${node.layer}`);
    const backends = Object.values(node.backends);
    badges.push(`${backends.filter((b) => b.healthy).length}/${backends.length} healthy`);
  }
  if (unhealthy) badges.push('unhealthy in LB');
  return badges;
}

function statsOf(node: ReadonlySimNode): string {
  if (node.type !== 'website') return trafficStats(node.metrics);
  const parts = [formatUsers(node.users), `${formatRate(node.metrics.forwardedPerSecond)} sent`];
  if (node.metrics.failedPerSecond > 0) parts.push(`${formatRate(node.metrics.failedPerSecond)} failed`);
  return parts.join(' · ');
}

/** One-line traffic summary of a server, or of a whole group's summed metrics. */
export function trafficStats(metrics: Readonly<NodeMetrics>): string {
  const { servedPerSecond, forwardedPerSecond, failedPerSecond } = metrics;
  const parts: string[] = [];
  if (servedPerSecond > 0) parts.push(`${formatRate(servedPerSecond)} served`);
  if (forwardedPerSecond > 0) parts.push(`${formatRate(forwardedPerSecond)} fwd`);
  if (failedPerSecond > 0) parts.push(`${formatRate(failedPerSecond)} failed`);
  return parts.length ? parts.join(' · ') : 'idle';
}
