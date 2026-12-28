# PostgreSQL: how it is run in real life

Reference notes for modeling Postgres (D030). These are facts about the real system, not game design. Gameplay ideas built on them are in [IDEAS.md](../IDEAS.md) (I-112, I-113).

Confidence: facts without a source link come from general knowledge of PostgreSQL 13 to 17 and the common tools. Numbers marked _(unverified)_ should be checked before the game relies on them.

## Vocabulary

- **Primary** (formerly "master"): the only node that accepts writes. **Standby** / **replica**: a copy that replays the primary's WAL.
- **WAL** (write-ahead log): every change is written to the WAL first. Replication streams WAL records.
- **Hot standby**: a standby that accepts read-only queries (`hot_standby = on`, the default since PG 10). A **warm standby** replays WAL but refuses connections.
- **Timeline**: each promotion starts a new timeline ID. A former primary that wrote past the fork point has diverged and can't simply follow the new one.
- **Replication slot**: makes the primary keep WAL until a given standby has consumed it. Prevents a lagging standby from falling too far behind, but an abandoned slot fills the primary's disk.

## How streaming replication moves data (the message flow)

Researched 2026-12-18 from the PostgreSQL docs: [26.2.5 Streaming Replication](https://www.postgresql.org/docs/current/warm-standby.html#STREAMING-REPLICATION), [19.6 Replication settings](https://www.postgresql.org/docs/current/runtime-config-replication.html), [54.4 Streaming replication protocol](https://www.postgresql.org/docs/current/protocol-replication.html), [27.2.4 pg_stat_replication](https://www.postgresql.org/docs/current/monitoring-stats.html#MONITORING-PG-STAT-REPLICATION-VIEW).

- **The standby opens the connection** to the primary (`primary_conninfo`). A **walreceiver** process runs on the standby and a matching **walsender** on the primary; the standby's WAL replay (startup) process applies what was received.
- **Then the primary pushes**: it "streams WAL records to the standby as they're generated, without waiting for the WAL file to be filled". After a commit record is flushed on the primary, it is sent. So data flows primary → standby, record by record, not in 16 MB segments (that's log shipping).
- **Only changes make WAL.** Writes (INSERT, UPDATE, DELETE, DDL) generate WAL; plain reads essentially don't _(unverified detail: hint-bit updates can write WAL with `wal_log_hints` or data checksums, and page pruning can too)_.
- **The standby reports back** with a **standby status update** (message `'r'`): the WAL positions it has **written**, **flushed** and **applied**. Sent when the write or flush position changes, and at least every `wal_receiver_status_interval` (**10 s** default). With `hot_standby_feedback = on` (default **off**) it also sends its oldest snapshot (`'h'` message), which stops the primary from vacuuming rows the standby's queries still need (bloat on the primary).
- **Keepalives**: the primary sends keepalive messages (`'k'`, with its current end of WAL, optionally asking for an immediate reply). `wal_sender_timeout` and `wal_receiver_timeout` are both **60 s** by default: an idle or broken connection is dropped after that.
- **Synchronous commit** (only when `synchronous_standby_names` is set, default empty): with `synchronous_commit = on` (the default) a commit waits for the sync standby to have **flushed** the commit record; `remote_write` waits only for it to be written to the standby's OS; `remote_apply` waits until it is **replayed**, so visible to queries there. Read-only transactions never wait.
- **Monitoring**: `pg_stat_replication` on the primary has one row per walsender, with `sent_lsn`, `write_lsn`, `flush_lsn`, `replay_lsn` and the matching `write_lag`, `flush_lag`, `replay_lag` (times), plus `state` (`startup`, `catchup`, `streaming`, `backup`, `stopping`) and `sync_state`. A standby must reach `streaming` before it can be synchronous. _(Column meanings from a summary of the page; check the live page before quoting.)_

## Replication modes

| Mode                                 | How it works                                                                                                                                                        | Trade-off                                                                                                                |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Asynchronous streaming** (default) | The primary commits locally, WAL is sent to standbys afterward                                                                                                      | Fast. On failover, the last commits not yet received by the standby are **lost** (replication lag = potential data loss) |
| **Synchronous streaming**            | `synchronous_standby_names` lists standbys; a commit waits for them. `synchronous_commit` chooses how far: `remote_write`, `on` (flushed), `remote_apply` (visible) | No data loss on failover. Every write pays a network round trip. If all sync standbys are gone, **writes hang**          |
| **Quorum commit** (PG 10+)           | `synchronous_standby_names = 'ANY 2 (s1, s2, s3)'`: wait for any N of the list                                                                                      | Tolerates one slow standby while staying durable                                                                         |
| **Cascading**                        | A standby streams from another standby instead of the primary                                                                                                       | Offloads the primary (many replicas, cross-region). Adds lag at each hop                                                 |
| **Delayed standby**                  | `recovery_min_apply_delay = '1h'`: replays WAL with a fixed delay                                                                                                   | A safety net against human error (`DROP TABLE`): stop it before the mistake replays. Never a failover target             |
| **Logical replication** (PG 10+)     | Publications/subscriptions replicate per table, as row changes, not physical WAL                                                                                    | Works across major versions (zero-downtime upgrades), partial data, feeding other systems. The subscriber is writable    |
| **Log shipping / archive recovery**  | WAL files are archived (e.g. to object storage) and replayed by a standby or a restore                                                                              | Basis of backups and PITR; lag of a whole WAL segment (16 MB) unless streaming is also used                              |

Facts worth knowing:

- Replicas are **read-only**. Writes to a standby fail with `cannot execute INSERT in a read-only transaction`.
- **Read-your-writes** isn't guaranteed on async replicas: an app that writes on the primary then reads from a replica may not see its write.
- Long queries on a hot standby can be **cancelled** by WAL replay conflicts (`canceling statement due to conflict with recovery`), unless `hot_standby_feedback = on`, which in turn causes bloat on the primary.
- Defaults: `max_connections = 100`, `max_wal_senders = 10`, `wal_level = replica` (PG 10+), WAL segment 16 MB.

## Topologies, from simple to complex

1. **Standalone**: one node. Backups are the only protection. Common for small apps.
2. **Primary + hot standby (active-passive)**: one standby kept only for failover, receiving no traffic. Classic HA.
3. **Primary + read replicas**: replicas also serve reads, scaling read traffic. Apps (or a proxy) must split reads and writes and tolerate lag.
4. **Synchronous or quorum standbys**: zero data loss on failover (finance, orders). Usually 1 sync + 1 async, or `ANY 1` of 2, so one node down doesn't block writes.
5. **Cascading replicas**: e.g. a cross-region replica that feeds local replicas in that region.
6. **Delayed replica**: one extra standby an hour behind, for recovering from mistakes.
7. **Multi-region / DR**: an async standby (or cascaded cluster) in another region. Failing over to it is usually a manual, deliberate decision because of lag and DNS changes.
8. **Logical replication / CDC**: to another cluster, a data warehouse, or Kafka via Debezium (logical decoding).
9. **Sharding**: data split across several independent clusters by key, done in the app or with **Citus** (coordinator + workers). Each shard is itself a primary + standbys.
10. **Multi-master (active-active)**: not supported by core Postgres. Exists through extensions/products (EDB BDR / PGD, pgactive, pglogical bidirectional) with conflict resolution. Rare and operationally hard. Most "active-active" Postgres claims are really one writer + readable replicas.

## Active-active vs active-passive, precisely

- **Active-passive**: one writable primary; standbys wait (optionally serve reads). This is how essentially all core-Postgres HA works.
- **"Active-active reads"**: the primary writes, replicas read. Still single-writer.
- **True active-active**: several nodes accept writes on the same data, conflicts must be resolved (last-writer-wins, custom handlers). Needs BDR-type tooling.

## Failover: Postgres doesn't do it by itself

Core Postgres has no automatic failover. A standby is promoted with `pg_ctl promote` or `SELECT pg_promote()`. Something outside must decide when.

What a promotion does (researched 2026-12-28): the standby replays the WAL it already has, switches to a new timeline, and opens for writes ([failover](https://www.postgresql.org/docs/current/warm-standby-failover.html)). It doesn't restart, so read-only sessions stay connected _(unverified)_. The default "fast" promotion opens first and runs its checkpoint afterwards _(secondary source)_. It takes about a second when there's little WAL left to replay _(unverified)_, and much longer when there's a lot. Most of a real failover's downtime is noticing the dead primary and deciding, not promoting. The old primary must not come back as a primary: `pg_rewind` turns it into a standby of the new one ([pg_rewind](https://www.postgresql.org/docs/current/app-pgrewind.html)). The game takes 2 s (D202).

- **Patroni** (most common today): one agent per node; leader election through a **DCS** (etcd, Consul, ZooKeeper or Kubernetes). The leader holds a lock key with a TTL and renews it.
  - Defaults: `ttl: 30`, `loop_wait: 10`, `retry_timeout: 10` (seconds). So a crashed primary is typically replaced in **~30 s**, not instantly.
  - If the primary can't reach the DCS, it **demotes itself** (protection against split-brain).
  - `maximum_lag_on_failover` (default 1 MB) keeps too-lagging standbys from being promoted.
  - REST API on port 8008: `GET /primary` (200 only on the leader), `GET /replica` (200 on healthy replicas), used by load balancers.
  - One DCS serves many Patroni clusters, each under its own namespace and scope. Patroni has no minimum number of database nodes: a primary and one standby is fine, but the DCS itself needs 3 or 5 nodes ([Patroni FAQ](https://patroni.readthedocs.io/en/latest/faq.html)).
  - Supports synchronous mode, switchover (planned), and `pg_rewind` to rejoin a former primary.
- **repmgr**: older, witness-node based. **pg_auto_failover** (Citus/Microsoft): a monitor node decides. **Stolon**: Kubernetes-oriented. **CloudNativePG**: Kubernetes operator, now very common on k8s.
- **Rejoining an old primary**: it is on an old timeline and may have unreplicated writes. It must be **rewound** (`pg_rewind`, needs `wal_log_hints` or data checksums) or rebuilt from a base backup (`pg_basebackup`). Those extra writes are discarded.
- **Split-brain**: two nodes both believe they're primary and accept writes, so data diverges. Prevented by a consensus store (DCS), **fencing/STONITH** (kill the old node), or a watchdog.
- **Switchover** = planned role swap (maintenance, upgrades), with no data loss. **Failover** = unplanned.

## How apps find the primary (service discovery)

After a failover the app must stop talking to the old primary. Real options:

- **HAProxy + Patroni health checks**: one port routes to whatever answers 200 on `/primary`, another to `/replica`. Common pattern: port 5000 = writes, 5001 = reads _(port numbers are convention, from Patroni examples)_.
- **Virtual IP** (keepalived/vip-manager) that moves to the new primary.
- **DNS** record updated on failover (Consul DNS, cloud endpoints). Subject to TTLs and client caching.
- **libpq multi-host**: `host=pg1,pg2 target_session_attrs=read-write` makes the client try each host and keep the writable one (PG 10+; `prefer-standby`, `read-only` etc. since PG 14).
- **Kubernetes Services** pointing at the primary pod label (CloudNativePG `-rw`, `-ro`, `-r` services).
- Existing connections to the old primary break; apps must reconnect and retry.

## Connection pooling

Each Postgres connection is a full OS process (several MB). Thousands of app connections overwhelm it, so pools sit in between.

- **PgBouncer**: lightweight single-threaded pooler. Pool modes:
  - `session`: a server connection per client session (safest, least savings).
  - `transaction`: a server connection only during a transaction (the usual choice; big savings). Breaks session state: `SET`, advisory locks, `LISTEN`, temporary tables.
  - `statement`: per statement; no multi-statement transactions.
  - Prepared statements in transaction mode are supported since **1.21.0 (2023-10-17)** via `max_prepared_statements` (default 0 in 1.21, i.e. off) ([announcement](https://www.postgresql.org/about/news/pgbouncer-1210-released-now-with-prepared-statements-2735/), [FAQ](https://pgbouncer.org/faq)). 1.22 added `DISCARD ALL`/`DEALLOCATE ALL` support. A later default of 200 is reported but _(unverified)_.
  - Defaults: `default_pool_size = 20`, `max_client_conn = 100`, listens on 6432.
  - PgBouncer does no failover or read/write splitting itself; it points at one host (often the HAProxy or VIP in front).
- **Pgpool-II**: pooling + read/write load balancing + its own failover/watchdog. Heavier, more features, more pitfalls.
- **PgCat**, **Odyssey**, **Supavisor**: newer multi-threaded poolers, some with sharding/read splitting.
- **App-side pools** (HikariCP, SQLAlchemy pool...) exist in addition; total connections = app instances × pool size, a classic way to exhaust `max_connections`.
- **Classic layout**: app → PgBouncer → HAProxy → Patroni-managed nodes.

### Why a pooler instead of just raising `max_connections`

On a self-hosted server you can set `max_connections = 2000`. It works, but badly:

- **One process per connection.** Each backend is an OS process with its own memory (a few MB at idle, plus `work_mem` per sort/hash in a running query). Thousands of them eat RAM that would otherwise be cache.
- **Throughput peaks at a small number of active connections**, roughly a few per CPU core (the PostgreSQL wiki's rule of thumb: `cores × 2 + disks`). Past that, more concurrent queries only add context switching and lock contention: total throughput goes _down_ and latency up. Before PG 14, even _idle_ connections slowed every query (snapshot computation scaled with connection count); PG 14 fixed most of that.
- **Changing `max_connections` needs a restart.** It also sizes shared memory structures, and replicas must have a value ≥ the primary's.
- **Opening a connection is expensive**: a fork plus authentication (TLS, SCRAM), in the order of milliseconds. Apps that connect per request (PHP, serverless functions, CLI jobs) pay it every time; a pooler keeps server connections warm.
- **Apps hold far more connections than they use.** Every app instance has its own pool (often 10-20), mostly idle. 50 pods × 20 = 1000 connections for maybe 30 active queries. A transaction-mode pooler turns those 1000 client connections into ~20-50 server ones. PgBouncer itself is cheap: about 2 kB per client connection ([pgbouncer.org](https://www.pgbouncer.org/)).

Other things a pooler gives:

- **Planned switchover without errors**: PgBouncer's admin console `PAUSE` waits for running transactions and holds new ones in a queue; you promote/repoint, then `RESUME`. Clients see a short delay instead of errors.
- **One endpoint** to repoint after a failover (edit the host, `RELOAD`), instead of every app's config.
- **Protection from connection storms**: a deploy or autoscaling event that opens thousands of connections queues in the pooler (`max_client_conn`) instead of hitting `too many clients`.
- **Per-database/user limits** (`max_db_connections`, `max_user_connections`, `reserve_pool_size`).

Costs: transaction mode breaks session features (`SET`, advisory locks, `LISTEN/NOTIFY`, temp tables); one extra hop; PgBouncer is single-threaded (one CPU core per process, so big setups run several); and it's a single point of failure unless doubled.

## Databases inside a cluster, and moving one

- One Postgres server (a "cluster" in Postgres terms, plus its replicas) holds **several databases** (`CREATE DATABASE shop`). An app's connection string names one database. Physical replication copies the **whole** cluster: every database, to every replica. ([docs](https://www.postgresql.org/docs/current/manage-ag-overview.html))
- A fresh cluster already has three databases: `postgres` (the default to connect to), `template1` (copied by `CREATE DATABASE`) and `template0` (a pristine template). List them with `\l` in psql or `SELECT datname FROM pg_database`.
- Pointing an app at a server that doesn't have its database fails at connect time with `FATAL:  database "shop" does not exist`. If the database exists but is empty (schema never created), queries fail with `ERROR:  relation "orders" does not exist`. In practice the schema is created by the app's **migrations** (Rails, Django, Flyway, Liquibase...), usually run at deploy time.
- The data only grows unless something deletes it; size drives backup, restore, and replica cloning time (`pg_basebackup` copies the whole data directory).
- **Ways to move a database to another server** (each a real, common practice):
  1. **Dump and restore** (`pg_dump` / `pg_restore`, or `pg_dumpall`): simple, but writes must stop during the copy to avoid losing them, so **downtime grows with size**. ([docs](https://www.postgresql.org/docs/current/app-pgdump.html))
  2. **Physical replica, then promote**: add the new server as a streaming replica, wait until it catches up, stop writes briefly, promote it, repoint apps. Copies the whole cluster, same major version only. Short downtime.
  3. **Logical replication** (PG 10+): `CREATE PUBLICATION` on the source, `CREATE SUBSCRIPTION` on the target; initial copy, then row changes stream until cutover. Per database (even per table), works across major versions, near-zero downtime. Sequences and schema changes (DDL) are **not** replicated and must be handled by hand. ([docs](https://www.postgresql.org/docs/current/logical-replication.html))
  4. **Restore from backup** (base backup + WAL, PITR) on the new server: also the "we lost everything" path. ([docs](https://www.postgresql.org/docs/current/continuous-archiving.html))
- **Data lost on async failover** is the WAL not yet received by the promoted standby: the gap between the old primary's LSN and the standby's received LSN, usually milliseconds to seconds of commits under normal load _(order of magnitude, unverified; depends on network and write rate)_.

## Managed offerings

- **AWS RDS Multi-AZ (instance)**: a synchronous standby in another AZ that is **not readable**; failover flips a DNS endpoint in ~60-120 s _(unverified figure)_. Read replicas are separate, async, and readable.
- **RDS Multi-AZ DB cluster**: one writer + two readable standbys, semi-synchronous.
- **Aurora PostgreSQL**: shared distributed storage (6 copies across 3 AZs); replicas share storage so lag is usually milliseconds; a writer endpoint and a reader endpoint.
- **Google Cloud SQL / AlloyDB**, **Azure Database for PostgreSQL Flexible Server**: similar primary + standby (zone-redundant HA) + read replica models.

## Backups and recovery

- **Logical** (`pg_dump`): portable, slow to restore for big databases, a point in time only.
- **Physical** (`pg_basebackup`, pgBackRest, WAL-G, Barman): a base backup + archived WAL allows **PITR** (point-in-time recovery) to any second.
- RPO depends on WAL archiving frequency; RTO on database size and replay speed.
- Replication is not a backup: a `DROP TABLE` replicates instantly (hence delayed replicas and PITR).

## Overload and timeouts

- `statement_timeout` defaults to **0**, no timeout: a slow query runs as long as it takes, and clients wait unless the app or its driver sets a limit ([postgresqlco.nf](https://postgresqlco.nf/doc/en/param/statement_timeout), [2005 pgsql thread](https://www.postgresql.org/message-id/12191.1124405415%40sss.pgh.pa.us)). Managed services may set their own (AnalyticDB: 3 hours).
- `client_connection_check_interval` defaults to **0** (off): a running query doesn't notice its client disconnected and runs to the end (set, it polls the socket and aborts the query) ([postgresqlco.nf](https://postgresqlco.nf/doc/en/param/client_connection_check_interval/), [AWS RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Appendix.PostgreSQL.CommonDBATasks.DeadConnectionHandling.html)). Turning it on by default was discussed on pgsql-hackers in 2023 and 2026, outcome not checked.
- So an overloaded Postgres doesn't reject: every query gets slower, and the error the user sees comes from whoever gave up first (the app's driver, or the load balancer in front of the app with a 504).

## Common failure modes (good incident material)

- Primary crash → failover delay (detection + election), lost async commits.
- **Replication lag** rising under heavy writes or a slow replica; stale reads.
- **Disk full** from WAL kept by an inactive replication slot or failed archiving.
- **Connection exhaustion** (`FATAL: sorry, too many clients already`).
- **Split-brain** after a network partition without fencing.
- Sync standby down → writes hang.
- Long-running transaction → bloat, vacuum can't clean, and **transaction ID wraparound** risk in extreme cases.
- Replica query cancellations due to replay conflicts.
- Failover succeeds but apps keep the old IP (DNS caching, pool not refreshed).

## Updates (minor releases)

Researched 2026-12-28, from search summaries of the pages: check before quoting.

- Minor releases come at least once every three months, and only fix bugs, security problems and data corruption: no features. The community considers updating less risky than staying on an old minor version ([versioning policy](https://www.postgresql.org/support/versioning/)).
- A minor update replaces the binaries and restarts the server: no dump and restore. With replicas, the usual order is standbys first, then the primary or a switchover _(order unverified)_.
