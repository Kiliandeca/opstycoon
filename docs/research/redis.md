# Redis: how it is run in real life

Reference notes for modeling Redis (D030). These are facts about the real system, not game design. Gameplay ideas go in [IDEAS.md](../IDEAS.md).

Confidence: facts without a source link come from general knowledge of Redis 6 to 7 and Valkey. Numbers marked _(unverified)_ should be checked before the game relies on them.

## Basics

- In-memory key-value store; data structures: strings, hashes, lists, sets, sorted sets, streams, bitmaps, HyperLogLog, geo.
- Commands execute on **one main thread** (I/O threads exist since 6.0 for network work). One slow command (`KEYS *`, a huge `SMEMBERS`, a big Lua script) blocks every client.
- Default port 6379. Keys can have a TTL (`EXPIRE`, `SET ... EX`).

## Topologies

| Setup                              | How it works                                                                                                                                         | Notes                                                                                      |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| **Standalone**                     | One node                                                                                                                                             | Most caches start here. Restart = cache empty unless persistence is on                     |
| **Primary + replicas**             | `REPLICAOF host port`. **Asynchronous** replication. Replicas are read-only by default (`replica-read-only yes`)                                     | Reads can go to replicas (may be stale). No automatic failover by itself                   |
| **Sentinel**                       | Separate Sentinel processes watch a primary and its replicas, and promote a replica on failure. Clients ask Sentinel for the current primary address | HA for a single dataset (no sharding). Needs at least 3 Sentinels on separate machines     |
| **Redis Cluster**                  | Data sharded across several primaries, each with replicas. Built-in failover                                                                         | Scales writes and memory. Clients must be cluster-aware. Multi-key ops limited to one slot |
| **Client-side sharding / proxies** | Twemproxy, Envoy redis proxy, or the client hashing keys across independent nodes                                                                    | Older pattern, before or instead of Cluster                                                |

### Replication facts

- A replica first gets a **full sync**: the primary forks, writes an RDB snapshot, sends it, then streams commands.
- After a short disconnect, **partial resync** (`PSYNC`) uses the replication backlog (`repl-backlog-size`, default 1 MB). If the gap is bigger, a new full sync happens; many replicas doing this at once is a **resync storm**.
- `WAIT numreplicas timeout` lets a client wait for replication, but it doesn't make Redis strongly consistent.
- `min-replicas-to-write` / `min-replicas-max-lag`: the primary refuses writes when too few replicas are connected, limiting data loss in a partition.

### Sentinel facts

- Each Sentinel marks a primary **subjectively down** (SDOWN) after `down-after-milliseconds` (default 30000) with no valid reply.
- When **quorum** Sentinels agree, it becomes **objectively down** (ODOWN). Quorum is configurable (e.g. 2 of 3).
- To actually fail over, a Sentinel must be elected leader by a **majority** of all Sentinels (not just quorum).
- The best replica is picked by `replica-priority`, then replication offset (most data), then run ID.
- `failover-timeout` default 180000 ms.
- Async replication means **acknowledged writes can be lost** on failover.
- The old primary, when back, is reconfigured as a replica of the new one.

### Redis Cluster facts

- **16384 hash slots**; a key's slot = `CRC16(key) mod 16384`. **Hash tags** `{user42}:cart` force related keys into the same slot.
- A client hitting the wrong node gets `MOVED slot host:port` (permanent) or `ASK` (during resharding).
- Failure detection via a gossip bus (port + 10000): a primary unreachable for `cluster-node-timeout` (default 15000 ms) is marked failed by a majority of primaries, and one of its replicas is promoted.
- `cluster-require-full-coverage yes` (default): if any slot has no live primary, **the whole cluster stops accepting queries**.
- Minimum sensible size: 3 primaries + 3 replicas.

## Persistence

- **None**: pure cache, restart = empty (a cold cache, so a DB load spike).
- **RDB**: periodic snapshots via `fork()`. Lose everything since the last snapshot on crash. Fork on a big dataset can pause for a while and doubles memory in the worst case (copy-on-write).
- **AOF**: logs every write. `appendfsync everysec` (default, lose ~1 s), `always` (slow, safest), `no` (OS decides). Rewritten periodically in the background.
- RDB + AOF together is common for data that matters.

