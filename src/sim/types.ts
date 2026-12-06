import type { RngState } from './rng';

export type ComponentType = 'website' | 'loadBalancer' | 'appServer' | 'redis' | 'postgres' | 'mysql';

/**
 * What travels over a wire (D023): HTTP requests, the Postgres and MySQL wire protocols, Redis' RESP.
 * Each input and output of a node speaks one protocol.
 */
export type Protocol = 'http' | 'postgres' | 'mysql' | 'redis';

export type NodeId = string;
export type EdgeId = string;
export type VmId = string;
export type GroupId = string;

export interface Position {
  readonly x: number;
  readonly y: number;
}

export interface NodeMetrics {
  servedPerSecond: number;
  failedPerSecond: number;
  forwardedPerSecond: number;
}

export interface NodeCounters {
  served: number;
  failed: number;
  forwarded: number;
}

interface NodeBase<T extends ComponentType> {
  readonly id: NodeId;
  readonly type: T;
  label: string;
  position: Position;
  /**
   * False when the node's own process has crashed (killed by the player or an incident). It also
   * stops when its VM is down: use `isRunning` for "does it answer right now".
   */
  up: boolean;
  /** VM it runs on (D033), or null for a website, which is a traffic source, not a host (D039). */
  vmId: VmId | null;
  /** Bumped whenever something visible about this node changes (lets the UI skip unchanged nodes). */
  rev: number;
  metrics: NodeMetrics;
  /** Counters for the current metrics window. */
  counters: NodeCounters;
}

/** How a load balancer currently sees one of its backends. */
export interface BackendHealth {
  healthy: boolean;
  consecutiveFailures: number;
  consecutiveSuccesses: number;
}

/** Role of a SQL node in its cluster (D031, D051). MySQL calls the primary the "source". */
export type SqlRole = 'primary' | 'replica';

/** SQL engine an application is written for (D051). */
export type SqlEngine = 'postgres' | 'mysql';

/**
 * How an application uses Redis (D051). `cache`: reads try Redis first and fall back to SQL, so
 * Redis is optional. `store`: part of its data lives only in Redis (sessions, carts, queues), so
 * Redis is required for those requests.
 */
export type RedisUse = 'none' | 'cache' | 'store';

/**
 * What a website's application needs (D051). Drawn at random for a new website for now; later
 * scenarios and a story mode will script it.
 */
export interface AppNeeds {
  sql: SqlEngine;
  redis: RedisUse;
}

/**
 * Random traits of a website's application (D057, D058): multipliers drawn when it's created.
 * `dataSize` scales how much data each write adds; `writeShare` scales the share of its requests
 * that are writes (SIM_CONFIG.writeRatio), so apps are read-heavy or write-heavy.
 */
export interface AppTraits {
  dataSize: number;
  writeShare: number;
}

/** A website's logical database, as the website knows it (D052). */
export interface WebsiteDatabase {
  /** Database name, derived from the website's domain (`CREATE DATABASE shop_xyz`). */
  name: string;
  /**
   * True once its app servers first reached a SQL cluster, which created it there (its migrations
   * ran). From then on, a cluster without it answers "database does not exist".
   */
  created: boolean;
  /** Size when it's created, in bytes (D058): a young app's data. */
  startBytes: number;
}

export type WebsiteNode = NodeBase<'website'> & {
  /** Number of users; together they generate the website's traffic (D019). */
  users: number;
  spawnAccumulator: number;
  /** DNS TTL of its records, in seconds: one of SIM_CONFIG.dns.ttlPresets (D044). */
  ttlSeconds: number;
  /** Its users, split into groups that each share a resolver cache (D041). */
  resolvers: ResolverCache[];
  /** DNS seconds left in its DNS provider's outage (D042, D043); 0 when DNS answers. */
  dnsOutageRemaining: number;
  /** What its application needs; all its app servers run that application (D051). */
  app: AppNeeds;
  /** Its application's random traits (D057). */
  traits: AppTraits;
  /** Its logical database (D052). Copies live in SQL nodes (`SqlFields.databases`). */
  database: WebsiteDatabase;
};

/**
 * What one group of users' resolver has cached for the website's domain (D041). The wires are the
 * DNS records; a group keeps using the targets it cached until its copy expires, even if a wire
 * was deleted meanwhile.
 */
export interface ResolverCache {
  /** Cached records (target node ids). Empty: nothing cached yet, the next request asks again. */
  targets: NodeId[];
  /** DNS seconds before the cache expires and is refreshed (DNS time runs faster, D045). */
  expiresIn: number;
}
/**
 * OSI layer a load balancer works at (D047). 7: reads HTTP and routes by Host, like nginx or ALB.
 * 4: forwards TCP connections without reading them, like AWS NLB or HAProxy `mode tcp`.
 */
export type LbLayer = 4 | 7;

export type LoadBalancerNode = NodeBase<'loadBalancer'> & {
  layer: LbLayer;
  backends: Record<NodeId, BackendHealth>;
  roundRobinCursor: number;
  healthCheckElapsed: number;
};
export type AppServerNode = NodeBase<'appServer'> & {
  /** Website whose application runs here (D021); null once that website is deleted. */
  websiteId: NodeId | null;
};
export type RedisNode = NodeBase<'redis'>;
interface SqlFields {
  role: SqlRole;
  /**
   * Name of its cluster, like Patroni's `scope`: nodes with the same name are one cluster. Set by
   * linking (D031): the player drags from a cluster onto a node, which joins it as a replica. The
   * drawn replication lines are derived: from the cluster's primary to each replica. Names are
   * unique across engines; a cluster holds nodes of one engine only (D051).
   */
  cluster: string;
  /**
   * Logical databases stored on this node (D053), each owned by a website. Replication keeps every
   * member of a cluster in sync (no lag yet); a node keeps its copy when it leaves a cluster and gets
   * the cluster's data when it joins one (D060). Built-in system databases aren't stored (D055).
   */
  databases: SqlDatabase[];
}

