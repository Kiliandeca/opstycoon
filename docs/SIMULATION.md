# Simulation Model

Approved content and what's implemented. Proposals for later (flow-based traffic, consensus module, partitions...) are in [IDEAS.md](IDEAS.md) (I-062 to I-069).

## Approved principles

- **Tick-based behavioral model** ([D003](DECISIONS.md)): we model the observable behavior of real systems (quorum, elections, replication lag, health checks...), not individual protocol messages. Messages are abstracted but can be visualized.
- **Pure TypeScript** ([D001](DECISIONS.md)), with no React dependency ([D010](DECISIONS.md)).
- **Deterministic** ([D012](DECISIONS.md)): a seeded RNG stored in the state, a fixed tick of 1/60 s, and game speed changing the number of ticks per real second.
- **Traffic is shown as sampled packets** ([D008](DECISIONS.md)): each packet stands for a share of the traffic.

## Implemented (first iteration, D014)

Order of systems in one tick (`src/sim/tick.ts`):

1. **Health checks** (`systems/healthChecks.ts`): every load balancer probes its backends every 1 s. Unhealthy after 3 failed probes, healthy again after 2 successful ones. A crashed server keeps receiving traffic until it is detected.
2. **DNS caches** (`systems/dns.ts`): each website's 20 resolver groups count down their cache in DNS time (10× faster, D045) and re-read the website's wires (its records) when it expires (D041). During a DNS provider outage (D043) an expiring cache can't refresh, and that group's requests fail at the website (`dnsFailure`).
3. **Traffic spawn** (`systems/traffic.ts`): each website emits packets at `users × 0.01` per second (D019), one packet per request at this scale, sent to a random record cached by a random resolver group (D040, D041). A cached record whose server was deleted fails at the website (`connectionFailed`). 30% are writes, times the website's write-share trait (10% to 60%, D057, D058), the rest reads.
4. **Packet movement and routing**: a packet takes 0.45 s per hop and carries the website it's for. On arrival, the node's component definition decides to forward, serve or fail it. A packet arriving at a node that isn't running fails. Load balancers route by Host (D021).
5. **Outcome pruning**: served or failed outcomes are kept 0.6 s for display.
6. **Metrics**: per-node and global rates, computed once per second.

**Databases** (D052 to D060, `src/sim/databases.ts`): when a SQL node serves a website's request, the website's logical database is created on every member of that cluster if it doesn't exist anywhere yet (start size 8 to 64 MB times the app's data-size trait). Once created, a cluster without it fails the request (`unknownDatabase`). A served write grows the database on every member of the cluster by 2 KB × the data-size trait × 10 (data time, D057). A node leaving a cluster keeps its copy; a node joining one copies the cluster's data and loses its own (D060). Size has no other effect yet (D059).

There is no failover system: Postgres and MySQL failover is manual (D031, D051). The player promotes a replica (a command); a repaired former primary comes back as a replica.

**VMs** (D033, `src/sim/vms.ts`): every component but a website runs on a VM, and several can share one (D034). A node is running when its own process is up **and** its VM is up (`isRunning`). Killing a VM stops everything on it at once; repairing it brings back what was running, while a component killed on its own stays down. Health checks, routing and promotion all use `isRunning`, so to a load balancer a dead VM looks like crashed servers (detected after 3 probes). Moving a component to another VM is instant (D037).

All timings live in `src/sim/config.ts`.

### Known simplifications (to revisit)

- Packets are a visual sample; there's no capacity, saturation or latency model yet.
- There's no replication lag or data loss on failover yet: every member of a cluster holds the same data, so promoting a replica loses nothing.
- Database size has no effect (D059): no disk, backup or cloning time.
- All websites share a Redis if wired to the same one; cache keys aren't separated per website.
- An app's SQL wires act as its connection-string host list (D031): it sees a promotion instantly, with no reconnect delay or DNS/VIP discovery. Real MySQL apps usually need a router or proxy (MySQL Router, ProxySQL) for this.
- A cache app sees a down Redis instantly and reads from SQL, with no connection timeout (D051).
- DNS (D041): 20 resolver groups instead of real per-client caches, no negative caching, no client retry when a target is dead, and the provider outage is player-triggered, 300 DNS seconds (D042, D043).
- VMs have no size, capacity or events of their own yet (I-118); moving a component and repairing a VM are instant (I-119).