## Memory and eviction

- `maxmemory` caps memory. When reached, `maxmemory-policy` decides:
  - `noeviction` (the default): writes fail with an OOM error, reads still work.
  - `allkeys-lru`, `allkeys-lfu`, `allkeys-random`: evict any key (typical for a pure cache).
  - `volatile-lru`, `volatile-lfu`, `volatile-random`, `volatile-ttl`: evict only keys with a TTL.
- LRU/LFU are **approximated** by sampling (`maxmemory-samples`, default 5).
- Managed services often default to a `volatile-*` policy rather than `noeviction` _(unverified per provider)_.

## How it's used

- **Cache-aside** (most common): the app reads Redis; on a miss, reads the DB, then writes Redis with a TTL. Writes go to the DB and invalidate or update the cache.
- **Read-through / write-through / write-behind**: less common, usually via a library.
- **Session store**, **rate limiting** (`INCR` + `EXPIRE`), **leaderboards** (sorted sets), **queues** (lists with `BLPOP`, or Streams with consumer groups), **pub/sub** (fire-and-forget, no persistence), **distributed locks** (`SET key val NX PX 30000`; Redlock across nodes is debated).
- If Redis holds only cache data, losing it hurts performance, not correctness. If it holds sessions or queues, losing it loses data.

## Active-active vs active-passive

- Open-source Redis/Valkey replication and Sentinel are **active-passive**: one writable primary per dataset (Cluster: one per slot range).
- **Active-Active** (multi-primary, multi-region) exists only in **Redis Enterprise / Redis Cloud**, using CRDTs to merge concurrent writes.

## Common failure modes (good incident material)

- **Cache stampede / thundering herd**: a hot key expires (or Redis restarts empty) and many requests hit the DB at once.
- **Hot key**: one key gets most traffic and saturates a single node/shard.
- **Big key**: a multi-MB value or huge collection; slow to read, delete or migrate; blocks the thread.
- **OOM with `noeviction`**: writes start failing.
- **Fork latency** during RDB/AOF rewrite on large datasets.
- **Full resync storm** after a network blip.
- **Lost writes on failover** (async replication).
- **Cluster down** because one slot range lost its primary and replicas.
- Slow commands (`KEYS *`) blocking everyone; visible in `SLOWLOG`.

## Licensing and forks (matters for "which Redis" in the game's flavor text)

- Redis ≤ 7.2: BSD-3-Clause. Redis 7.4 (March 2024): RSALv2 / SSPLv1, which are not open source. This triggered **Valkey**, a Linux Foundation fork from 7.2.4, BSD-3-Clause, backed by AWS, Google, Oracle and others.
- Redis 8 (GA May 2025) added **AGPLv3** as a third license option.
- Sources: [redis.io licenses](https://redis.io/legal/licenses/), [InfoQ](https://www.infoq.com/news/2025/05/redis-agpl-license), [The Register](https://www.theregister.com/2025/05/01/redis_returns_to_open_source/).
- Other compatible engines: KeyDB (multi-threaded), Dragonfly.

## Managed offerings

- **AWS ElastiCache** (Redis OSS / Valkey; cluster mode disabled = primary + replicas, enabled = sharded), **AWS MemoryDB** (durable, multi-AZ transaction log), **Google Memorystore**, **Azure Cache for Redis**, **Redis Cloud**.

## Updates and security

Researched 2026-12-28, from search summaries of the pages: check before quoting.

- **RediShell (CVE-2025-49844)**: a critical remote code execution bug, fixed on 2025-10-03. The advice was to update at once, exposed servers first ([Wiz](https://www.wiz.io/blog/wiz-research-redis-rce-cve-2025-49844)). No confirmed exploitation was found in the search.
- Exposed or unpatched Redis servers have been used to run cryptominers and ransomware (P2PInfect, Redigo, HeadCrab, Migo) ([Infosecurity Magazine](https://www.infosecurity-magazine.com/news/redis-servers-remote-exploitation)).
