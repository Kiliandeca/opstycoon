import {
  movePhaseOf,
  startPhaseOf,
  startProgressOf,
  vmTransition,
  type MovePhase,
  type StartPhase,
  type StartProgress,
} from './startPresenter';
import {
  getDefinition,
  isMarkedUnhealthy,
  isRunning,
  isUpdatingBeside,
  isSql,
  searchClusterView,
  searchNodeRole,
  SIM_CONFIG,
  writeRatioOf,
  type AppNeeds,
  type ComponentType,
  type IndexHealth,
  type AppTraits,
  type NodeMetrics,
  type ReadonlySimNode,
  type ReadonlySimState,
  type SqlEngine,
  type SqlRole,
  type Vm,
} from '../../sim';
import { formatBytes, formatRate, formatUsers } from './format';

export type NodeTone = 'ok' | 'warning' | 'down' | 'starting' | 'stopped';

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
  /** Its own process runs but its VM is down: rebooting the VM brings it back (D038, D116). */
  readonly hostDown: boolean;
  /**
   * Where it is in its start (D111): a move's stop or an install (D155, D156), the start, or a
   * restart after the OOM killer; null otherwise.
   */
  readonly starting: StartPhase | null;
  /** The start's word for its card and button: Stopping, Installing, Starting or Restarting. */
  readonly startLabel: StartProgress['label'] | null;
  /**
   * A move that keeps it serving (D155's upgrades, D163): installing, then starting, on its new
   * VM; null otherwise. It still answers meanwhile, so it isn't `starting`.
   */
  readonly moving: MovePhase | null;
  /** The VM such a move goes to; null otherwise. */
  readonly movingTo: Readonly<Vm> | null;
  /** An Elasticsearch node's cluster health, shown on every node of the cluster (D094); else null. */
  readonly clusterHealth: IndexHealth | null;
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
    tone: toneOf(node, running, unhealthy, host),
    badges: badgesOf(state, node, running, hostDown ? host : null, unhealthy),
    stats: statsOf(node),
    running,
    host,
    hostDown,
    starting: hostDown && !host.booting ? null : startPhaseOf(node, host),
    startLabel:
      (hostDown && !host.booting) || !node.starting ? null : (startProgressOf(node, host)?.label ?? null),
    moving: movePhaseOf(node),
    movingTo: movingToOf(state, node),
    clusterHealth: node.type === 'elasticsearch' ? (searchClusterView(state, node.id)?.health ?? null) : null,
  };
}

/** A SQL role in the engine's own words: MySQL calls the primary the source (D051). */
export function sqlRoleName(engine: SqlEngine, role: SqlRole): string {
  return engine === 'mysql' && role === 'primary' ? 'source' : role;
}

const REDIS_USE_TEXT = { none: null, cache: 'Redis cache', store: 'Redis store' } as const;

/** What a website's application needs, short: "MySQL + Redis cache + Search" (D051, D083). */
export function appNeedsText(needs: Readonly<AppNeeds>): string {
  const parts = [getDefinition(needs.sql).displayName];
  const redis = REDIS_USE_TEXT[needs.redis];
  if (redis) parts.push(redis);
  if (needs.search) parts.push('Search');
  return parts.join(' + ');
}

/** How one of its app's needs (D051) is covered by an app server's wires. */
export interface AppRequirement {
  /** "Postgres", "Redis cache", "Redis store". */
  readonly name: string;
  readonly required: boolean;
  /** Wired to a node of that kind. */
  readonly met: boolean;
  /** What it's connected to, or what happens without it. */
  readonly detail: string;
}

/**
 * The app server's requirements, from its website's app needs (D051), and whether its wires meet
 * them. "Met" means wired to that kind of node, whether or not the node is running right now.
 * Empty when it has no website (D021).
 */
