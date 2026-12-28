# Elasticsearch: how it is run in real life

Reference notes for modeling Elasticsearch (D030). These are facts about the real system, not game design. Gameplay ideas built on them are in [IDEAS.md](../IDEAS.md) (I-056, I-135).

Researched 2026-12-18 from the current Elastic docs (they moved to `elastic.co/docs` in 2025; the old `guide/en/elasticsearch/reference/current` links redirect there). Facts without a link come from general knowledge and are marked _(unverified)_ where it matters.

## Vocabulary

- **Cluster**: a set of nodes sharing one **cluster state** (indices, mappings, shard locations), owned by one **elected master** node.
- **Node roles** (`node.roles`): `master` (master-eligible), `data` (and tiers `data_hot`, `data_warm`, ...), `ingest`, `ml`, `transform`, `remote_cluster_client`, and `voting_only`. Without `node.roles`, a node has **all roles** except `voting_only`. `node.roles: []` makes a **coordinating-only** node (routes requests, holds no data). ([node settings](https://www.elastic.co/docs/reference/elasticsearch/configuration-reference/node-settings))
- **Index**: a logical collection of documents, split into **shards**. Each shard has one **primary** and `number_of_replicas` **replica** copies. A primary and its replica are never on the same node. ([allocation settings](https://www.elastic.co/docs/reference/elasticsearch/configuration-reference/cluster-level-shard-allocation-routing-settings))
- Ports: **9200** HTTP (clients), **9300** transport (node to node).
- **Near real-time**: a new document becomes searchable after the next **refresh**, every `index.refresh_interval` = **1 s** by default (5 s on Serverless); shards with no search traffic for 30 s skip background refreshes. ([index settings](https://www.elastic.co/docs/reference/elasticsearch/index-settings/index-modules))
- **Translog**: each shard's write-ahead log. `index.translog.durability = request` (default) fsyncs it before acknowledging every request; `async` fsyncs every `sync_interval` (5 s) and can lose that much. ([translog](https://www.elastic.co/docs/reference/elasticsearch/index-settings/translog))

## Cluster formation and master election

Source: [discovery and cluster formation](https://www.elastic.co/docs/deploy-manage/distributed-architecture/discovery-cluster-formation), [quorums](https://www.elastic.co/docs/deploy-manage/distributed-architecture/discovery-cluster-formation/modules-discovery-quorums), [voting configuration](https://www.elastic.co/docs/deploy-manage/distributed-architecture/discovery-cluster-formation/modules-discovery-voting), [bootstrapping](https://www.elastic.co/docs/deploy-manage/distributed-architecture/discovery-cluster-formation/modules-discovery-bootstrap-cluster), [settings](https://www.elastic.co/docs/reference/elasticsearch/configuration-reference/discovery-cluster-formation-settings).

- **Discovery**: a node finds the others through `discovery.seed_hosts` (addresses of master-eligible nodes, default `127.0.0.1` / `[::1]`, port 9300).
- **Bootstrapping** a brand-new cluster: `cluster.initial_master_nodes` lists the first master-eligible nodes, identical on each of them; it must be removed once the cluster has formed. Without any discovery setting, a node bootstraps itself as a **single-node cluster**. A node that has joined a cluster never joins another one; two clusters never merge.
- **Quorum**: elections and cluster state changes need **more than half of the voting configuration** (the master-eligible nodes that vote). That's what prevents **split brain**: "No matter how it is configured, Elasticsearch will not suffer from a 'split-brain' inconsistency."
- **Election**: any master-eligible node can start one; elections are scheduled at random times per node and retried with backoff (`cluster.election.initial_timeout` 100 ms, `back_off_time` 100 ms, `duration` 500 ms, `max_timeout` 10 s). Since 7.0 the coordination layer ("Zen2") is Raft-like, with terms _(unverified: from Elastic's 2019 blog on cluster coordination, not the reference docs)_.
- **Odd number of voters**: with an even number of master-eligible nodes, Elasticsearch leaves one out of the voting configuration so it stays odd.
- **Two master-eligible nodes is a trap**: "If there are two or fewer master-eligible nodes, they must all remain available." Losing either one stops the cluster from electing a master. **High availability needs at least 3 master-eligible nodes** (at least 2 of them not voting-only); 3 or 4 tolerate one loss.
- **Auto-shrinking**: `cluster.auto_shrink_voting_configuration` (default `true`) removes departed nodes from the voting configuration as long as it keeps at least 3; to remove master-eligible nodes on purpose, use voting configuration exclusions.
- **Production advice**: a small, fixed number of master-eligible nodes (typically 3), dedicated master nodes separate from data nodes on bigger clusters, scale by adding master-ineligible data nodes.
- **Before 7.0** (6.x): split brain was prevented by hand with `discovery.zen.minimum_master_nodes` (must be set to a majority, e.g. 2 of 3); forgetting to update it when adding masters caused real split-brain incidents _(unverified: general knowledge; the current docs no longer describe it)_.

## Fault detection

Source: [fault detection](https://www.elastic.co/docs/deploy-manage/distributed-architecture/discovery-cluster-formation/cluster-fault-detection), [settings](https://www.elastic.co/docs/reference/elasticsearch/configuration-reference/discovery-cluster-formation-settings).

- The elected master runs **follower checks** on every node; every node runs **leader checks** on the master. Defaults for both: every **1 s**, timeout **10 s**, faulty after **3** consecutive failures. An unresponsive node is therefore removed after about 30 s _(estimate from the defaults, not documented)_.
- A **closed connection** (process crashed, node restarted) skips the retries: the master removes the node, or the followers start a new election, at once.
- A node whose disk health check fails (`monitor.fs.health`, every 2 min) is removed too. A node too slow to apply cluster state updates is removed after `cluster.follower_lag.timeout` (90 s on the settings page; the fault detection page says 2 minutes).
- **No elected master**: `cluster.no_master_block = write` (default) rejects writes; reads still work on the last known cluster state ("may result in partial reads of stale data"). `all` rejects reads too.

## Data replication: primary-backup

Source: [reading and writing documents](https://www.elastic.co/docs/deploy-manage/distributed-architecture/reading-and-writing-documents), [index API](https://www.elastic.co/docs/api/elasticsearch/operation/operation-create).

- **Write path**: a request goes to any node (the **coordinating node**), which routes it to the shard: `hash(_routing) % number_of_shards`, the routing being the document ID by default. The **primary** validates and indexes it, then forwards it **in parallel to every replica in the in-sync copies set**, and acknowledges the client only once **all in-sync replicas** have done it. The master maintains the in-sync set.
- **A replica that fails** a write: the primary asks the master to remove it from the in-sync set, and acknowledges only once the master confirmed; the master then has another node build a new copy.
- **A primary that fails**: the master **promotes an in-sync replica** to primary (operations wait up to 1 min for it). An out-of-date copy is never promoted, so with no replica left the shard has no primary (red).
- `wait_for_active_shards` (default **1**: only the primary must be active before a write starts) can require more copies, but doesn't guarantee them.
- **Read path**: the coordinating node picks **one active copy** (primary or replica) of each shard involved, by default with **adaptive replica selection** (the fastest-responding copy), sends shard requests and merges the results. A failed shard copy is retried on another copy; a search with missing shards returns **partial results** with 200 OK (see `_shards` in the response). So **replicas add read capacity**, unlike the game's Postgres standbys (D046).

## Shards, allocation and health

Source: [index settings](https://www.elastic.co/docs/reference/elasticsearch/index-settings/index-modules), [cluster health API](https://www.elastic.co/docs/api/elasticsearch/operation/operation-cluster-health), [delayed allocation](https://www.elastic.co/docs/deploy-manage/distributed-architecture/shard-allocation-relocation-recovery/delaying-allocation-when-node-leaves), [allocation settings](https://www.elastic.co/docs/reference/elasticsearch/configuration-reference/cluster-level-shard-allocation-routing-settings).

- Defaults: `index.number_of_shards` = **1** (fixed at creation, max 1024; it was 5 before 7.0 _(unverified)_), `index.number_of_replicas` = **1** (changeable any time).
- **Cluster health**: **green** = every shard copy assigned; **yellow** = every primary assigned, some replicas not (all data available, less redundancy); **red** = some primary unassigned (some data unavailable). An index is as bad as its worst shard, the cluster as its worst index. A **single node with the default 1 replica is yellow**: the replica can't sit next to its primary.
- **A node leaves**: the master promotes replicas of its primaries at once (no delay), the cluster turns yellow, and replicas are reallocated elsewhere after `index.unassigned.node_left.delayed_timeout` = **1 min** (so a quick restart doesn't trigger a full copy). Rebuilding a replica copies the **whole shard over the network**. Then the cluster rebalances shards across nodes.
- **Disk watermarks**: **low 85%** (no new shards on that node), **high 90%** (shards moved away), **flood stage 95%** (every index with a shard on that node gets `index.blocks.read_only_allow_delete`: writes fail until disk use drops below the high watermark, released automatically). Checked every 30 s.

## How applications use it

_(General knowledge, unverified details.)_

- Mostly a **search and analytics engine beside the main database**, not the source of truth: the app writes to Postgres or MySQL, then indexes the document into Elasticsearch, either directly (dual write, which can drift), through a queue, or by change data capture (Debezium reading the WAL or binlog). Search queries (full-text, filters, facets, autocomplete) go to Elasticsearch; the page then often loads the full rows from the database.
- Other big use: **logs and metrics** (the ELK / Elastic Stack: Beats or Logstash → Elasticsearch → Kibana), with time-based indices and index lifecycle management.
- Heavy on memory: the JVM heap is usually set to about half the RAM and kept under ~31 GB (compressed object pointers), the rest left to the OS file cache.

## Licensing

- 2021: Elastic moved from Apache 2.0 to SSPL + Elastic License; AWS forked **OpenSearch** (Apache 2.0). 2024: Elastic added **AGPL** as a third option (see IDEAS.md, licensing table).

## Overload: thread pools and 429

- Each kind of work runs in a **thread pool** with a queue behind it. When every thread is busy and the queue is full, the next request is rejected with **429 TOO_MANY_REQUESTS** (`EsRejectedExecutionException`), seen in `GET /_cat/thread_pool` as `rejected` ([Elastic: rejected requests](https://www.elastic.co/docs/troubleshoot/elasticsearch/rejected-requests)).
- Queue sizes ([thread pool settings](https://www.elastic.co/docs/reference/elasticsearch/configuration-reference/thread-pool-settings)): **search 1,000** in 8.x and earlier (scales with the pool since 9.0); **write 10,000** up to 9.1 (now max(10,000, processors × 750)); 200 for write in 6.x.
- Raising the queue only buys time; the fix is more nodes (AWS's advice, [knowledge center](https://aws.amazon.com/premiumsupport/knowledge-center/resolve-429-error-es/)).

## Common failures and incidents

- Cluster **red** after losing a node that held a primary with no replica (data unavailable).
- Cluster **yellow** for a long time: replicas that can't be allocated (single node, disk watermarks, allocation filters).
- **Losing the master quorum** (2 master-eligible nodes and one dies, or 3 and two die): no master, writes rejected.
- **Disk full**: flood stage turns indices read-only, writes fail with `index read-only / allow delete (api)` _(exact error text unverified)_.
- **Too many shards** (oversharding) bloats the cluster state and the master's work; the classic advice is shards of roughly 10 to 50 GB _(unverified)_.
- Long garbage collection pauses make a node miss its checks and get removed, then rejoin (node flapping).
- Mapping explosion (too many fields), slow queries (deep pagination, leading wildcards).

## Updates (rolling upgrade)

Researched 2026-12-28, from search summaries of the pages: check before quoting.

- One node at a time, **master-eligible nodes last**: older nodes may be unable to join a cluster whose master is newer ([upgrade Elasticsearch](https://www.elastic.co/docs/deploy-manage/upgrade/deployment-or-cluster/elasticsearch)).
- A replica shard can't be placed on a node older than its primary's, so a cluster can stay yellow until every node is updated.