/** One logical database on a SQL node (D053). */
export interface SqlDatabase {
  readonly name: string;
  /** Website that owns it. It may have been deleted since: the data stays. */
  readonly websiteId: NodeId;
  /** Current size in bytes; grows with the website's writes (D057). */
  bytes: number;
}

export type PostgresNode = NodeBase<'postgres'> & SqlFields;
export type MysqlNode = NodeBase<'mysql'> & SqlFields;
/** A node of either SQL engine (D051). */
export type SqlNode = PostgresNode | MysqlNode;

export type SimNode = WebsiteNode | LoadBalancerNode | AppServerNode | RedisNode | PostgresNode | MysqlNode;

export type NodeOfType<T extends ComponentType> = Extract<SimNode, { type: T }>;

/** A wire requests travel over (D023). SQL replication lines are derived, not edges (D031). */
export interface Edge {
  readonly id: EdgeId;
  readonly source: NodeId;
  readonly target: NodeId;
}

/** A virtual machine components run on (D033). Several components may share one (D034). */
export interface Vm {
  readonly id: VmId;
  /** Hostname shown to the player, unique, renamable (D038). */
  name: string;
  /** Position of its box in the infrastructure view (D039). */
  position: Position;
  /** False when the VM is down: everything on it stops (shared fate, D038). */
  up: boolean;
  /** Bumped whenever something visible about this VM changes. */
  rev: number;
}

/**
 * Identical components shown as one stacked node in the logical view (D063 to D075). A view only:
 * the systems never read it. Its only effect is on commands: a wire drawn to or from a group (or any
 * member) is added to every member, and deleting one removes it from all (D065).
 */
export interface Group {
  readonly id: GroupId;
  /** Shown on the stack and the expanded frame; editable (D071). */
  name: string;
  /** Interchangeable nodes (D064), at least two. The first one stands for the group when drawn. */
  members: NodeId[];
  /** Expanded in place into a frame showing the members (D067), or collapsed into a stack (D066). */
  expanded: boolean;
  /** Bumped whenever something visible about this group changes. */
  rev: number;
}

export type RequestKind = 'read' | 'write';

/** A sampled request travelling one hop at a time (D008). */
export interface Packet {
  readonly id: number;
  readonly kind: RequestKind;
  /** Website the request is for (its Host), used for Host routing (D021). */
  readonly websiteId: NodeId;
  from: NodeId;
  to: NodeId;
  /** Progress along the current hop, 0..1. */
  progress: number;
  /** App server that sent this read to the cache, so a miss can go back to it. */
  cacheOrigin?: NodeId;
  cacheMissed: boolean;
}

export type FailureReason =
  | 'nodeDown'
  | 'noRoute'
  | 'noHealthyBackend'
  | 'notPrimary'
  | 'unknownHost'
  /** A cached DNS record points at a server that no longer exists (D041). */
  | 'connectionFailed'
  /** The resolver's cache expired during a DNS provider outage: the name doesn't resolve (D042). */
  | 'dnsFailure'
  /** The app reached a SQL cluster that doesn't hold its database (D052). */
  | 'unknownDatabase';

/** The end of a packet's life, kept briefly so the UI can show it. */
export interface Outcome {
  readonly packetId: number;
  readonly nodeId: NodeId;
  readonly kind: RequestKind;
  readonly result: 'served' | 'failed';
  readonly reason?: FailureReason;
  /** Simulation time at which it happened. */
  readonly time: number;
}

export interface GlobalMetrics {
  servedPerSecond: number;
  failedPerSecond: number;
}

export interface SimState {
  /** Simulated seconds since start. */
  time: number;
  tick: number;
  rng: RngState;
  nodes: Map<NodeId, SimNode>;
  edges: Map<EdgeId, Edge>;
  vms: Map<VmId, Vm>;
  /** Groups of the logical view (D063). */
  groups: Map<GroupId, Group>;
  /** Adjacency index kept in sync with `edges`: source -> targets, in insertion order. */
  outgoing: Map<NodeId, NodeId[]>;
  packets: Packet[];
  outcomes: Outcome[];
  metrics: GlobalMetrics;
  metricsWindow: { elapsed: number; served: number; failed: number };
  /**
   * Requests per second sent over each wire in the last metrics window, by edge id (D062).
   * Only hops along an existing wire count. Derived traffic data: not saved, restarts at zero.
   */
  edgeRates: Map<EdgeId, number>;
  /** Requests sent over each wire in the current metrics window. Not saved. */
  edgeCounters: Map<EdgeId, number>;
  ids: { nextPacket: number; nextVm: number; nextGroup: number; perType: Record<ComponentType, number> };
  /** Bumped on any change the UI should re-render for. */
  revision: number;
  /** Bumped only when nodes or edges are added or removed. */
  topologyRevision: number;
  /**
   * Bumped when a whole world is loaded (a save, Reset or Clear), so the UI can close panels that
   * belonged to the previous world (D029). A UI counter: not saved.
   */
  worldGeneration: number;
}

/** Recursively read-only view of a type, used for state exposed to the UI. */
export type DeepReadonly<T> =
  T extends Map<infer K, infer V>
    ? ReadonlyMap<K, DeepReadonly<V>>
    : T extends (infer U)[]
      ? readonly DeepReadonly<U>[]
      : T extends object
        ? { readonly [P in keyof T]: DeepReadonly<T[P]> }
        : T;

export type ReadonlySimState = DeepReadonly<SimState>;
export type ReadonlySimNode = DeepReadonly<SimNode>;
