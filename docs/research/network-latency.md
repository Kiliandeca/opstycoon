# Network latency: same machine, same zone, other zone, other region

Reference notes for the network part of a request's latency (D101): how long a hop takes depending on where its two ends run. These are facts about real networks, not game design. Gameplay ideas go in [IDEAS.md](../IDEAS.md).

Confidence: no cloud provider publishes fixed figures; the numbers below are measurements and rules of thumb, marked _(unverified)_ where no measurement was found. Measure real pairs with `ping`, `sockperf` or AWS Network Manager's latency metrics before relying on them.

## Same machine (loopback)

- Two processes on one VM talk over the loopback interface (`127.0.0.1` or a Unix socket): no NIC, no wire. A TCP round trip is in the **tens of microseconds**: about 19 µs measured with Ethr on 127.0.0.1 ([OpenBenchmarking](https://openbenchmarking.org/result/1901116-SP-LOCALHOST59&export=txt)).
- An idle connection is slower than a busy one: above 150 µs when idle, under 20 µs when packets flow constantly, from wake-up and scheduling costs ([golang-nuts](https://groups.google.com/g/golang-nuts/c/l5hIDwGGU00/m/U77S204qDwAJ)).
- The standard tool is lmbench's `lat_tcp localhost` ([man page](https://manpages.ubuntu.com/manpages/xenial/man8/lat_tcp.8.html)).
- So for the game, a hop between two components on the same VM is **effectively free** next to anything else a request does (about 0.01 ms one way).

## Same availability zone

- Between two instances in one AWS AZ, a third-party benchmark measured an average round trip of **0.614 ms** ([Medium benchmark](https://cloudjourney.medium.com/aws-network-latency-comparison-a59fea637524)). Sub-millisecond round trips within a zone are the usual expectation ([AWS: network latency concepts](https://aws.amazon.com/blogs/networking-and-content-delivery/network-latency-concepts-and-best-practices-for-a-resilient-architecture)).
- One way, that's about **0.3 ms** per hop. EC2 placement groups ("cluster") bring instances closer still ([AWS whitepaper](https://docs.aws.amazon.com/whitepapers/latest/real-time-communication-on-aws/keep-traffic-within-one-availability-zone-and-use-ec2-placement-groups.html)).

## Another availability zone, same region

- The same benchmark measured **1.175 ms** round trip between two AZs of us-east-1, about twice the in-zone figure ([Medium benchmark](https://cloudjourney.medium.com/aws-network-latency-comparison-a59fea637524)). An AWS re:Post answer reports single-digit milliseconds between AZs in Singapore ([re:Post](https://repost.aws/questions/QUxRfKMl2_TICY5L9mNb-lDg/if-the-problem-of-high-peering-intranet-latency-is-solved)). Typical range: **about 1 to 2 ms round trip** _(unverified as a general figure)_.
- AZs are separated by a meaningful distance (AWS: up to about 100 km apart, at least several km); light in fiber adds roughly 1 ms of round trip per 100 km ([AWS: AZ affinity](https://aws.amazon.com/blogs/architecture/improving-performance-and-reducing-cost-using-availability-zone-affinity)).
- Cross-AZ traffic is also **billed** on AWS (data transfer between AZs), which is why AZ affinity is a common optimization ([AWS: AZ affinity](https://aws.amazon.com/blogs/architecture/improving-performance-and-reducing-cost-using-availability-zone-affinity)).

## Another region

- Between regions, latency follows distance: tens of milliseconds within a continent, 60 to 100+ ms across an ocean, about 150 to 250 ms between the far sides of the world _(unverified, general knowledge; e.g. us-east-1 to eu-west-1 about 70 to 80 ms round trip)_.

## What it means for the game

- The game counts one-way network time per hop (D101). Its first value, 1 ms per hop, was closer to a cross-AZ hop than to an in-zone one; since D151 a hop between VMs is 10 ms, about 30 times a real in-zone hop, so placement shows in the game's latency (as CPU is scaled 10 to 50 times, D128, D129).
