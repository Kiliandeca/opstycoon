import type { UpgradeId } from './techTree';
import type { RngState } from './rng';

export type ComponentType =
  | 'website'
  | 'loadBalancer'
  | 'appServer'
  | 'redis'
  | 'postgres'
  | 'mysql'
  | 'elasticsearch';

/**
 * What travels over a wire (D023): HTTP requests, the Postgres and MySQL wire protocols, Redis' RESP,
 * and Elasticsearch's REST API (JSON over HTTP on port 9200, its own port color for readability).
 * Each input and output of a node speaks one protocol.
 */
export type Protocol = 'http' | 'postgres' | 'mysql' | 'redis' | 'elasticsearch';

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

/**
 * One point of a VM's graphs (D120), in absolute units so a resize shows as a step in its limit:
 * usage is null while the VM is down.
 */
export interface VmSample {
  /** Simulation time of the sample, in seconds. */
  readonly time: number;
  /** CPU its components wanted, in cores: past `vcpus` when they're starved. */
  readonly cpuCores: number | null;
  /** Memory resident, in MB (never past `memoryLimitMb`, D107). */
  readonly memoryMb: number | null;
  /** Its size at that moment (D105). */
  readonly vcpus: number;
  readonly memoryLimitMb: number;
}

/** One point of a component's graphs (D124): null while it isn't running or starting. */
export interface NodeSample {
  readonly time: number;
  /** CPU it wanted, in cores. */
  readonly cpuCores: number | null;
  /** CPU it got, in cores (D152). Missing in history stored before D152. */
  readonly cpuUsedCores?: number | null;
  /** Its VM's vCPUs, the top of its CPU graph (D152). */
  readonly vcpus?: number | null;
  /** Memory resident, what Linux sees, in MB. */
  readonly memoryMb: number | null;
  /**
   * Requests in its waiting line (D149); Elasticsearch's search queue. Missing in history stored
   * before D149.
   */
  readonly waiting?: number | null;
  /** Elasticsearch's write queue (D149); null for other components. */
  readonly writeWaiting?: number | null;
  /** How long its oldest waiting request had waited, in seconds (D149). */
  readonly oldestWaitSeconds?: number | null;
}

/**
 * One point of a website's, load balancer's or app server's latency graphs (D142, D145): its
 * latency (D101) over the last `latency.windowSeconds`, null when none of its requests was served
 * then, and its requests served and failed per second. A website counts its requests wherever they
 * failed; a load balancer or app server counts the responses that came back through it and the
 * requests that failed at it.
 */
export interface LatencySample {
  readonly time: number;
  /** Median latency of its served requests, in seconds. */
  readonly p50Seconds: number | null;
  /** 95th percentile latency of its served requests, in seconds. */
  readonly p95Seconds: number | null;
  /** Its requests answered per second, wherever answered. */
  readonly servedPerSecond: number;
  /** Its requests that failed per second, wherever they failed. */
  readonly failedPerSecond: number;
  /** A website's users then (D183); null for the others, and in history stored before it. */
  readonly users: number | null;
}

/** A served request's latency (D101), kept for the percentiles of a website, load balancer or app server. */
export interface ResponseTime {
  /** When the response reached the website, or came back through the load balancer or app server. */
  readonly time: number;
  readonly seconds: number;
}

/** A running JVM's heap (D119), in MB. */
export interface JvmHeap {
  /** What Linux sees: the part of the heap touched so far. Only grows while the process runs. */
  residentMb: number;
  /** What the JVM sees: live and dead objects, dropped back by each garbage collection. */
  usedMb: number;
}

/**
 * Why a component is starting (D111): a first start (new, repaired, its VM back), a restart after a
 * crash, a move to another VM (D155), or the deploy of a new release (D185).
 */
export type StartKind = 'start' | 'restart' | 'move' | 'deploy';

