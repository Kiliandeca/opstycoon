# Load balancers: how they work in real life

Reference notes for modeling load balancers (D030). These are facts about real systems, not game design. Gameplay ideas go in [IDEAS.md](../IDEAS.md).

Confidence: from general knowledge of HAProxy, nginx, Envoy and AWS ELB. Numbers marked _(unverified)_ should be checked before the game relies on them.

## Layer 4 vs layer 7

- **L4 (TCP/UDP)**: forwards connections without reading HTTP. Fast, protocol-agnostic, can't route by Host or path. Examples: AWS NLB, HAProxy `mode tcp`, IPVS/LVS, Maglev.
- **L7 (HTTP)**: terminates the connection, reads requests, can route by **Host header**, path, headers, cookies; can retry, rewrite, add headers, terminate TLS. Examples: HAProxy `mode http`, nginx, Envoy, Traefik, AWS ALB, GCP HTTP(S) LB.
- In the game (D047), both kinds exist. Simplification: the game's L4 balances each request, while a real L4 balances each TCP connection (all requests of a keep-alive connection go to the same backend).
- **Host-based routing** (one LB, many sites, picked by the `Host` header / TLS SNI) is how the game's LB works (D021). A request for an unknown host typically gets a default backend or a 404/503.

## Balancing algorithms

- **Round robin** (default in most): next backend in turn. **Weighted round robin**: by capacity.
- **Least connections**: the backend with fewest active connections; better when requests vary in cost.
- **Least request / power of two choices** (Envoy default `LEAST_REQUEST` picks 2 at random, keeps the less loaded).
- **Hashing**: source IP, header, or URI; **consistent hashing** (ring, Maglev) keeps most keys on the same backend when the pool changes. Used for caches and stickiness.
- **Random**.

## Health checks

- **Active**: the LB probes each backend on an interval (TCP connect, or HTTP `GET /health` expecting 2xx/3xx).
  - HAProxy defaults: `inter 2s`, `fall 3`, `rise 2` (down after 3 failed checks, up after 2 good ones).
  - AWS ALB target group defaults: interval 30 s, timeout 5 s, healthy threshold 5, unhealthy threshold 2 _(defaults vary by target type; check AWS docs)_.
  - The game currently uses interval 1 s, fall 3, rise 2 (D014), which is HAProxy-like but faster. A layer 7 check waits in the backend's line with a 1 s timeout; a layer 4 one is a TCP connect that fails only when the backend refuses (D148).
  - HAProxy `timeout check`: when set, the check's read timeout; when unset, the check uses `inter` as its timeout _(unverified, from memory of HAProxy's documentation; to check)_.
  - A TCP connect succeeds once the kernel completes the handshake, before the application calls `accept()`, as long as the listen backlog has room: a busy app still passes a TCP check _(standard Linux behavior, not checked against a source here)_.
- **Passive**: watch real traffic and eject backends that fail.
  - nginx open source only has passive checks: `max_fails=1`, `fail_timeout=10s` by default (active checks are nginx Plus).
  - Envoy **outlier detection**: eject a host after N consecutive 5xx (default 5) for a base ejection time, with a max ejection percent.
- **Detection delay** is real: between a crash and the LB noticing, requests still go to the dead backend and fail (or are retried). Roughly `interval × fall`.
- Shallow vs deep health checks: a deep check that tests the DB can make every backend "unhealthy" at once when the DB blips, emptying the pool. Many LBs **fail open** (send to all) when all backends are unhealthy (AWS ALB does) _(behavior varies)_.

## Connection handling

