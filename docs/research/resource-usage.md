# Resource usage: CPU per request and memory per process

Reference notes for the capacity model (D098 to D106): how much CPU a request costs each kind of server, and how much memory each one takes with its usual configuration. These are facts and orders of magnitude, not game design. Gameplay ideas go in [IDEAS.md](../IDEAS.md). How processes share a VM's CPU is in [linux-cpu.md](linux-cpu.md).

Confidence: CPU costs vary by 10× or more with the workload (query shape, payload size, hardware). The figures below are typical orders of magnitude, all _(unverified)_ unless a source is linked. Memory settings with a source are the documented defaults or rules.

## CPU time per request (orders of magnitude)

| Server                   | Operation                         | CPU per operation | Throughput per core                                                                                                                       |
| ------------------------ | --------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| HAProxy / nginx, layer 7 | Proxy one HTTP request            | ~50 µs            | ~20,000 req/s _(unverified)_                                                                                                              |
| HAProxy, layer 4         | Forward one connection's request  | ~10 µs            | much more than L7, no HTTP parsing _(unverified)_                                                                                         |
| Web app (Rails, Django…) | Handle one request (its own code) | ~10 ms            | ~100 req/s; the app's code is usually where the CPU goes _(unverified)_                                                                   |
| Redis                    | GET / SET                         | ~10 µs            | ~100,000 ops/s on one thread ([Redis benchmarks](https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/benchmarks/)) |
| Postgres / MySQL         | Simple indexed read (point query) | ~0.2 ms           | thousands per core _(unverified)_                                                                                                         |
| Postgres / MySQL         | Simple write (insert/update)      | ~1 ms             | WAL or binlog, index updates and commit cost more than a read _(unverified)_                                                              |
| Postgres / MySQL replica | Apply one replicated change       | ~0.1 ms           | replay is cheaper than running the query _(unverified)_                                                                                   |
| Elasticsearch            | Search on one shard copy          | ~5 ms             | full-text scoring is far more expensive than a key lookup _(unverified)_                                                                  |
| Elasticsearch            | Index one document (per copy)     | ~1 ms             | analysis and indexing, paid again on every replica copy _(unverified)_                                                                    |
| Elasticsearch            | Coordinate (forward) a request    | ~0.1 ms           | the receiving node routes it to the shard copy _(unverified)_                                                                             |

These are the real orders of magnitude. The game charges more, as balance choices: **10 times** for the web app (D128: 100 ms per request), so a single app server on 2 vCPU fills around 2,000 users (D127), and **50 times** for Postgres and MySQL (D129: 10 ms per read, 50 ms per write, 5 ms per replicated change), so a single database on 2 vCPU fills around 10,000 users. Load balancers, Redis and Elasticsearch are charged their real costs.

## Start time

How long the process takes from launch until it accepts requests, on a small VM with an empty or small dataset. Used for D109.