export function appRequirements(state: ReadonlySimState, appId: string): AppRequirement[] {
  const app = state.nodes.get(appId);
  if (app?.type !== 'appServer' || app.websiteId === null) return [];
  const website = state.nodes.get(app.websiteId);
  if (website?.type !== 'website') return [];
  const targets = [...(state.outgoing.get(appId) ?? [])]
    .map((id) => state.nodes.get(id))
    .filter((node) => node !== undefined);

  const sql = getDefinition(website.app.sql).displayName;
  const clusters = [
    ...new Set(targets.filter((node) => node.type === website.app.sql && isSql(node)).map(clusterOf)),
  ];
  const requirements: AppRequirement[] = [
    {
      name: sql,
      required: true,
      met: clusters.length > 0,
      detail:
        clusters.length > 0
          ? `Connected to cluster ${clusters.join(', ')}`
          : 'Not connected: its requests fail',
    },
  ];

  const redisUse = website.app.redis;
  if (redisUse !== 'none') {
    const redis = targets.some((node) => node.type === 'redis');
    const cache = redisUse === 'cache';
    requirements.push({
      name: cache ? 'Redis cache' : 'Redis store',
      required: !cache,
      met: redis,
      detail: redis
        ? 'Connected'
        : cache
          ? `Not connected: reads go to ${sql}`
          : 'Not connected: requests whose data lives there fail',
    });
  }

  if (website.app.search) {
    const clusters = [
      ...new Set(targets.flatMap((node) => (node.type === 'elasticsearch' ? [node.cluster] : []))),
    ];
    requirements.push({
      name: 'Elasticsearch',
      required: true,
      met: clusters.length > 0,
      detail:
        clusters.length > 0
          ? `Connected to cluster ${clusters.join(', ')}`
          : 'Not connected: its searches fail, and so do its writes (they are indexed after SQL)',
    });
  }
  return requirements;
}

function clusterOf(node: ReadonlySimNode): string {
  return isSql(node) ? node.cluster : '';
}

/** A website's read/write profile (D057, D058). */
export interface AppProfile {
  /** "Read-heavy", "Balanced" or "Write-heavy". */
  readonly kind: string;
  /** What the profile means, with its numbers. */
  readonly explanation: string;
}

export function appProfile(traits: Readonly<AppTraits>): AppProfile {
  const writes = Math.round(writeRatioOf(traits) * 100);
  const kind = writes >= 40 ? 'Write-heavy' : writes <= 20 ? 'Read-heavy' : 'Balanced';
  const perWrite = formatBytes(SIM_CONFIG.data.bytesPerWrite * traits.dataSize);
  return {
    kind,
    explanation:
      `${writes}% of its requests are writes, ${100 - writes}% reads. Writes always go to the ` +
      `primary database and each one adds about ${perWrite} of data; reads can be served by a ` +
      'Redis cache when its app uses one.',
  };
}

function subtitleOf(state: ReadonlySimState, node: ReadonlySimNode): string | null {
  if (isSql(node) || node.type === 'elasticsearch') return node.cluster;
  if (node.type === 'website') return appNeedsText(node.app);
  if (node.type === 'appServer') {
    return node.websiteId === null ? null : (state.nodes.get(node.websiteId)?.label ?? null);
  }
  return null;
}

/**
 * Stopping for a move, installing, starting or restarting (D109, D111, D155, D156); not while waiting after an
 * OOM kill (D114).
 */
function isLaunching(node: ReadonlySimNode): boolean {
  return startPhaseOf(node) !== null;
}

/** The VM a move goes to while it still serves (D155's upgrades); not an update's own VM (D189). */
function movingToOf(state: ReadonlySimState, node: ReadonlySimNode): Readonly<Vm> | null {
  const then = node.draining?.then;
  const to = then?.kind === 'move' ? then.to : isUpdatingBeside(node) ? undefined : node.relocating?.to;
  return to === undefined ? null : (state.vms.get(to) ?? null);
}

