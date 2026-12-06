# MySQL: how it is run in real life

Facts about MySQL (InnoDB) replication and operations, for the MySQL component (D051). Facts, not design: gameplay ideas go in [IDEAS.md](../IDEAS.md).

Sources: the MySQL 8.0/8.4 Reference Manual, [Replication](https://dev.mysql.com/doc/refman/8.0/en/replication.html), [Replication terminology changes](https://dev.mysql.com/doc/refman/8.0/en/replication-howto.html), [`super_read_only`](https://dev.mysql.com/doc/refman/8.0/en/server-system-variables.html#sysvar_super_read_only), [Semisynchronous replication](https://dev.mysql.com/doc/refman/8.0/en/replication-semisync.html), [Group Replication](https://dev.mysql.com/doc/refman/8.0/en/group-replication.html), [MySQL Router](https://dev.mysql.com/doc/mysql-router/8.0/en/), [Clone plugin](https://dev.mysql.com/doc/refman/8.0/en/clone-plugin.html).

## Vocabulary

- **Source** (formerly "master") and **replica** (formerly "slave"). MySQL 8.0.22+ renamed the statements: `CHANGE REPLICATION SOURCE TO`, `START REPLICA`, `STOP REPLICA`, `SHOW REPLICA STATUS` (8.0.22 / 8.0.23). Old names are deprecated.
- **Binary log (binlog)**: the source writes every change to it; replicas fetch it (I/O or "receiver" thread) into a **relay log**, then apply it (SQL or "applier" thread, parallel with `replica_parallel_workers`).
- **GTID** (global transaction ID, `server_uuid:N`): identifies each transaction, so a replica can be re-pointed at a new source with `SOURCE_AUTO_POSITION = 1` instead of binlog file + position.
- Formats: `binlog_format = ROW` is the default since 5.7.7 (statement and mixed exist).

## Databases inside a server

- In MySQL, a **database** and a **schema** are the same thing (`CREATE SCHEMA` is a synonym of `CREATE DATABASE`). One server holds many. ([docs](https://dev.mysql.com/doc/refman/8.0/en/create-database.html))
- Built-in ones: `mysql` (users, privileges), `information_schema`, `performance_schema`, `sys`. List them with `SHOW DATABASES`.
- Connecting to a database that doesn't exist: `ERROR 1049 (42000): Unknown database 'name'`.
- Replication copies every database by default (filters like `replicate-do-db` exist but are error-prone).

## Replication modes

| Mode                                   | How it works                                                                                                             | Trade-off                                                                                                                      |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| **Asynchronous** (default)             | The source commits, replicas pull the binlog afterward                                                                   | Fast; commits not yet received are **lost** on failover. Lag shows as `Seconds_Behind_Source`                                  |
| **Semi-synchronous** (plugin)          | A commit waits until at least one replica has the event in its relay log (`rpl_semi_sync_source_wait_for_replica_count`) | No loss of acknowledged commits if one replica has it. Falls back to async after `rpl_semi_sync_source_timeout` (10 s default) |
| **Group Replication / InnoDB Cluster** | Paxos-based group, single-primary mode by default (multi-primary possible); automatic primary election                   | Built-in automatic failover; needs 3+ members for a majority; more operational complexity                                      |
| **Delayed replica**                    | `SOURCE_DELAY = N` seconds                                                                                               | Protection against human mistakes, like a Postgres delayed standby                                                             |

Facts worth knowing:

- Replicas are made read-only with `read_only = ON` and `super_read_only = ON`. A write fails with `ERROR 1290 (HY000): The MySQL server is running with the --super-read-only option so it cannot execute this statement`.
- Nothing stops a writable replica from accepting writes if `read_only` is forgotten: data drift (errant transactions) is a classic incident.
- A new replica is seeded from a copy of the source: the **Clone plugin** (8.0.17+), `mysqldump` / `mysqlpump`, or physical backups (Percona XtraBackup, MySQL Enterprise Backup).
- Defaults: port 3306, `max_connections = 151`.

## Failover: plain replication doesn't do it by itself

- Async and semi-sync replication have **no automatic failover**. A manual promotion is roughly: make sure the chosen replica applied all it received, `STOP REPLICA; RESET REPLICA ALL;`, `SET GLOBAL super_read_only = OFF; SET GLOBAL read_only = OFF;`, then point the other replicas at it (`CHANGE REPLICATION SOURCE TO ... SOURCE_AUTO_POSITION = 1`) and move the app.
- Tools that automate it: **Orchestrator** (topology discovery and recovery, widely used, GitHub), **MHA** (older), **InnoDB Cluster** (Group Replication + MySQL Shell + MySQL Router), managed services (RDS Multi-AZ, Cloud SQL HA).
- A former source that comes back must not take writes: it is re-pointed as a replica (with GTIDs), or rebuilt if it has errant transactions.

## How apps find the source

- The classic MySQL client libraries don't have libpq's `target_session_attrs`. Connector/J has multi-host URLs with failover and `replication:` / `loadbalance:` modes; other drivers vary _(unverified per driver)_.
- Most setups put something in front: **MySQL Router** (with InnoDB Cluster, read-write and read-only ports), **ProxySQL** (query routing, read/write split by rules, connection pooling), HAProxy with a health check, a VIP, or a DNS name updated on failover.

## Common failure modes (good incident material)

- Replication lag growing (big transactions, single-threaded apply, long `ALTER TABLE`), then stale reads on replicas.
- Replication stopped by an error on the replica (duplicate key, missing row: `Last_SQL_Error`), often after someone wrote on the replica.
- The binlog fills the disk (`binlog_expire_logs_seconds`, 30 days by default in 8.0).
- `Too many connections` when `max_connections` is reached.
- Split brain after a failover if the old source still takes writes.