| Process                   | Usual start time                                                                                                                                                                                                                                                                                       | In the game |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------- |
| HAProxy, NGINX            | Well under a second: they parse their config and bind their ports _(unverified)_.                                                                                                                                                                                                                      | 1 s         |
| Redis                     | Under a second when empty. With persistence it first loads its RDB or AOF file, at roughly the disk's speed, so a few GB take tens of seconds ([Redis persistence](https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/)) _(timings unverified)_.                                | 1 s         |
| Postgres                  | A few seconds after a clean shutdown. After a crash it replays the WAL since the last checkpoint first (crash recovery), which can take much longer with a large `max_wal_size` ([Postgres WAL configuration](https://www.postgresql.org/docs/current/wal-configuration.html)) _(timings unverified)_. | 5 s         |
| MySQL (InnoDB)            | A few seconds; after a crash InnoDB applies its redo log first (crash recovery) ([InnoDB recovery](https://dev.mysql.com/doc/refman/8.0/en/innodb-recovery.html)) _(timings unverified)_.                                                                                                              | 5 s         |
| Elasticsearch             | Typically 20 to 40 s for the JVM to start, the node to join the cluster and its shards to recover; much longer with many shards _(unverified)_.                                                                                                                                                        | 15 s (cap)  |
| A Java app (Spring Boot…) | Several seconds to tens of seconds, mostly class loading and dependency injection (JIT warm-up continues after) _(unverified)_.                                                                                                                                                                        | 15 s (JVM)  |
| Node.js, Go, PHP-FPM      | Under a second to a couple of seconds _(unverified)_.                                                                                                                                                                                                                                                  | (later)     |

A cloud VM takes tens of seconds from a start or reboot until its OS is up, then its services start _(unverified)_. The game boots a VM in 10 s (D116).

A new VM is first provisioned: the cloud allocates it on a host and creates its disk and network card, then it boots. Azure shows this as the provisioning state "Creating", apart from the power state, and doesn't bill compute for it; the "Starting" power state is billed ([Azure: states and billing](https://learn.microsoft.com/azure/virtual-machines/states-billing)). AWS shows "pending", not billed, until the instance is running ([AWS: instance lifecycle](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-lifecycle.html)). Typical durations: tens of seconds _(unverified)_. The game takes 5 s (D201).

During a boot the kernel, systemd and cloud-init keep the CPU busy, and memory climbs to the OS's idle footprint _(unverified: no measured figure found)_. Where a graph sees it depends on the source: the cloud's own CPU metric (AWS CloudWatch `CPUUtilization`) is measured by the hypervisor, so it covers the boot, while an agent on the VM (node*exporter, the CloudWatch agent) only reports once it has started, leaving a gap. The game shows the boot (D122), at 1 vCPU for the OS *(unverified)\_.

The game caps Elasticsearch at 15 s (owner, 2026-12-19: 30 s felt slow). Apps start in 5 s until apps have a language (I-134).

### CPU during a start

It depends on the software: some starts are CPU-heavy, others wait on the disk or do almost nothing.

- **JVM (Elasticsearch, Java apps): heavy.** Class loading, then the JIT compilers (C1 and C2) compile hot code on background threads, whose number grows with the CPU count (`CICompilerCount`, [java command](https://docs.oracle.com/en/java/javase/21/docs/specs/man/java.html)). A JVM start typically keeps one to several cores busy for most of its start _(unverified)_, and keeps compiling for a while after it answers (warm-up: the first requests are slower). Class Data Sharing exists to cut this cost. Elasticsearch adds shard recovery on top (disk and CPU).
- **Postgres and MySQL: light after a clean shutdown.** After a crash, recovery replays the WAL or redo log: Postgres does it in a single startup process, so at most one core, and often waits on the disk ([Postgres WAL internals](https://www.postgresql.org/docs/current/wal-internals.html)) _(CPU share unverified)_.
- **Redis: nothing when empty**, one core while it loads an RDB or AOF file: loading is single-threaded and decodes every key _(unverified)_.
- **HAProxy, NGINX: negligible.** They parse a config file and bind ports.
- **Node.js, Go, PHP-FPM apps:** a fraction of a core for a second or two _(unverified)_.

On a busy VM a CPU-heavy start competes with everything else (CFS fair share, [linux-cpu.md](linux-cpu.md)): the start takes longer, and the running neighbors slow down meanwhile.

## Memory with the usual configuration

| Process         | Runtime family | Usual memory                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Elasticsearch   | JVM            | Heap auto-sized from the machine's total memory and the node's roles: about **half the RAM** for a node with the default roles, capped below ~31 GB to keep compressed pointers ([Elasticsearch JVM heap](https://www.elastic.co/guide/en/elasticsearch/reference/current/advanced-configuration.html#set-jvm-heap-size)). The rest is meant for the filesystem cache. Plus memory outside the heap (direct buffers, metaspace, thread stacks): a few hundred MB _(unverified)_. |
| Any Java app    | JVM            | Without `-Xmx`, the JVM's default maximum heap is **25% of physical memory** (`MaxRAMPercentage`, [JVM ergonomics](https://docs.oracle.com/en/java/javase/21/gctuning/ergonomics.html)), plus the same kind of off-heap overhead.                                                                                                                                                                                                                                                |
| Postgres        | Native (C)     | `shared_buffers` defaults to 128 MB; the docs suggest **25% of RAM** on a dedicated server ([Postgres resource settings](https://www.postgresql.org/docs/current/runtime-config-resource.html)). Plus one process per connection (a few MB each at idle, more with `work_mem` per sort) and background processes: ~100 MB for a small setup _(unverified)_.                                                                                                                      |
| MySQL (InnoDB)  | Native (C++)   | `innodb_buffer_pool_size` defaults to 128 MB. With `innodb_dedicated_server`, MySQL sizes it from the RAM: 128 MB under 1 GB, **50% from 1 to 4 GB**, **75% above 4 GB** ([MySQL dedicated server](https://dev.mysql.com/doc/refman/8.0/en/innodb-dedicated-server.html)). Plus connection buffers and the server itself: ~100 MB _(unverified)_.                                                                                                                                |
| Redis           | Native (C)     | An empty instance uses a few MB; the rest is the dataset (keys, values, overhead per key). A small cache: around 100 MB _(unverified, depends entirely on the data)_.                                                                                                                                                                                                                                                                                                            |
| HAProxy / nginx | Native (C)     | Tens of MB, growing with open connections and buffers: ~50 MB _(unverified)_.                                                                                                                                                                                                                                                                                                                                                                                                    |
| Linux itself    | -              | Kernel, systemd, sshd and a monitoring agent on a cloud VM: ~250 MB _(unverified)_. The page cache uses free memory too, but it's reclaimed on demand, so tools count it as available, not used (`free`'s "available" column).                                                                                                                                                                                                                                                   |

Two consequences worth knowing:

- **Servers that size themselves from the RAM assume they own the machine.** Elasticsearch takes half, a tuned Postgres a quarter, MySQL with `innodb_dedicated_server` up to three quarters. Put two of them on one VM and the total can pass 100%.
- When memory runs out on a VM without swap (the usual cloud image), the kernel's **OOM killer** kills the process with the highest `oom_score` (mostly the biggest one) ([OOM killer](https://docs.kernel.org/admin-guide/mm/concepts.html#oom-killer)).

### How much of its heap an Elasticsearch node really uses

The auto-sized heap (half the RAM) is a **maximum**, but Elasticsearch requires `-Xms` (initial heap) equal to `-Xmx` ([Elasticsearch JVM settings](https://www.elastic.co/docs/reference/elasticsearch/jvm-settings)), so the JVM reserves the whole heap at start and never gives it back. On Linux, reserved memory only becomes resident (counted by the OOM killer) when its pages are first touched:

- **At start**, an empty node's resident memory is well below its heap, unless the pages are touched up front: `-XX:+AlwaysPreTouch` (common in tuned `jvm.options`, not in Elastic's own guidance) or `bootstrap.memory_lock: true` (the docs' advice against swapping, which locks the whole heap in RAM) _(unverified for the default install)_.
- **Once it works**, the garbage collector cycles through the heap's regions, so resident memory climbs towards the full heap even with little data, and stays there: with `-Xms` = `-Xmx` the heap never shrinks _(unverified how fast)_.
- **On top of the heap**, the process uses memory outside it (direct buffers, thread stacks, metaspace): Elastic notes it's normal for the process to use more than `-Xmx`.
- **The other half of the RAM** is left to the filesystem cache, which Linux reclaims when processes need memory: it doesn't trigger the OOM killer.

So an empty node on a 16 GB VM gets an 8 GB heap, starts with much less resident, and grows to about 8 GB plus off-heap as it works. Not all 16 GB.

The game (D119) starts a JVM with a quarter of its heap resident, allocates about 2 MB of heap per search, 1 MB per indexing write and 0.1 MB per forwarded request, collects garbage when heap used reaches 70%, and keeps 20% as live data: all orders of magnitude _(unverified)_. In real G1, young collections run when the young generation (eden) fills, often several times a second on a busy node, and the heap used after them depends on the live data.