export interface Starting {
  readonly kind: StartKind;
  /**
   * Game seconds before the process is launched again (D114): after the OOM killer, the service
   * manager waits a moment. Meanwhile it shows as OOM killed and uses nothing. 0 or absent: launched.
   */
  waiting?: number;
  /**
   * A move (D155): game seconds left of stopping on its old VM, after which it goes to `moveTo`
   * and installs there. A deploy (D185) stops too, and stays. Meanwhile it doesn't answer and uses
   * nothing.
   */
  stopping?: number;
  /** The VM a move goes to, once stopped (D155). */
  moveTo?: VmId;
  /**
   * Game seconds left of installing on its VM (D155, D156), before the start itself. Meanwhile it
   * uses no CPU and no memory: an install is downloading and unpacking.
   */
  installing?: number;
  /**
   * Game seconds of the stop and install planned before the start (D155, D156), so the button can
   * fill over the whole sequence (D157). Absent: none.
   */
  readonly beforeStart?: number;
  /** Game seconds left of the start itself (D110), once launched. */
  remaining: number;
  /** The whole start, in game seconds, for the progress bar. */
  readonly total: number;
}

/**
 * A move that keeps the old copy serving (D155's upgrades): it installs on the new VM, and with
 * "start first" also starts there, while the component still answers on its old VM.
 */
export interface Relocating {
  /** The VM it moves to; its own for an update (D189), whose new version starts beside the old one. */
  readonly to: VmId;
  /** Install first: then stop the old copy and start the new one. Start first: no downtime. */
  readonly mode: 'installFirst' | 'startFirst';
  /** Game seconds left of installing on the new VM: no CPU and no memory there (D155). */
  installing?: number;
  /**
   * Start first, once installed: game seconds left of the new copy's start on the new VM, where it
   * uses its start CPU and its memory rises (D113, D115). Then the wires follow it.
   */
  starting?: { remaining: number; readonly total: number };
}

/** What a component stops for, once drained (D189). `vm`: its VM stops, with everything on it. */
export type DrainThen =
  | { readonly kind: 'deploy' }
  | { readonly kind: 'move'; readonly to: VmId }
  | { readonly kind: 'stop' }
  /** Removed from its group, and deleted (D194). */
  | { readonly kind: 'remove' }
  | { readonly kind: 'vm' };

/** What a VM stops for, once drained (D189). */
export type VmDrainThen = { readonly kind: 'stop' } | { readonly kind: 'resize'; readonly size: VmSizeId };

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
  /** Set when the player stopped it (D187): down on purpose, until they start it. */
  stopped?: boolean;
  /** Set when a bug fixed in a later release crashed it (D203): down until the player restarts it. */
  crashedByBug?: boolean;
  /** Set when the OOM killer killed it (D107); cleared once its restart is done (D111). */
  oomKilled?: boolean;
  /** Set while it starts (D109): it doesn't answer until `remaining` (game seconds) reaches 0. */
  starting?: Starting;
  /** Set while it finishes its pending requests before it stops (D189); it still answers those. */
  draining?: { elapsed: number; readonly then: DrainThen };
  /** Out of the load balancers (D189), from the moment it drains until it answers again. */
  drained?: boolean;
  /** A new replica (D194) that hasn't answered yet: not in its website's DNS records until it does. */
  joining?: boolean;
  /** A move, or an update beside the old version (D189), in progress while it keeps serving. */
  relocating?: Relocating;
  /** A JVM's heap while it runs (D119). Absent: just started, at its baseline. */
  heap?: JvmHeap;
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
  /**
   * True if the app has a search feature backed by Elasticsearch (D083): a share of its reads are
   * searches, and its writes are indexed into Elasticsearch after SQL (a dual write).
   */
  search: boolean;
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
  /** Its users; together they generate its traffic (D019). Not whole: they change all the time (D182). */
  users: number;
  /** Unused since arrivals are random (D135); kept so older saves still load. */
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
  /**
   * Its Elasticsearch indices (D086), full names like `pixelcart-products`, drawn when it's created.
   * Empty when its app doesn't use search. Each index is created on a cluster on first use.
   */
  searchIndices: string[];
  /** The highest user milestone passed (D174), in users; 0 before the first. */
  milestone: number;
  /** Seconds it has served the next milestone's users reliably, without a break. */
  milestoneHeld: number;
  /** The latest release its developers published (D185), 0 for the first. */
  release: number;
  /** Game seconds until their next one. */
  nextReleaseIn: number;
  /** Game seconds its app servers have been running different releases, without a break. */
  mixedSeconds: number;
  /** Its app servers update on their own, one at a time (D198). Missing: off. */
  autoUpdate?: boolean;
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

/** Software the player runs but doesn't write (D203): it has releases of its own. */
export type SoftwareType = 'loadBalancer' | 'redis' | 'postgres' | 'mysql' | 'elasticsearch';