function toneOf(
  node: ReadonlySimNode,
  running: boolean,
  unhealthy: boolean,
  host: Readonly<Vm> | null,
): NodeTone {
  if (isLaunching(node)) return 'starting';
  if (node.up ? host?.stopped : node.stopped) return 'stopped';
  if (!running) return 'down';
  if (unhealthy || node.metrics.failedPerSecond > 0) return 'warning';
  return 'ok';
}

function badgesOf(
  state: ReadonlySimState,
  node: ReadonlySimNode,
  running: boolean,
  downHost: Readonly<Vm> | null,
  unhealthy: boolean,
): string[] {
  const badges: string[] = [];
  if (downHost)
    badges.push(`${downHost.name} ${vmTransition(downHost) ?? (downHost.stopped ? 'stopped' : 'down')}`);
  else if (isLaunching(node)) {
    badges.push((startProgressOf(node)?.label ?? 'Starting').toLowerCase());
  } else if (!running)
    badges.push(
      node.oomKilled ? 'OOM killed' : node.stopped ? 'stopped' : node.crashedByBug ? 'crashed' : 'down',
    );
  else if (isUpdatingBeside(node)) badges.push('updating');
  else if (node.relocating) {
    badges.push(`moving to ${movingToOf(state, node)?.name ?? 'a VM'}`);
  } else if (node.draining) {
    badges.push('draining');
  }
  if (node.type === 'website' && node.dnsOutageRemaining > 0) badges.push('DNS down');
  if (isSql(node)) badges.push(running && node.promoting ? 'promoting' : sqlRoleName(node.type, node.role));
  if (node.type === 'appServer' && node.websiteId === null) badges.push('no app');
  if (node.type === 'elasticsearch') {
    const role = searchNodeRole(state, node.id);
    const cluster = searchClusterView(state, node.id);
    // The cluster's health is shown on every node, next to the cluster name (D094), not as a badge.
    if (role?.master) badges.push('master');
    else if (running && cluster?.master === null) badges.push('no master');
  }
  if (node.type === 'loadBalancer') {
    badges.push(`L${node.layer}`);
    const backends = Object.entries(node.backends);
    // One taken out for an update or a stop (D189) gets no requests, whatever its last check said.
    const inUse = backends.filter(([id, health]) => health.healthy && !state.nodes.get(id)?.drained);
    badges.push(`${inUse.length}/${backends.length} healthy`);
  }
  if (unhealthy) badges.push('unhealthy in LB');
  return badges;
}

function statsOf(node: ReadonlySimNode): string {
  if (node.type !== 'website') return trafficStats(node.metrics, node.type);
  const parts = [formatUsers(node.users), `${formatRate(node.metrics.forwardedPerSecond)} sent`];
  if (node.metrics.failedPerSecond > 0) parts.push(`${formatRate(node.metrics.failedPerSecond)} failed`);
  return parts.join(' · ');
}

/**
 * Whether a kind of component shows what it forwards. An app server's forwards are its queries,
 * sub-requests of what it serves (D136): it shows only served and failed. A website shows its
 * requests per second instead (D143).
 */
export const showsForwarded = (type: ComponentType | undefined): boolean =>
  type !== 'appServer' && type !== 'website';

/** One-line traffic summary of a server, or of a whole group's summed metrics. */
export function trafficStats(metrics: Readonly<NodeMetrics>, type?: ComponentType): string {
  const { servedPerSecond, forwardedPerSecond, failedPerSecond } = metrics;
  const parts: string[] = [];
  if (servedPerSecond > 0) parts.push(`${formatRate(servedPerSecond)} served`);
  if (forwardedPerSecond > 0 && showsForwarded(type)) parts.push(`${formatRate(forwardedPerSecond)} fwd`);
  if (failedPerSecond > 0) parts.push(`${formatRate(failedPerSecond)} failed`);
  return parts.length ? parts.join(' · ') : 'idle';
}