- **Connection draining / deregistration delay**: when a backend is removed, existing requests finish before it's cut off (ALB default 300 s).
- **Sticky sessions**: cookie (ALB `AWSALB`, HAProxy `cookie`) or source-IP hash. Uneven load and lost sessions when a backend dies.
- **Retries**: on connection failure, try another backend (HAProxy `retries 3`, `option redispatch`). Retrying non-idempotent requests is dangerous; retry storms amplify outages.
- **Timeouts**: connect, client, server. HAProxy requires them to be set explicitly.
  - nginx: `proxy_read_timeout` defaults to **60 s**, measured between two reads from the backend, not over the whole response; past it nginx answers **504** and logs `upstream timed out (110: Connection timed out) while reading response header from upstream` ([Linuxize](https://linuxize.com/post/fix-504-gateway-timeout-error-in-nginx/), [Baeldung](https://www.baeldung.com/linux/nginx-timeouts); official page not checked).
  - HAProxy `option abortonclose`: a request still queued or connecting whose client closed its connection is aborted instead of sent to a server; most useful with `maxconn` on server lines ([doc commit](https://git01.mediatek.com/plugins/gitiles/haproxy/+/e0bdd6212847512c454da225d24cbf7d5bd07caa%5E%21), [Willy Tarreau on the list](https://www.mail-archive.com/haproxy@formilux.org/msg33048.html)). Off by default.
  - **Overload collapse** in general: with unbounded FIFO queues and no cancellation, a server keeps working on requests whose clients left and can stay down after the load drops (a "metastable failure", [Amazon](https://cdn.amazon.science/a4/ff/894a054e485f9d80936e796fbd07/analyzing-metastable-failures.pdf)). Facebook's fixes: short queue timeouts (CoDel) and serving the newest first once a queue forms (adaptive LIFO) ([summary of Fail at Scale](https://blog.acolyer.org/2015/11/19/fail-at-scale-controlling-queue-delay/)).
  - HAProxy: a server with `maxconn` set holds extra requests in a **queue** in the backend; a request still queued after `timeout queue` (or `timeout connect` when unset) gets **503**. HAProxy's own example uses `maxconn 30` per server and `timeout queue 30s` ([HAProxy blog](https://www.haproxy.com/blog/protect-servers-with-haproxy-connection-limits-and-queues), [forum](https://discourse.haproxy.org/t/regarding-maxconn-parameter-in-backend-for-connection-queueing/1320)).
- **TLS termination** at the LB (then plain HTTP or re-encrypt to backends), or **TLS passthrough** at L4.
- **Slow start**: ramp traffic gradually to a newly healthy backend.

## Error codes an LB itself produces

- **502 Bad Gateway**: the backend returned an invalid response or closed the connection.
- **503 Service Unavailable**: no healthy backend (or queue full).
- **504 Gateway Timeout**: the backend didn't answer in time.

## High availability of the LB itself

The LB is a single point of failure unless doubled:

- **Active-passive**: two LBs share a **virtual IP** with **keepalived (VRRP)**; the backup takes the VIP when the master stops advertising (about 1 to 3 s). One LB idles.
- **Active-active**: several LBs all serving, spread by **DNS** (several A records), **ECMP** routing from the upstream router, or **anycast** (same IP announced from many places via BGP).
- **Cloud LBs** (ALB, NLB, GCP LB) are managed, multi-AZ and scale automatically; an ALB has several IPs behind its DNS name, which change over time (so clients must respect DNS).
- Common real layering: DNS → L4 (anycast/NLB) → L7 (HAProxy/Envoy/nginx) → apps.

## Software and products

- **HAProxy**: the reference software LB; very detailed health checks, stats page, runtime API.
- **nginx**: web server + reverse proxy; passive checks only in open source.
- **Envoy**: modern proxy, dynamic config (xDS), base of Istio and many API gateways.
- **Traefik**: auto-configures from Docker/Kubernetes labels.
- **Cloud**: AWS ALB (L7) / NLB (L4) / CLB (legacy), GCP Cloud Load Balancing, Azure Load Balancer (L4) / Application Gateway (L7).
- **Kubernetes**: `Service` (kube-proxy L4, iptables/IPVS), `Ingress` / `Gateway API` controllers (L7).

## Common failure modes

- Backend crash, detected only after `interval × fall`: a burst of errors.
- All backends marked unhealthy by a too-deep health check.
- LB itself down without HA: total outage.
- Uneven load from stickiness or long-lived connections (websockets, HTTP/2).
- Retry storms multiplying load during a partial outage.
- TLS certificate expired on the LB.
- Connection or file descriptor limits reached under load.
