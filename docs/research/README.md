# Research notes

One file per real-world software the game imitates (D030): how it is actually deployed and operated (topologies, replication, failover, defaults, failure modes), with sources. These are **facts, not design**: they are not decisions, and gameplay ideas built on them go in [IDEAS.md](../IDEAS.md).

Read the matching file before modeling or changing a component. When a session researches something new, add it here, with a source link, and mark numbers it couldn't verify as _(unverified)_.

| File                                       | Covers                                                                  | Game component             |
| ------------------------------------------ | ----------------------------------------------------------------------- | -------------------------- |
| [postgres.md](postgres.md)                 | Replication modes, topologies, Patroni/failover, poolers, managed, PITR | Postgres                   |
| [mysql.md](mysql.md)                       | Replication modes, read-only replicas, failover tools, routers          | MySQL                      |
| [redis.md](redis.md)                       | Replication, Sentinel, Cluster, persistence, eviction, use cases        | Redis                      |
| [load-balancer.md](load-balancer.md)       | L4/L7, algorithms, health checks, draining, LB high availability        | Load balancer              |
| [dns.md](dns.md)                           | Records, TTL caching, DNS failover and routing, failure modes           | Website (its domain)       |
| [elasticsearch.md](elasticsearch.md)       | Master election, quorum, shards, primary-backup replication, health     | Elasticsearch              |
| [linux-cpu.md](linux-cpu.md)               | CPU sharing on a VM, single-threaded caps, cgroup throttling, steal     | VMs (capacity, D098)       |
| [resource-usage.md](resource-usage.md)     | CPU per request, memory per process with usual configs, by runtime      | All (capacity, D100, D106) |
| [vm-sizes.md](vm-sizes.md)                 | Cloud VM size families: general purpose, memory and compute optimized   | VMs (sizes, D105)          |
| [vm-recovery.md](vm-recovery.md)           | What a cloud does when a VM or its host fails                           | VMs (auto reboot, D167)    |
| [game-progression.md](game-progression.md) | How other games earn and spend tech points, several currencies          | None: game design (I-163)  |
