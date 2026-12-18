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
3. **Elasticsearch clusters** (`systems/searchCluster.ts`, D084 to D087): each node notes when it stopped running. The rest of its cluster notices at once if its process died, after 30 s if its VM died (D085). Without a master, the running members of the voting configuration elect one at random among themselves if they are more than half of it; a master that loses that majority steps down. The master then removes the nodes noticed gone (a replica of each primary they held is promoted at once; their missing replicas wait 1 min, keeping the copies on their disks for when they come back), accepts the running nodes that join, and updates the voting configuration (master first, then current voters, then new members, then departed voters only to keep 3 once it has had 3; odd size). It allocates missing copies (a node back in time first, then the least loaded running node without a copy of that index), turns a lost primary into a red index (back when its node returns, empty again if that node was deleted), moves one copy at a time from the busiest node to the idlest when they differ by 2 (rebalancing), and copies initializing shards at 40 MB/s, real time.
4. **Traffic spawn** (`systems/traffic.ts`): each website emits packets at `users × 0.01` per second (D019), one packet per request at this scale, sent to a random record cached by a random resolver group (D040, D041). A cached record whose server was deleted fails at the website (`connectionFailed`). 30% are writes, times the website's write-share trait (10% to 60%, D057, D058), the rest reads.
5. **Packet movement and routing**: a packet takes 0.45 s per hop and carries the website it's for. On arrival, the node's component definition decides to forward, serve or fail it. A packet arriving at a node that isn't running fails. Load balancers route by Host (D021). A search app's app server sends 30% of its reads to Elasticsearch, round robin over its running wired nodes; when SQL's answer to a write comes back through the app server, the app sends it on to Elasticsearch before answering (D083), and fails it there without any Elasticsearch wired. The receiving Elasticsearch node picks one of the website's indices (creating it on first use) and forwards a write to its primary, a search to one started copy (its own first, otherwise the least busy), straight across the cluster (D088). Without a master, writes fail (`noMaster`); without a copy to serve, the request fails (`shardUnavailable`). A write served by its primary waits there until its replicas acknowledged it.
6. **Replication stream** (`systems/replication.ts`, D079): when a SQL primary serves a write, it streams a WAL record or binlog event to each running replica of its cluster, along the replication line, at the same 0.45 s per hop. A new packet leaves only once the last one on that line has gone a quarter of the way (D080); writes in between ride with it, and the line's rate counts them all. Reads send none. These packets don't route, fail or change data; one heading to a replica that died or was deleted is dropped. Their rate per replica is computed with the metrics.
7. **Elasticsearch messages** (`systems/searchCluster.ts`, D088): a write served by a primary is sent to each other copy of its shard, one packet per line at most every quarter of the line (like D080: later writes ride with it); reaching a running replica, it turns into an acknowledgement back to the primary, and the writes waiting on it go on once it arrives. A copy on a node that doesn't run is dropped from the shard instead of waited for. Initializing copies receive a stream of recovery packets. Messages to or from a node that stopped are lost.
8. **Outcome pruning**: served or failed outcomes are kept 0.6 s for display.
9. **Metrics**: per-node and global rates, computed once per second.

**Databases** (D052 to D060, `src/sim/databases.ts`): when a SQL node serves a website's request, the website's logical database is created on every member of that cluster if it doesn't exist anywhere yet (start size 8 to 64 MB times the app's data-size trait). Once created, a cluster without it fails the request (`unknownDatabase`). A served write grows the database on every member of the cluster by 2 KB × the data-size trait × 10 (data time, D057). A node leaving a cluster keeps its copy; a node joining one copies the cluster's data and loses its own (D060). Size has no other effect yet (D059).

There is no failover system: Postgres and MySQL failover is manual (D031, D051). The player promotes a replica (a command); a repaired former primary comes back as a replica.

**VMs** (D033, `src/sim/vms.ts`): every component but a website runs on a VM, and several can share one (D034). A node is running when its own process is up **and** its VM is up (`isRunning`). Killing a VM stops everything on it at once; repairing it brings back what was running, while a component killed on its own stays down. Health checks, routing and promotion all use `isRunning`, so to a load balancer a dead VM looks like crashed servers (detected after 3 probes). Moving a component to another VM is instant (D037).

All timings live in `src/sim/config.ts`.

### Known simplifications (to revisit)

- Packets are a visual sample; there's no capacity, saturation or latency model yet.
- There's no replication lag or data loss on failover yet: every member of a cluster holds the same data, so promoting a replica loses nothing. Replication packets (D079) only show the stream; a replica that was down doesn't catch up, and there are no status updates, keepalives or heartbeats.
- Database size has no effect (D059): no disk, backup or cloning time.
- All websites share a Redis if wired to the same one; cache keys aren't separated per website.
- An app's SQL wires act as its connection-string host list (D031): it sees a promotion instantly, with no reconnect delay or DNS/VIP discovery. Real MySQL apps usually need a router or proxy (MySQL Router, ProxySQL) for this.
- A cache app sees a down Redis instantly and reads from SQL, with no connection timeout (D051).
- DNS (D041): 20 resolver groups instead of real per-client caches, no negative caching, no client retry when a target is dead, and the provider outage is player-triggered, 300 DNS seconds (D042, D043).
- VMs have no size, capacity or events of their own yet (I-118); moving a component is instant (I-119). Repairs take 5 s of real time, but that timer lives in the UI (`src/ui/simulation/repairs.ts`): the engine still sees an instant `setNodeUp` / `setVmUp` at the end (D095).
- Elasticsearch: one primary shard per index; the cluster state lives in one place, not per node (no publication, no stale state on a node cut off from the master); a node outside the cluster (waiting to join, or removed) rejects every request; a replica shard that fails a write is dropped at once, with no timeout; recovery copies the whole size, with no sequence-number shortcut except for a node back within the minute; no disk watermarks, capacity or latency.
