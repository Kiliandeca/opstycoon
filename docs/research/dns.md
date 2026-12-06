# DNS: how it works in real life

Reference notes for modeling domain names and DNS (D030). These are facts about the real system, not game design. Gameplay ideas go in [IDEAS.md](../IDEAS.md). In the game, the Website component owns its domain name (D019); DNS behavior isn't modeled yet.

Confidence: from general knowledge of DNS and AWS Route 53. Numbers marked _(unverified)_ should be checked before the game relies on them.

## Moving parts

- **Registrar**: where the domain is bought and renewed (Gandi, Namecheap, Route 53 Domains...). It points the domain at **name servers** (NS records at the TLD registry).
- **Authoritative DNS**: the servers that hold the zone's records (Route 53, Cloudflare, NS1, self-hosted BIND/PowerDNS).
- **Recursive resolvers**: the ISP's, the company's, or public ones (8.8.8.8, 1.1.1.1). They query the authoritative servers and **cache** the answers.
- **Client caches**: the OS, the browser, and app runtimes (the JVM historically cached forever unless configured) also cache.

## Records that matter for routing

- **A / AAAA**: name → IPv4 / IPv6 address. Several A records = simple **DNS round robin**.
- **CNAME**: name → another name. Not allowed at the zone apex (`example.com` itself), which is why providers offer **ALIAS / ANAME / CNAME flattening** (Route 53 Alias records) to point the apex at a load balancer's name.
- **NS, SOA**: delegation and zone metadata. **MX**: mail. **TXT**: verification, SPF/DKIM. **CAA**: which CAs may issue certificates.

## TTL and caching

- Each record has a **TTL** (seconds). Resolvers keep the answer that long. Common values: 60 to 300 s for things that may move, 3600+ for stable records.
- "**DNS propagation**" is really cache expiry: a change is seen by a client only once its resolver's cached copy expires. Some resolvers and clients ignore or clamp TTLs.
- **Negative caching**: a "no such name" (NXDOMAIN) answer is cached too, for the SOA's negative TTL.
- Lowering a TTL before a planned migration is standard practice (it must be done at least one old-TTL in advance).

### Why not always use a short TTL

A short TTL makes changes fast; a long one buys the rest:

- **Survives a DNS outage.** Resolvers keep serving cached answers while the authoritative servers are down, so a long TTL hides an outage of the DNS provider for up to the TTL. In the October 2016 Dyn attack, sites with short TTLs dropped quickly once caches expired.
- **Latency.** Each cache miss is a lookup before the first connection: a few ms from a warm resolver, tens to hundreds of ms when the resolver must walk the chain _(unverified ranges)_. Short TTLs mean more misses.
- **Cost and load.** Managed DNS bills per query (Route 53: about $0.40 per million standard queries; alias queries to AWS resources are free _(unverified, check current pricing)_). A short TTL on a busy domain multiplies queries.
- **Short TTLs aren't fully honored.** Some resolvers and clients enforce a minimum TTL or cache longer, so a 5 s TTL doesn't really give 5 s failover.
- **Common practice:** 60 to 300 s for records that may move (load balancers, failover), hours to a day for stable ones (NS, MX, records that never change). Lower before a migration, raise again after.

## DNS as a traffic tool

- **Round robin**: several A records; no health awareness by itself, and clients may stick to the first answer.
- **Health-checked failover**: the DNS provider probes endpoints and stops returning unhealthy ones (Route 53 health checks: 30 s standard interval, 10 s "fast", failure threshold 3 by default). Total failover time ≈ detection + TTL + client caching.
- **Weighted** (canary, gradual migration), **latency-based**, **geolocation / geoproximity** routing.
- **Anycast**: the same IP announced from many locations; routing (BGP) sends users to the nearest. Used by DNS providers themselves and CDNs. Not a DNS feature, but often combined.
- DNS is coarse: it routes users to a region or an LB, not individual requests. Load balancers do the fine-grained work behind it.

## Several load balancers behind one domain (round robin in practice)

- **It is common in real life.** A cloud load balancer is itself several machines: an AWS ALB/NLB DNS name returns one or more IPs (typically one per enabled AZ), so every site behind an ALB already uses multi-record DNS. Self-hosted setups do the same with two A records pointing at two HAProxy/nginx boxes.
- **The split is per client, not per request.** A resolver caches the whole record set for the TTL; a client picks an address and keeps reusing its connection (keep-alive, HTTP/2). The spread is roughly even over many users, uneven over a few.
- **Order and rotation:** authoritative servers and resolvers usually rotate the order of the answers (BIND's default `rrset-order` is cyclic _(unverified for current versions)_). Clients mostly take the first address, but OS address sorting (RFC 6724, `getaddrinfo`) can reorder them and partly defeat the rotation.
- **No health awareness in DNS itself:** if one LB dies, its IP keeps being handed out. Browsers usually try the next address when a TCP connect fails or times out, so users see a delay rather than an error _(unverified: depends on the client; many non-browser clients and libraries don't retry)_. Real fixes: health-checked DNS records (Route 53), or removing the record, which still waits for the TTL.
- **The other common pattern: one IP, two LBs (active/passive).** keepalived/VRRP moves a floating virtual IP to the standby when the active one fails (in about a second or a few). Only one LB carries traffic at a time; DNS doesn't change.
- **Anycast** (one IP announced from several places) is the CDN/big-provider version.

## Failure modes (good incident material)

- **Domain expired** at the registrar: the site disappears (it has happened to big companies).
- **Authoritative DNS outage**: e.g. the October 2016 DDoS on Dyn made many major sites unreachable for hours. Mitigation: two DNS providers.
- **Wrong record pushed**, then stuck in caches for the TTL.
- **Stale caches after a failover**: clients keep hitting the old IP until TTL expiry (or longer with misbehaving clients).
- **Dangling CNAME**: points at a deleted cloud resource that someone else can claim (subdomain takeover).
- **DNSSEC misconfiguration** (expired signatures, broken key rollover) makes the domain fail to resolve for validating resolvers.
- Resolver overload or slow DNS adding latency to every new connection.