/** Each software's latest release, 0 for the first, and the game seconds until the next (D203). */
export type SoftwareReleases = Record<SoftwareType, { release: number; nextReleaseIn: number }>;

interface SoftwareFields {
  /** The release of its software it runs (D203). */
  release: number;
}

export type LoadBalancerNode = NodeBase<'loadBalancer'> &
  SoftwareFields & {
    layer: LbLayer;
    backends: Record<NodeId, BackendHealth>;
    roundRobinCursor: number;
    healthCheckElapsed: number;
  };
export type AppServerNode = NodeBase<'appServer'> & {
  /** Website whose application runs here (D021); null once that website is deleted. */
  websiteId: NodeId | null;
  /** The release of its website's app it runs (D185). */
  release: number;
  /** Round-robin position over its Elasticsearch nodes (D088). */
  searchCursor: number;
};
export type RedisNode = NodeBase<'redis'> & SoftwareFields;
interface SqlFields extends SoftwareFields {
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
  /** Set while this replica is being promoted (D202), in game seconds; it still serves reads. */
  promoting?: { remaining: number; readonly total: number };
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
/**
 * An Elasticsearch node (D084): master-eligible and data, the default roles. Its cluster's shared
 * state (elected master, voting configuration, indices and shard copies) lives in
 * `SimState.searchClusters`, like the cluster state the elected master publishes.
 */
export type ElasticsearchNode = NodeBase<'elasticsearch'> &
  SoftwareFields & {
    /** Its cluster's name (`cluster.name`), set by linking like SQL (D084). */
    cluster: string;
    /**
     * Simulation time it stopped answering, or null while it runs. The others notice at once when its
     * process dies, after the fault-detection timeouts when its VM dies (D085).
     */
    downSince: number | null;
  };
export type MysqlNode = NodeBase<'mysql'> & SqlFields;
/** A node of either SQL engine (D051). */
export type SqlNode = PostgresNode | MysqlNode;
export type SoftwareNode = LoadBalancerNode | RedisNode | SqlNode | ElasticsearchNode;

export type SimNode =
  | WebsiteNode
  | LoadBalancerNode
  | AppServerNode
  | RedisNode
  | PostgresNode
  | MysqlNode
  | ElasticsearchNode;

/** One copy of an index's single shard on a node (D086). */
export interface ShardCopy {
  readonly nodeId: NodeId;
  primary: boolean;
  /** `initializing`: being copied from the primary (peer recovery); `started`: in sync, serves requests. */
  state: 'initializing' | 'started';
  /** Bytes copied so far while initializing. */
  recoveredBytes: number;
  /** Set when this copy is a relocation target: the copy it replaces once started (rebalancing). */
  relocatingFrom?: NodeId;
}

/**
 * A copy left on the disk of a node that left the cluster (D087). If the node comes back, the copy
 * is reused: as the primary if it was in sync and nothing better is left, or as a replica that only
 * catches up on what it missed.
 */
export interface StaleCopy {
  readonly nodeId: NodeId;
  /** Index size when the node left: what it already holds. */
  readonly bytes: number;
  /** True if it was a started copy, so it can become the primary again. */
  readonly inSync: boolean;
}

/** An Elasticsearch index (D086): one primary shard and its replicas. */
export interface SearchIndex {
  readonly name: string;
  /** Website that owns it. It may have been deleted since: the data stays. */
  readonly websiteId: NodeId;
  /** `index.number_of_replicas`: wanted replicas of its shard (default 1). */
  replicas: number;
  /** Size of the shard, in bytes; grows with the website's indexed writes, in data time (D057). */
  bytes: number;
  copies: ShardCopy[];
  staleCopies: StaleCopy[];
  /** Until this time, replicas lost with a node wait for it to come back (D087, `delayed_timeout`). */
  delayedUntil: number;
}

/** An Elasticsearch cluster's state (D084 to D087), as its elected master holds it. */
export interface SearchCluster {
  readonly name: string;
  /** Elected master, or null while there is none (D085). */
  master: NodeId | null;
  /** Nodes the master has accepted into the cluster, in join order. */
  members: NodeId[];
  /** Master-eligible nodes that vote (D085): an odd number. Empty until the cluster bootstraps. */
  votingConfig: NodeId[];
  indices: SearchIndex[];
}

export type NodeOfType<T extends ComponentType> = Extract<SimNode, { type: T }>;

/** A wire requests travel over (D023). SQL replication lines are derived, not edges (D031). */
export interface Edge {
  readonly id: EdgeId;
  readonly source: NodeId;
  readonly target: NodeId;
}

/** A virtual machine components run on (D033). Several components may share one (D034). */
/** A VM size from the cloud-like list (D105): vCPUs and GB of memory. */
export type VmSizeId =
  | '1c-2g'
  | '2c-8g'
  | '4c-16g'
  | '8c-32g'
  | '16c-64g'
  | '32c-128g'
  | '2c-16g'
  | '4c-32g'
  | '8c-64g'
  | '16c-128g'
  | '4c-8g'
  | '8c-16g'
  | '16c-32g'
  | '32c-64g';

/** Azure's VM families (D164): general purpose, memory optimized, compute optimized. */
export type VmFamily = 'general' | 'memory' | 'compute';

/** What a VM's cost counts for (D180): the components it runs, or nothing. */
export type CostType = Exclude<ComponentType, 'website'> | 'empty';

/** Dollars spent and earned in a few seconds, by id (D180). */
export interface BillingSample {
  /** Game time it starts at. */
  readonly start: number;
  /** Game seconds it covers so far. */
  seconds: number;
  /** Cost of each VM. */
  readonly vms: Record<VmId, number>;
  /** The same cost, by what the VMs ran at the time. */
  readonly types: Partial<Record<CostType, number>>;
  /** What each website's requests earned. */
  readonly income: Record<NodeId, number>;
  /** One-time milestone bonuses, by website. */
  readonly bonuses: Record<NodeId, number>;
  /** The player's money at its end (D184); null in history stored before it. */
  balance: number | null;
}

export interface Billing {
  /** Oldest first, for the last `historySeconds`. */
  samples: BillingSample[];
  /** Last known name of every VM and website billed, so deleted ones keep theirs. */
  names: Record<string, string>;
}

export interface Vm {
  readonly id: VmId;
  /** Hostname shown to the player, unique, renamable (D038). */
  name: string;
  /** Position of its box in the infrastructure view (D039). */
  position: Position;
  /** False when the VM is down: everything on it stops (shared fate, D038). */
  up: boolean;
  /** Its CPU and memory (D105). */
  size: VmSizeId;
  /**
   * Set while it boots, new (D201) or rebooted (D116): still down until `remaining` game seconds pass.
   * `provisioning`: game seconds left before a new VM's boot begins; unset once provisioned.
   * `afterStop`: what came before the boot, a stop (D123) or the provisioning, in game seconds, so
   * its button fills over both (D160).
   */
  booting?: {
    remaining: number;
    readonly total: number;
    readonly afterStop?: number;
    provisioning?: number;
  };
  /**
   * Set while it stops before a resize's boot (D123): already down, it boots once `remaining` game
   * seconds pass.
   */
  stopping?: { remaining: number; readonly total: number };
  /** Set while its components finish their pending requests (D189), before it stops; still up. */
  draining?: { elapsed: number; readonly then: VmDrainThen };
  /**
   * Set while it's down with Auto reboot unlocked (D167): it boots on its own once `remaining` game
   * seconds pass.
   */
  autoReboot?: { remaining: number };
  /**
   * Set when the cloud provider stopped it for debt (D179): it costs nothing, and only the player
   * can start it again, once out of debt.
   */
  suspended?: boolean;
  /**
   * Set when the player stopped it (D187): Auto reboot leaves it down, and it costs nothing
   * meanwhile (D188).
   */
  stopped?: boolean;
  /** Set when it failed on its own (D204), until it's up again. */
  failed?: boolean;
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

/**
 * A message inside an Elasticsearch cluster (D088): an indexed write sent by a primary to a replica,
 * the replica's acknowledgement back, or a chunk of a shard copied to a new replica (recovery).
 * Each `replicate` packet may carry several writes (D080 spacing): the writes waiting on it go on
 * once its `ack` is back.
 */
export interface SearchStreamPacket {
  readonly id: number;
  kind: 'replicate' | 'ack' | 'recovery';
  from: NodeId;
  to: NodeId;
  progress: number;
}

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
  /**
   * Real latency so far, in seconds (D101): time in components' lines and CPU, plus the network of
   * each hop, without the animation's travel time. Missing in saves from before latency: 0.
   */
  latency?: number;
  /**
   * Its `latency` when it first reached each load balancer and app server on its way (D145), so
   * the response coming back through one gives its full request time there.
   */
  latencyMarks?: { readonly nodeId: NodeId; readonly latency: number }[];
  /** App server that sent this read to the cache, so a miss can go back to it. */
  cacheOrigin?: NodeId;
  cacheMissed: boolean;
  /**
   * EXPERIMENT (I-130): the nodes the response goes back through, the website first. Each hop
   * forward pushes the node it leaves; a hop back to the last of them (a cache miss) pops it.
   */
  returnPath: NodeId[];
  /** EXPERIMENT (I-130): true once served: the packet is the response travelling back to the website. */
  response: boolean;
  /** Node that answered the request (a database or Redis), set when it turns into a response. */
  answeredBy?: NodeId;
  /**
   * Elasticsearch (D088): `query` for a search, `index` for indexing a write (sent by the app once
   * SQL answered, D083). Unset for other requests.
   */
  searchOp?: 'query' | 'index';
  /** Elasticsearch index the request targets, chosen by the node that coordinates it. */
  searchIndex?: string;
  /** True once the app has sent this write on to Elasticsearch, so its response goes on to the website. */
  indexed?: boolean;
  /**
   * An indexed write at its primary waits for these replicate packets' acknowledgements before its
   * response leaves (D088: synchronous replication).
   */
  waitingFor?: number[];
}

/** What a component does with a request once it has processed it (D130). */
export type QueuedAction =
  | { readonly action: 'serve' }
  | {
      readonly action: 'forward';
      readonly to: NodeId;
      readonly update?: Partial<Pick<Packet, 'cacheOrigin' | 'cacheMissed' | 'searchIndex' | 'searchOp'>>;
    };

/** A request in a component's waiting line (D130). */
export interface QueuedRequest {
  readonly packet: Packet;
  /** CPU seconds it still needs. */
  cpuLeft: number;
  /** Game time it reached the component: it has `timeoutSeconds` there (D131). */
  readonly since: number;
  readonly then: QueuedAction;
  /** Past its timeout (D131): it failed, but the component still processes it, for nothing. */
  timedOut?: boolean;
  /** The component has started on it, so it costs its full CPU even if it times out (D132). */
  started?: boolean;
  /** A load balancer's HTTP health check (D148), not a user's request: its answer goes to the check. */
  probe?: { readonly lbId: NodeId; readonly backendId: NodeId };
  /** Its own timeout, in place of `queues.timeoutSeconds`: a health check's (D148). */
  timeoutSeconds?: number;
}

/**
 * A change record streaming from a SQL primary to one replica (D079): a WAL record (Postgres) or
 * a binlog event (MySQL). Only shown and counted: it doesn't route, fail or change data.
 */
export interface ReplicationPacket {
  /** The primary. */
  readonly from: NodeId;
  /** The replica. */
  readonly to: NodeId;
  /** Progress along the replication line, 0..1. */
  progress: number;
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
  | 'unknownDatabase'
  /** Elasticsearch has no elected master: writes are rejected (`no_master_block`, D085). */
  | 'noMaster'
  /** No copy of the Elasticsearch index can serve it: the index is red (D087). */
  | 'shardUnavailable'
  /** It waited past its timeout at a component (D131). */
  | 'timeout'
  /** Elasticsearch's thread pool queue was full: 429 Too Many Requests (D131). */
  | 'rejected'
  /** The component's waiting line was full (D133): 502/503 at a load balancer, `too many clients` at SQL. */
  | 'refused'
  /** The website's app servers have run different versions for too long (D185). */
  | 'versionMismatch';

/** The end of a packet's life, kept briefly so the UI can show it. */
export interface Outcome {
  readonly packetId: number;
  readonly nodeId: NodeId;
  readonly kind: RequestKind;
  readonly result: 'served' | 'failed';
  readonly reason?: FailureReason;
  /** For a served request: the node that answered it. The outcome itself is at the website (I-130). */
  readonly answeredBy?: NodeId;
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
  /** Deleted wires that requests sent before still come back over (D197, closingEdges.ts). */
  closingEdges: Map<EdgeId, Edge>;
  vms: Map<VmId, Vm>;
  /** Groups of the logical view (D063). */
  groups: Map<GroupId, Group>;
  /** Adjacency index kept in sync with `edges`: source -> targets, in insertion order. */
  outgoing: Map<NodeId, NodeId[]>;
  packets: Packet[];
  /** Each component's waiting line, oldest first (D130). Requests in it aren't in `packets`. */
  queues: Map<NodeId, QueuedRequest[]>;
  /** Change records streaming from primaries to replicas (D079). */
  replicationPackets: ReplicationPacket[];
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
  /**
   * EXPERIMENT (I-130): responses per second sent back over each wire (target to source) in the
   * last metrics window, by edge id. Like `edgeRates`: not saved.
   */
  edgeResponseRates: Map<EdgeId, number>;
  /** Responses sent back over each wire in the current metrics window. Not saved. */
  edgeResponseCounters: Map<EdgeId, number>;
  /**
   * Change records per second streamed to each replica in the last metrics window, by replica id
   * (D079): the rate on its replication line. Like `edgeRates`: not saved.
   */
  replicationRates: Map<NodeId, number>;
  /** Change records streamed to each replica in the current metrics window. Not saved. */
  replicationCounters: Map<NodeId, number>;
  /**
   * CPU each node wanted over the last metrics window, in cores (D098, D100). Like `edgeRates`:
   * not saved.
   */
  cpuRates: Map<NodeId, number>;
  /**
   * CPU each node got over the last metrics window, in cores: what it used, below `cpuRates` when
   * its VM is full (D152). Not saved.
   */
  cpuUsedRates: Map<NodeId, number>;
  /** CPU seconds each node spent in the current metrics window. Not saved. */
  cpuWork: Map<NodeId, number>;
  /**
   * CPU seconds of the requests that reached each node in the current metrics window (D130): what
   * it was asked to do, which passes what it could do when it's starved. Not saved.
   */
  cpuDemandWork: Map<NodeId, number>;
  /** Each VM's recent CPU and memory, one sample per metrics window, oldest first (D120). Not saved. */
  vmHistory: Map<VmId, VmSample[]>;
  /** Each component's recent CPU and memory, like `vmHistory` (D124). Not saved. */
  nodeHistory: Map<NodeId, NodeSample[]>;
  /**
   * Latency of the requests served in the last `latency.windowSeconds`, oldest first, for each
   * website, load balancer and app server (D142, D145). Not saved.
   */
  responseTimes: Map<NodeId, ResponseTime[]>;
  /** Requests served and failed in the current metrics window, by the same nodes. Not saved. */
  latencyCounters: Map<NodeId, { served: number; failed: number }>;
  /** Recent latency and throughput of the same nodes, like `vmHistory`. Not saved. */
  latencyHistory: Map<NodeId, LatencySample[]>;
  /** Elasticsearch clusters by name (D084). */
  searchClusters: Map<string, SearchCluster>;
  /** Upgrades of the tech tree unlocked so far (D161 to D163). Built entries aren't listed. */
  unlocked: Set<UpgradeId>;
  /** Tech points to spend in the tech tree (D174, D175). Rises by fractions. */
  techPoints: number;
  /** The latest release of each software (D203). */
  software: SoftwareReleases;
  /** Money in dollars, negative in debt (D171, D179). */
  money: number;
  /** Game seconds until the provider stops the next VM, at the debt limit; null otherwise (D179). */
  providerStopIn: number | null;
  /** Websites keep the users they are given (D182): for the balance report and tests. Not saved. */
  usersFixed: boolean;
  /** Whether VMs may fail on their own (D204): from the first time the player ran enough of them. */
  vmFailures: boolean;
  /** VMs never fail on their own (D204): for the balance report and tests. Not saved. */
  vmsNeverFail: boolean;
  /** Costs and income over time, for the Billing tab (D180). Kept with the graphs' history, not saved. */
  billing: Billing;
  /** Messages inside Elasticsearch clusters (D088). */
  searchPackets: SearchStreamPacket[];
  ids: {
    nextPacket: number;
    nextVm: number;
    nextGroup: number;
    /** Next id of a `SearchStreamPacket`. */
    nextSearchPacket: number;
    perType: Record<ComponentType, number>;
  };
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
    : T extends Set<infer S>
      ? ReadonlySet<DeepReadonly<S>>
      : T extends (infer U)[]
        ? readonly DeepReadonly<U>[]
        : T extends object
          ? { readonly [P in keyof T]: DeepReadonly<T[P]> }
          : T;

export type ReadonlySimState = DeepReadonly<SimState>;
export type ReadonlySimNode = DeepReadonly<SimNode>;
