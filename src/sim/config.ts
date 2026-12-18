/**
 * Tunable simulation constants. Behavior values mirror real-world defaults where possible.
 * Changing a value here changes game balance: keep it in sync with docs/SIMULATION.md.
 */
export const SIM_CONFIG = {
  /** Fixed simulation step. Game speed changes how many steps run per real second (D012). */
  tickSeconds: 1 / 60,
  /** Time a packet takes to travel one hop between two nodes. */
  hopSeconds: 0.45,
  /** How long a served/failed outcome stays visible. */
  outcomeTtlSeconds: 0.6,
  /** Window over which per-node rates are computed. */
  metricsWindowSeconds: 1,
  /** Share of user requests that are writes; the rest are reads. */
  writeRatio: 0.3,
  website: {
    /** Users of a newly placed website. */
    defaultUsers: 2000,
    maxUsers: 20000,
    /**
     * Requests per second each user generates (D019): one every 100 s on average, so 2,000 users
     * make about 20 req/s. Each request is one packet at this scale (D008 allows sampling later).
     */
    requestsPerUserPerSecond: 0.01,
  },
  dns: {
    /** TTL choices for a website's records, in seconds (D044), and the default for a new one. */
    ttlPresets: [60, 300, 600, 900],
    defaultTtlSeconds: 300,
    /** DNS time runs this many times faster than the rest of the simulation (D045). */
    timeScale: 10,
    /** Groups of users sharing a resolver cache; their caches expire at staggered times (D041). */
    resolverGroups: 20,
    /** Length of a DNS provider outage, in DNS seconds (D043): 30 s at 1×. */
    outageSeconds: 300,
  },
  /** Upper bound of ticks per advance() call, to avoid a spiral of death after a long frame. */
  maxTicksPerAdvance: 240,
  healthCheck: {
    intervalSeconds: 1,
    /** Consecutive failed checks before a backend is marked unhealthy. */
    unhealthyThreshold: 3,
    /** Consecutive successful checks before a backend is marked healthy again. */
    healthyThreshold: 2,
  },
  redis: {
    hitRatio: 0.8,
    /**
     * Share of an app's requests whose data lives only in Redis when it uses Redis as a data store
     * (D051): sessions, carts, queues. Picked for gameplay, not measured.
     */
    storeShare: 0.3,
  },
  /** Logical databases (D052 to D058). */
  data: {
    /** Size of a new database, before the app's data-size multiplier (D058). Drawn on a log scale. */
    startMinBytes: 8 * 1024 * 1024,
    startMaxBytes: 64 * 1024 * 1024,
    /** Data one write adds, before the multiplier (D058): a row plus index and WAL overhead, an estimate. */
    bytesPerWrite: 2 * 1024,
    /** Data time runs this many times faster than the rest of the simulation, like DNS (D057). */
    timeScale: 10,
    /** Range of an app's data-size multiplier (D058), drawn on a log scale. */
    dataSizeRange: [0.25, 4],
    /** Range of an app's write-share multiplier on `writeRatio` (D058): 10% to 60% writes. */
    writeShareRange: [1 / 3, 2],
  },
  /** Odds of a new website's application needs (D051). The rest of the Redis odds: no Redis. */
  app: {
    mysqlChance: 0.5,
    redisCacheChance: 0.5,
    redisStoreChance: 0.25,
    /** Odds that a new app has a search feature on Elasticsearch (D083). Picked for gameplay. */
    searchChance: 0.5,
  },
  /** Elasticsearch (D083 to D088). Defaults are Elasticsearch's own unless noted. */
  search: {
    /** Share of a search app's reads that are searches (D083). Picked for gameplay, not measured. */
    searchShare: 0.3,
    /** Indices of a search app (D086): 2 or 3, names drawn from this list. */
    minIndices: 2,
    maxIndices: 3,
    indexNames: ['products', 'orders', 'users', 'articles', 'reviews', 'comments', 'listings'],
    /** `index.number_of_replicas` of a new index. */
    defaultReplicas: 1,
    maxReplicas: 3,
    /**
     * A node whose VM died is removed after its fault-detection checks fail: 3 checks with a 10 s
     * timeout (`cluster.fault_detection.*`), about 30 s. A dead process closes its connections:
     * noticed at once (D085).
     */
    faultDetectionSeconds: 30,
    /** `index.unassigned.node_left.delayed_timeout` (D087). */
    delayedAllocationSeconds: 60,
    /** Peer recovery speed, `indices.recovery.max_bytes_per_sec` (40 MB/s), in real time. */
    recoveryBytesPerSecond: 40 * 1024 * 1024,
  },
  replication: {
    /**
     * Least gap between two replication packets on one line, as a fraction of the line (D080): at
     * most 1 / 0.25 = 4 dots on a line, so they stay apart. A packet stands for every write
     * streamed since the last one (D008 sampling); the line's rate still counts each write.
     */
    minPacketSpacing: 0.25,
  },
} as const;
