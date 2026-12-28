/**
 * Tunable simulation constants. Behavior values mirror real-world defaults where possible.
 * Changing a value here changes game balance: keep it in sync with docs/SIMULATION.md.
 */
export const SIM_CONFIG = {
  /** Fixed simulation step. Game speed changes how many steps run per real second (D012). */
  tickSeconds: 1 / 60,
  /** Time a packet takes to travel one hop between two nodes. */
  hopSeconds: 0.9,
  /** Waiting lines (D130, D131). */
  queues: {
    /** Time a request has at each component, waiting plus processing, before it fails there. */
    timeoutSeconds: 30,
    /** Share of its CPU a request costs when it timed out before it started: dropped (D132). */
    abandonedCostShare: 0.1,
    /** Requests a component's line holds, by kind; past it, new ones are refused at once (D133). */
    limits: {
      loadBalancer: 10000,
      appServer: 100,
      redis: 10000,
      postgres: 100,
      mysql: 100,
    },
    /** Elasticsearch thread pool queue sizes (8.x defaults): past them, 429. */
    searchQueueSize: 1000,
    writeQueueSize: 10000,
  },
  /** How long a served/failed outcome stays visible. */
  outcomeTtlSeconds: 0.6,
  /** Window over which per-node rates are computed. */
  metricsWindowSeconds: 1,
  /**
   * How far back the usage graphs go, in game seconds (D120): the longest range the player can pick
   * (D146).
   */
  historySeconds: 1800,
  history: {
    /** The graphs keep one point per second for this long (D146)... */
    fineSeconds: 120,
    /** The same for requests served and failed, which a website's availability counts exactly (D207). */
    requestsFineSeconds: 300,
    /** ...then one point per this many seconds, the peak of each. */
    coarseSeconds: 5,
  },
  latency: {
    /**
     * Network time of one hop between two VMs, or to and from a website (D101); none within a VM
     * (D150). Scaled up like CPU, about 30 times a real hop within an availability zone, so where
     * components run shows in latency (D151, research/network-latency.md).
     */
    networkHopSeconds: 0.01,
    /** A website's p50 and p95 cover its requests served in this many last seconds. */
    windowSeconds: 10,
  },
  /** Share of user requests that are writes; the rest are reads. */
  writeRatio: 0.3,
  website: {
    /** Users of a newly placed website: a new game's start (D127). */
    defaultUsers: 500,
    maxUsers: 20000,
    /**
     * Requests per second each user generates (D019): one every 100 s on average, so 2,000 users
     * make about 20 req/s. Each request is one packet at this scale (D008 allows sampling later).
     */
    requestsPerUserPerSecond: 0.01,
    /**
     * Slow waves in a website's rate (D135): it drifts by up to this share around its average,
     * as two waves whose periods, in seconds, lie in these ranges, different per website.
     */
    waveShare: 0.15,
    slowWaveSeconds: [180, 300],
    fastWaveSeconds: [60, 120],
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
    /**
     * How long an HTTP check (layer 7) may wait for its answer (D148), like HAProxy's check timeout,
     * which defaults to about the interval.
     */
    timeoutSeconds: 1,
    /** CPU an HTTP check costs the backend: a trivial `/health`, 10 times real like the app (D128) _(unverified)_. */
    cpuSeconds: 1e-3,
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
  /**
   * Capacity (D098 to D106). Orders of magnitude from docs/research/resource-usage.md; most are
   * unverified there and only meant to be the right size, not exact.
   */
  resources: {
    /**
     * VM sizes (D105, D164), Azure's three families (docs/research/vm-sizes.md), each unlocked in
     * the tech tree tier by tier. The first size is a small 1 vCPU VM, like Azure's burstable
     * B1ms; then general purpose (Dsv5, 4 GB per vCPU), memory optimized (Esv5, 8 GB per vCPU) and
     * compute optimized (Fsv2, 2 GB per vCPU).
     */
    vmSizes: [
      { id: '1c-2g', vcpus: 1, memoryMb: 2048, family: 'general', tier: 1 },
      { id: '2c-8g', vcpus: 2, memoryMb: 8192, family: 'general', tier: 2 },
      { id: '4c-16g', vcpus: 4, memoryMb: 16384, family: 'general', tier: 3 },
      { id: '8c-32g', vcpus: 8, memoryMb: 32768, family: 'general', tier: 4 },
      { id: '16c-64g', vcpus: 16, memoryMb: 65536, family: 'general', tier: 5 },
      { id: '32c-128g', vcpus: 32, memoryMb: 131072, family: 'general', tier: 6 },
      // Memory optimized starts at 2 vCPU, compute optimized at 4, both after VM II (D164).
      { id: '2c-16g', vcpus: 2, memoryMb: 16384, family: 'memory', tier: 1 },
      { id: '4c-32g', vcpus: 4, memoryMb: 32768, family: 'memory', tier: 2 },
      { id: '8c-64g', vcpus: 8, memoryMb: 65536, family: 'memory', tier: 3 },
      { id: '16c-128g', vcpus: 16, memoryMb: 131072, family: 'memory', tier: 4 },
      { id: '4c-8g', vcpus: 4, memoryMb: 8192, family: 'compute', tier: 1 },
      { id: '8c-16g', vcpus: 8, memoryMb: 16384, family: 'compute', tier: 2 },
      { id: '16c-32g', vcpus: 16, memoryMb: 32768, family: 'compute', tier: 3 },
      { id: '32c-64g', vcpus: 32, memoryMb: 65536, family: 'compute', tier: 4 },
    ],
    /** Size of a new VM (D164): the smallest, the only one unlocked from the start. */
    defaultVmSize: '1c-2g',
    /**
     * CPU time one request costs a component, in seconds (D100). The app's is 10 times its real
     * order of magnitude (D128), so ladder stage 1 ends around 2,000 users (D127), and SQL's 50 times
     * (D129), so stage 2 ends at the database around 10,000; the real values are in
     * docs/research/resource-usage.md.
     */
    cpuSeconds: {
      lbLayer7: 50e-6,
      lbLayer4: 10e-6,
      /** The app's own code: usually the biggest cost of a request. Real: about 10 ms. */
      app: 100e-3,
      redis: 10e-6,
      /** Real: about 0.2 ms. */
      sqlRead: 10e-3,
      /** Real: about 1 ms. */
      sqlWrite: 50e-3,
      /** A replica applying one change streamed from its primary (WAL replay, binlog apply). Real: about 0.1 ms. */
      sqlReplicaApply: 5e-3,
      searchQuery: 5e-3,
      /** Indexing one document, paid by the primary and again by each replica copy. */
      searchIndex: 1e-3,
      /** A node forwarding a request to the node holding the shard copy. */
      searchCoordinate: 0.1e-3,
    },
    /**
     * Seconds of game time each software takes to start (D109, D110), from research/resource-usage.md.
     * Elasticsearch really takes 20 to 40 s: capped at 15 s for the game (owner, 2026-12-19).
     */
    startSeconds: {
      loadBalancer: 1,
      redis: 1,
      postgres: 5,
      mysql: 5,
      /** JVM family default: Elasticsearch, and later a Java app (D106). */
      jvm: 15,
      /** Stand-in until apps have a language (I-134). */
      app: 5,
    },
    /**
     * CPU a start uses, in cores (D115), from research/resource-usage.md ("CPU during a start"). On a
     * full VM a start gets only its fair share and takes longer.
     */
    startCpuCores: {
      loadBalancer: 0.02,
      redis: 0.05,
      postgres: 0.2,
      mysql: 0.2,
      /** JVM family: class loading and JIT compilation on several threads. */
      jvm: 1.5,
      app: 0.1,
    },
    /** Game seconds the cloud takes to provision a new VM, before its first boot (D201). */
    vmProvisionSeconds: 5,
    /** Game seconds a VM takes to boot, new or rebooted, before its components start (D116, D201). */
    vmBootSeconds: 10,
    /** Game seconds a dead VM stays down before Auto reboot, once unlocked, boots it (D167). */
    vmAutoRebootSeconds: 5,
    /** How long a VM takes to stop before a resize's boot (D123). */
    vmStopSeconds: 1,
    /** Game seconds a component takes to install on a VM, before its first start (D155, D156). */
    installSeconds: 5,
    /**
     * Game seconds a SQL replica takes to become the primary (D202): less than restarting the dead one.
     */
    promoteSeconds: 2,
    /** Game seconds a moving component takes to stop on its old VM, before its install (D155). */
    moveStopSeconds: 1,
    /**
     * Longest a graceful stop waits for pending requests (D189): Kubernetes' default
     * `terminationGracePeriodSeconds`.
     */
    drainLimitSeconds: 30,
    /** CPU the OS uses while a VM boots (D122), capped at the VM's vCPUs. _(unverified)_ */
    bootCpuCores: 1,
    /**
     * A component on a full VM is under CPU pressure (D152) when it got less than it wanted by more
     * than this share of what it wanted, so measuring noise doesn't flag it.
     */
    pressureMissingShare: 0.1,
    /** Game seconds the service manager waits before launching an OOM-killed component again (D114). */
    restartDelaySeconds: 2,
    /** Memory footprints (D106), in MB unless noted. */
    memory: {
      /** Linux itself on a cloud VM: kernel, systemd, sshd, an agent. */
      osMb: 256,
      /**
       * The OS's and an app's memory wander by up to this share around their footprint, drifting
       * every `noisePeriodSeconds`: a stand-in until memory follows the work (I-155).
       */
      noiseShare: 0.05,
      noisePeriodSeconds: 5,
      lbMb: 50,
      /** Stand-in until apps have a language (I-134). */
      appMb: 512,
      /** Stand-in until Redis data is modeled: a small cache. */
      redisMb: 100,
      /**
       * Database caches at their real defaults (D117): Postgres `shared_buffers` and the InnoDB
       * buffer pool are 128 MB whatever the RAM, until the player can tune them (I-143).
       */
      postgresSharedBuffersMb: 128,
      postgresProcessesMb: 100,
      mysqlBufferPoolMb: 128,
      mysqlProcessMb: 100,
      /** Elasticsearch sizes its JVM heap to about half the RAM, capped to keep compressed pointers. */
      elasticsearchHeapShare: 0.5,
      jvmMaxHeapMb: 31 * 1024,
      /** What a JVM uses outside its heap: direct buffers, metaspace, thread stacks. */
      jvmOffHeapMb: 256,
      /** Share of its heap a JVM has resident once started (D119). */
      jvmBaselineHeapShare: 0.25,
      /** Heap used at which a garbage collection runs (D119). */
      jvmGcTriggerShare: 0.7,
      /**
       * Heap still used after a garbage collection: the live data (D119). Below the baseline, so
       * heap used never passes what's resident.
       */
      jvmLiveHeapShare: 0.2,
    },
    /** Heap a JVM allocates per request, in MB (D119): it makes more of its heap resident. */
    heapAllocationMb: {
      searchQuery: 2,
      searchIndex: 1,
      searchCoordinate: 0.1,
    },
    /** A VM box turns amber from this share of its CPU (D103); red when its components are starved. */
    cpuWarningShare: 0.8,
  },
  replication: {
    /**
     * Least gap between two replication packets on one line, as a fraction of the line (D080): at
     * most 1 / 0.25 = 4 dots on a line, so they stay apart. A packet stands for every write
     * streamed since the last one (D008 sampling); the line's rate still counts each write.
     */
    minPacketSpacing: 0.25,
  },
  /** Money (D171, D172, D179), in dollars. Every number here is a first value to tune. */
  /** Users who come and go on their own (D182). */
  users: {
    /** Seconds of a website's requests that decide: at most `history.fineSeconds`. */
    windowSeconds: 20,
    /** Share of requests served from which a website gains users. */
    healthyShare: 0.99,
    /**
     * Share of its users a healthy website gains a minute (D185), by how many releases it is
     * behind: up to date, 1 behind, 2 behind, then 3 or more, where it loses some.
     */
    growthPerMinute: [0.06, 0.03, 0, -0.03],
    /** Share of its users a website loses a minute when every request fails; in proportion below. */
    lossPerMinute: 0.25,
    /** Users who never leave: a new website's (D127), so the player can always go on (D169). */
    loyalCore: 500,
  },
  /** New versions of databases, caches, search and load balancers (D203). First values to tune. */
  software: {
    /** Seconds between two releases of one software, on average... */
    everySeconds: 600,
    /** ...each time up to this share shorter or longer. */
    spreadShare: 0.25,
    /** Crashes a minute of one component, by how many releases it is behind: 0, 1, 2, then 3 or more. */
    crashesPerMinute: [0, 0, 0.1, 0.2],
  },
  /** VMs that fail on their own (D204). First values to tune. */
  vmFailures: {
    /** Game seconds between two failures of one VM, on average, whatever its size or load. */
    everySeconds: 3600,
    /** They begin the first time the player runs this many VMs, so a beginner's only server is safe. */
    fromVms: 3,
  },
  /** New versions of the apps, which the player deploys (D185). First values to tune. */
  releases: {
    /** Seconds between two releases of a website's app, on average... */
    everySeconds: 240,
    /** ...each time up to this share shorter or longer. */
    spreadShare: 0.25,
    /** Share of releases that bring features, a new minor version; the others are fixes (D199). */
    featureShare: 0.2,
    /** How long a website's app servers may run different versions before requests fail. */
    mixGraceSeconds: 60,
    /**
     * Share of requests that fail past it when two always land on different versions: 5% with half of
     * the servers on each of two versions.
     */
    mixFailShare: 0.1,
  },
  money: {
    /** What a new world starts with. */
    start: 1000,
    /** What a served request pays: 1,000 users (10 requests/s) earn $45 a minute (D207). */
    perServedRequest: 45 / 600,
    /** Seconds of a website's requests its availability counts: at most `history.requestsFineSeconds`. */
    availabilityWindowSeconds: 300,
    /** Income by availability, by the nines like SLA tiers (D172, D207), best first. */
    availabilityTiers: [
      { from: 0.999, factor: 1.25 },
      { from: 0.99, factor: 1 },
      { from: 0, factor: 0.5 },
    ],
    /** The availability counted before a website's first request: the plain rate. */
    plainAvailability: 0.99,
    /** Seconds the income shown is averaged over. */
    rateWindowSeconds: 10,
    /** What one general purpose vCPU costs a minute. */
    perVcpuMinute: 10,
    /** Price per vCPU against general purpose, rounded from Azure's (docs/research/vm-sizes.md). */
    familyFactor: { general: 1, memory: 1.3, compute: 0.9 },
    /** How far below zero the balance can go: there, the provider stops VMs. */
    debtLimit: 1000,
    /** Seconds between two VMs stopped by the provider, and before the first. */
    providerStopSeconds: 10,
  },
  /** The Billing tab's history (D180). */
  billing: {
    /** Game seconds each point covers; kept for `historySeconds`. */
    sampleSeconds: 5,
  },
  /** Tech points (D174 to D177). Every number here is a first value to tune. */
  tech: {
    /** What the player earns on their own, without any website: 1 point a minute. */
    pointsPerSecond: 1 / 60,
    /** Share of it left while a website isn't reliable: the player is firefighting (D169). */
    firefightingShare: 0.5,
    /** A website is reliable when it served at least this share of its last requests... */
    reliableShare: 0.99,
    /** ...over this many seconds. */
    reliableWindowSeconds: 60,
    /** How long a website must serve a milestone's users reliably before it pays. */
    milestoneHoldSeconds: 60,
    /**
     * User milestones: `points` and `money` (D172) once per website, and `perMinute` for as long as it serves that many
     * users reliably, in place of the milestone's before it (D177). The first fits one app on the
     * smallest VM. From 5,000 users up, `perMinute` is 1 per 5,000 users: one big website earns as
     * much as two half its size.
     */
    milestones: [
      { users: 750, points: 3, money: 150, perMinute: 0.25 },
      { users: 2000, points: 5, money: 400, perMinute: 0.5 },
      { users: 5000, points: 10, money: 1000, perMinute: 1 },
      { users: 10000, points: 20, money: 2000, perMinute: 2 },
      { users: 20000, points: 40, money: 4000, perMinute: 4 },
    ],
    /**
     * Prices of the VM sizes, by tier (D178): each costs about 3 times the one before, as the rate
     * grows with the websites (D177). General purpose I is there from the start.
     */
    sizePrices: {
      general: [0, 5, 20, 60, 150, 400],
      memory: [20, 60, 150, 400],
      compute: [20, 60, 150, 400],
    },
    /** Prices of the other upgrades. */
    prices: { groups: 5, vmAutoReboot: 15, rolloutGraceful: 10, cd: 25, rolloutStartFirst: 80 },
  },
} as const;
