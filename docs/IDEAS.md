# Ideas (not approved)

Proposals waiting for the owner's decision. **Nothing here is approved.** Do not implement it, and do not treat it as design, until it's accepted (see `CLAUDE.md` → "The human decides the experience").

Statuses: **Proposed** · **Accepted (D###)**, moved to a design doc · **Rejected** (with reason) · **Parked** (maybe later)

Most of these came from the first LLM draft of the docs (2026-12-06). We'll go through them one topic at a time.

---

## Vision and tone

### I-001: Design pillars

Status: Proposed

1. _Authentic, not academic._ If a senior engineer would say "that's not how it works", it's a bug.
2. _The diagram is the game._ The main view is a live architecture diagram.
3. _Incremental mastery._ Each new component solves a problem you've already felt (you buy a cache _after_ the DB melted).
4. _Incidents are the content._ Each incident maps to a real failure mode with a real fix.
5. _Automate yourself out of a job._ The late game moves from firefighting to automation.
6. _Observability is earned._ You start nearly blind and unlock monitoring, logs and tracing.

### I-138: "Your design holds" as the payoff to design for (LLM idea, 2026-12-19)

Status: Proposed
The moment only this game gives: a VM dies under peak traffic and nothing happens, because the player spread the replicas and the cluster re-elected a master. Its mirror is the "aha" when a design fails for a real reason (the two-node Elasticsearch trap, D085). Design incidents and progression to produce these moments, and make them readable: show what survived and why (for example "1 node lost, 0 failed requests"). Realism is what makes them land for engineers.

### I-002: Target audience

Status: Proposed
Primary: DevOps, SRE and backend engineers. Secondary: juniors and students, who learn real concepts by playing.

### I-003: Non-goals

Status: Proposed
Not a certification trainer. Not a packet-level protocol simulator. No multiplayer in v1. Vendor-neutral names (Postgres, Redis, "Managed LB") rather than branded cloud products.

### I-004: Tone

Status: Proposed
Light humor from ops culture ("it's always DNS", Friday deploys, the intern's `DROP TABLE`). The mechanics stay serious.

### I-005: Packets show timing (owner idea)

Status: Proposed, owner's idea, to be validated with the prototypes
Moving packets make timing visible. For example, during a failover you see packets still going to the dead node, failing, until the health check or election switches traffic over. Sampled, not one packet per request (D008).

### I-130: Responses travel back along the path (owner idea, 2026-12-16)

Status: Proposed. The owner answered the points (2026-12-16) and asked for an experiment to try before deciding whether to keep it.
**Owner's idea:** a packet is a request that goes to the components and comes back as a response, like a Redis cache miss today (the miss goes back to the app server that asked). If it costs too much, keep tracking responses only at low rates, and stop once a hop is drawn as a continuous line.

**Today:** a request ends where it's served (Redis on a hit, the SQL primary, D046) and disappears there (D016). Only a cache miss makes a hop backwards, along the wire in reverse (`hopEndpoints` already draws reverse hops).

**Performance (estimate, not measured):** the engine moves every packet every tick (60 ticks per simulated second) and the canvas draws one arc per packet not on a line hop. Responses double the hops per request (website → LB → app → Postgres and back: 3 → 6 hops at 0.45 s each, so 1.35 s → 2.7 s in flight). Packets in flight = rate × hop count × 0.45 s, so responses about double it: a 20 req/s website goes from about 27 to about 54 packets; a website at the 20,000-user cap (200 req/s) goes from about 270 to about 540. That's a few hundred small objects updated by a simple loop and a few hundred arcs per frame, far below what a browser handles (thousands of arcs per frame are fine). Each packet also needs its return path (a short list of node ids), and saves grow by the same factor. The cost becomes a concern only with many busy websites or high game speeds (I-123 option A), and then for requests as much as responses. The answer to that is sampling, one packet for N requests, which D008 already allows.

**LLM recommendation: the simulation tracks every response, not only at low rates.** The engine can't depend on how the UI draws a hop: the line/dots switch (flowLines.ts) is a UI choice that depends on zoom and groups, while the engine must stay deterministic and its saves independent of the view (ARCHITECTURE.md). The owner's fallback still applies on the drawing side: on a line hop, response dots are not drawn individually, only a response line. If the packet count grows too large later, sampling lowers it everywhere, in both modes.

**Points to settle:**

1. **Where a request is served.** Today a request counts as served where it ends (D016). With responses, a request is served only when its response reaches the website (the user). Effect on play: a response can be lost on the way back. For example, the app server dies while waiting for Postgres, so the load balancer returns a 502 and the request fails there. That's realistic and gives I-005 its timing. The alternative is responses as pure decoration, with the request counted served at the database as today.
2. **Look of a response.** Same dot as the request, going back along the wire, in the same read/write color but hollow or lighter, so a request and its response can be told apart.
3. **Two directions on one wire.** Requests and responses cross on the same wire. Options: draw them on the same line, or offset each direction slightly to its own side (two lanes, like a road). Lanes also matter on line hops: a request line and a response line side by side.
4. **Wire counters (D062).** The rate popup counts requests. Responses are either not counted, or shown as their own rate.
5. **Failure at the website.** When the response reaches the website, the request is served and the dot disappears (D016). A failure on the way back flashes the node that reports it (the load balancer for a 502), and from there an error response goes back too. Alternatively it fails silently where it happened, as today.

**Owner's answers (2026-12-16), built as an experiment to try:**

1. Yes: a request is served only when its response reaches the website, so a response can fail on the way back.
2. A response is the same dot as a request.
3. Requests and responses share the same line on a wire.
4. Yes: the wire popup counts responses.
5. A failure on the way back flashes the component where it fails.

### I-131: Where DNS and TLS certificates live on the diagram (owner question, 2026-12-18)

Status: **Accepted (D076)** for DNS staying in the website, with a DNS tab in its card. B and C rejected. The DNS provider as a setting and TLS are still proposed.
**Owner's question:** a realistic DNS would be its own component, but users query DNS, get an answer, then connect to the target, which is awkward for links and request paths. And where do TLS certificates go, since the app or a layer 7 load balancer can hold them?

**DNS options discussed:**

- **A. As today:** the website holds the resolvers and its wire is the record (D041). Kept, D076.
- **B. A DNS provider node beside the websites**, with an NS link carrying lookups (cache misses) while requests stay website → LB. **Rejected** by the owner: users query their own resolver, not your provider, so drawing users → provider misdraws the path.
- **C. DNS inline on the path** (website → DNS → LB). **Rejected:** it teaches that DNS proxies traffic. A CDN or "proxied DNS" (Cloudflare's orange cloud) really is inline, and could be its own node later.

**Still proposed:**

- **DNS provider as a named setting** on the website (a fixed list of made-up providers), not a node. An outage hits the provider, so every website using it loses DNS as caches expire (the Dyn 2016 shape, I-122). A secondary provider setting is the fix. Ties to I-124 (provider limits and costs).
- **Records shown in the DNS tab** (and the wire popup) as real records, for example `pixelcart.io. 300 IN A 10.0.1.4`, with how many resolver groups currently cache each one.
- **TLS:** the first component on a website's path that reads HTTP must hold a valid certificate for its domain. A layer 7 LB terminates TLS (one cert per website there); behind a layer 4 LB or with no LB, TLS passes through and every app server needs the cert; re-encrypt needs both. Shown as a badge on the holding node (`🔒 pixelcart.io · 23 d`); an expired cert fails requests there (`tlsError`). Renewal progression: manual Renew button, then automated ACME: HTTP-01 needs the record to point at the node answering the challenge, DNS-01 writes a TXT record at the DNS provider (so a provider outage blocks renewals; required for wildcards). Shrinking public cert lifetimes could be a scenario _(47 days by 2029 per the CA/Browser Forum, unverified)_. Cert time would need a compressed clock like D045.

### I-132: Curved wires (owner idea, 2026-12-18)

Status: **Accepted (D078)** as a display setting: straight or curved.
**Owner's idea:** draw wires as curves, like React Flow's preview while dragging a new wire, instead of straight lines.

**Experiment:** wires, ghost paths (D041), packets and busy-hop lines all follow the same S-shaped Bézier curve (React Flow's default: it leaves an output going right and enters an input from the left). Packets move along it at a steady speed, and a cache miss going back rides the same curve. Replication links between SQL nodes (D031) stay straight. Code: `src/ui/diagram/wireCurve.ts`. The owner kept it as an option (D078).

### I-133: Replication packets on the replication lines (owner idea, 2026-12-18)

Status: **Accepted (D079)** for option A. B and C are still proposed. Facts in [research/postgres.md](research/postgres.md) and [research/mysql.md](research/mysql.md) ("message flow" sections).
**Owner's idea:** show replication as packets, like the WAL (Postgres) or binlog (MySQL) stream, on the dashed lines from a cluster's primary to its replicas (D031).

**What reality says:** the replica opens the connection, but then the change stream flows **primary → replica**, record by record as commits happen (Postgres walsender pushes WAL; MySQL's binlog dump thread sends events the replica's I/O thread asked for). **Only writes** produce WAL or binlog events: reads produce none. Async replication (the default in both) has no per-commit answer; Postgres standbys send a status update (written, flushed, applied positions) when their position changes and at least every 10 s; MySQL replicas send nothing back unless semi-sync is on, where they ack each transaction. Idle links carry only keepalives or heartbeats (MySQL: every 30 s when idle).

**Proposal (LLM recommendation: A now, B with I-127):**

- **A. One replication packet per write, primary → every running replica.** When the primary serves a write, a packet leaves its replication port (the diamond) and rides the dashed line to each replica. Reads send nothing, so the stream shows the write load and a read-heavy app's lines stay quiet. Its own look: the replication line's purple, so it isn't mistaken for app traffic. It isn't counted as served or failed. A down replica gets nothing (its walreceiver is disconnected). Clicking the line shows the stream rate in the engine's words: `WAL 6/s` or `binlog 6/s` (like D062).
- **B. Lag and catch-up** (with I-127, writes lost on async failover): packets take time to arrive; a replica that was down catches up with a burst when it returns; promoting a replica loses the writes still in flight. Makes the packets matter, not just decoration.
- **C. Acknowledgements back to the primary**: only with synchronous (Postgres) or semi-synchronous (MySQL) replication, a later setting; then each write waits for the ack, which shows the latency cost of zero data loss.

**Points to settle:** the packet's color and shape (purple dot, or a small diamond like the port); whether packets live in the engine (deterministic, needed for B) or are drawn by the UI only from write rates (simpler, enough for A). LLM recommendation: in the engine, so B builds on it.

### I-134: App server technologies with different behavior (owner idea, 2026-12-18)

Status: Proposed. Later: needs a capacity model (CPU, memory, connections), which the game doesn't have yet (SIMULATION.md, known simplifications). Extends I-053.
**Owner's idea:** different server technologies (Node.js, PHP, Rust, ...) with variations in resource consumption or similar traits. It must fit the gameplay.

**What could make each one play differently** (real traits, to research into `docs/research/` before modeling; nothing here is verified):

- **PHP (PHP-FPM):** a fixed pool of worker processes (`pm.max_children`), one request each; each worker uses tens of MB of RAM. Classic apps open a database connection per request, so many PHP servers exhaust Postgres `max_connections` and call for a pooler (PgBouncer, already in research/postgres.md). Cheap to start with, scales by adding workers and RAM.
- **Node.js:** one event loop per process: very good at many concurrent I/O-bound requests, but one CPU-heavy request blocks all the others (latency spike for everyone). Runs one process per core (cluster mode or PM2) to use the whole VM.
- **Rust / Go:** low memory and CPU per request, high throughput per VM; the trade-off would be elsewhere (cost to build features, fewer apps available, longer builds or deploys if deploys exist).
- **Java / JVM:** high baseline memory and a slow start (JIT warm-up: a new instance is slow for its first minutes), then fast; occasional garbage collection pauses.
- **Python (Gunicorn workers):** one request per worker process (the GIL limits threads), moderate memory per worker, like PHP-FPM in shape.

**How it could fit the gameplay:** the technology is a trait of the website's app (like its needs, D051, and its profile, D057), so the player doesn't pick it but must host it well: how many requests one VM size handles, how much RAM it needs, how many database connections it opens, how it fails under load (PHP: requests queue when all workers are busy; Node.js: everything slows when one request hogs the CPU; JVM: a fresh instance after a deploy or a scale-out is slow). Alternatively, in a later mode, the player chooses the stack for a new service and pays its trade-offs.

**Depends on:** I-053 (server sizes, latency rising with utilization), a capacity and latency model, and for PHP the database connection limit (Postgres `max_connections`, pooling).

---

## Gameplay and economy

### I-010: Resources

Status: Parked until after the sandbox MVP (D007)
Money (from successful requests), reputation (from meeting SLOs, lost on outages and data loss), maybe tech points (from resolved incidents) to buy tech tree unlocks.
Owner's notes (2026-12-06): good ideas, but too soon. Planned order after the MVP: money and how it's generated, then tech points (used to **implement automations**), then reputation, and so on. Each one is decided separately.

### I-140: Upgrades that improve the mechanisms: a tech tree, or the developers (owner idea, 2026-12-19)

Status: Proposed. For later, after the resources (I-010). Both ways kept, as two layers: D161, I-156.
Unlocks that change the numbers of the capacity model: a shorter start time (D109), a smaller CPU cost per request (D100), a smaller memory footprint (D106), and so on. Two ways the owner sees to get them, not decided yet:

- **A global tech tree** to unlock, paid with the resources of I-010 (money, tech points).
- **The developers who build the apps.** The player asks them for improvements ("make the app start faster", "cache this query"); they ship a new version of the app some time later, and the player has to install it (deploy it on each app server, which could tie in with rolling deploys and the risk of a bad release).

The engine already reads these numbers per software from `SIM_CONFIG.resources`, so an upgrade could become a per-website or per-app modifier on them. Related: I-134 (app technologies), I-010 (resources).

### I-156: The global tech tree and per-app developer upgrades (owner direction, 2026-12-20)

Status: **Accepted (D161)** for the split (global = what ops can do, per app = what the code does), **D162** for the radial tree, **D163** for the Tech tab (built). Still proposed: what pays for each layer, the developer upgrades, and designing the planned entries. Builds on I-140.
The owner wants two layers: a **global tech tree** of capabilities and new components that apply to the whole game, and **per-app upgrades** asked from the developers that improve one app only. The tree would get its own tab next to Logical and Infrastructure.

LLM proposal for the split: **global = what the ops team can do** (tools, components, procedures, automations); **per app = what the code does** (it needs a new version from the developers, then a deploy). Real example of the line: draining a backend out of the load balancer is ops (global), while an app that finishes its requests on SIGTERM is code (per app), both from I-144.

Upgrades already mentioned, sorted by that split:

- **Global, operations:** move with install first, then start first (D155); faster repairs, auto-repair (I-119).
- **Global, reliability:** automatic failover, Patroni-like (D031); drain out of the load balancer before a stop (I-144 level 3); load balancer retries (I-152).
- **Global, network:** faster links (I-154); zones and regions (I-153). Removed from the tech tree by the owner (2026-12-22, D163), with autoscaling, auto replace, placement groups, several LBs, Sentinel and index replicas.
- **Global, components:** new kinds unlocked when the player has felt the problem (I-031, I-030 eras); managed components (I-149).
- **Global, observability:** levels from blind to tracing (I-032).
- **Global, automation:** autoscaling, runbooks (I-019), paid with tech points (ROADMAP, after the MVP).
- **Per app, developers:** faster start (D109), less CPU per request (D100), less memory (D106), finish requests on SIGTERM (I-144 level 2), cache queries in Redis, send reads to replicas.

Tree layout: the LLM's first options (a grid of branches by era, a radial graph by category, branch columns, rails) were **rejected** by the owner (2026-12-20): no strict separation by category. **Owner direction:** a **free tree** where several branches grow out per theme, and a theme splits into sub-branches, for example a VM theme with one branch for sizes and another for VM automation (auto reboot). LLM mockup of that direction: themes (VMs, moves, load balancer, databases, cache, search, observability, network) grow from a central root (first labeled "Garage", an era name; now an unlabeled dot, D163), automation sits inside its theme (auto reboot under VMs, runbooks under alerts), and a few upgrades also need something from another theme (dashed link: start first needs load balancer drain, auto failover needs alerts). Shown radial from the center or left to right, with pan and zoom, and an option to show only what's next (unlocked upgrades and their direct children, with a "+N" for hidden ones). **Accepted (D162):** the owner then removed eras and cross-theme links (one path to each upgrade), picked left to right over radial, and kept parents centered beside their children rather than a strict grid. Still proposed: "show only what's next", and, at the owner's request (2026-12-20), layouts in more directions drawn the same way (parents centered beside their children, at full size with drag to move): **left and right** of a central root, **four directions** (themes also growing up and down), and **radial** (each theme a wedge sized by its upgrades, curved links). The owner chose **radial** (D162). Open topics, in a suggested order: the split; the tab and layout; what pays for each layer (money, tech points, developer time; I-010); how a developer upgrade arrives (a new version to deploy, I-020); the first upgrades to build.

**VM branch (owner direction, 2026-12-20): Accepted (D164).** Virtual Machine → II (2 vCPU) → III (4) → IV (8) → V (16); from II a memory-optimized line (owner's numbers: 2 vCPU 8 GB, 4/16, 8/32, 16/64) and a compute-optimized line "similar". Checked against Azure ([research/vm-sizes.md](research/vm-sizes.md)): the owner's memory line has general purpose's ratio (Dsv5, 4 GiB per vCPU); Azure's memory optimized (Esv5) has 8 GiB per vCPU, its compute optimized (Fsv2) 2 GiB per vCPU, which is also the ratio of the game's current sizes (D105). LLM proposal to match Azure: main line general purpose (2/8, 4/16, 8/32, 16/64), memory optimized 2/16 to 16/128, compute optimized 2/4 to 16/32, and the base VM a small 1 vCPU size (burstable-like). The owner chose to match Azure exactly, a 1 vCPU / 2 GB first VM, locked sizes shown greyed, and every VM starting at the smallest size (D164).

**A 1 vCPU / 4 GB step between Virtual Machine and VM II (owner question, 2026-12-20, Proposed, leaning no).** The owner wondered about it, but doubts it matters, since CPU is what limits the early game. The numbers agree: in the starter world on 1 vCPU / 2 GB VMs, app VMs use about 37% to 42% of their memory and Elasticsearch VMs 40% to 47%, while the apps run at 90% to 120% of their vCPU. 4 GB would only help to put more components on one VM, and they would then share the same single vCPU. It's not a real cloud size either: Azure's general purpose and memory optimized families start at 2 vCPUs, and its 1 vCPU sizes are burstable (B1s 1 GiB, B1ms 2 GiB, unverified; research/vm-sizes.md). If an early step is wanted, one that changes CPU would matter more, for example burstable CPU credits on the first VM (bursts above its share until its credits run out), or memory that matters earlier (I-155).

**Layout: same-ring dependencies and a settled force layout (owner question, 2026-12-20): Accepted (D165).** The owner asked whether Memory optimized I and Compute optimized I could depend on VM II while sitting on VM II's ring, and whether the tree could arrange itself "using gravity" but deterministically, so it never moves. Today the ring is the depth in the tree (D162), so a same-ring dependency is impossible, and a crowded ring pushes every entry of that depth out (D164). LLM proposal, in two parts:

1. **A tier per entry instead of depth:** each entry names its ring (VM II, Memory optimized I and Compute optimized I all tier 2), and a parent may sit on the same ring, linked sideways along it.
2. **A settled force layout:** start from today's radial positions, run a fixed number of steps of a small force simulation (links as springs, boxes pushing apart as rectangles, each entry pulled to its ring and its theme's wedge), with no randomness, computed once when the tab opens and never animated. The same tree always draws the same picture. Adding an entry can nudge its neighbors.

Alternative: hand-placed positions per entry (fully fixed, more manual work when entries are added).

### I-157: How tech points are earned (owner question, 2026-12-22)

Status: **Accepted (D169)** for engineering time as the source, reduced when over budget or unreliable; the amounts are open. The owner wants global upgrades (D161) to cost **tech points**. Builds on I-010, I-015, I-156.
**Owner direction (2026-12-22):** likes tech points as the team's **engineering time**. They must be designed together with money, and a player whose infrastructure is falling apart must still be able to earn them: no soft lock. That rules out option B's "nothing below 99%"; the reworked version is in I-158.
Constraints: the player sets the users and can kill a VM by hand, so nothing repeatable may pay for a failure or its repair. Money doesn't exist yet (D007), so points must work without it.

LLM options for the source:

- **A. Served requests:** every N requests served give a point. Simple, but it rewards waiting and ignores reliability.
- **B. Healthy websites:** each game minute, a website that served at least 99% of its requests earns points for its users; below that, it earns nothing for that minute, and no points are ever taken away. The fiction: tech points are the team's **engineering time**, and a team that is firefighting has none left to improve things.
- **C. Goals, each paid once:** for example "serve 1,000 users", "lose a VM with no failed request", "survive a DNS provider outage". They teach and can't be farmed, but they run out and each one must be designed.
- **D. Resolved incidents** (first idea, I-010): needs the incident system, and pays the player for having outages.

LLM recommendation: **B as the steady income, C as bonuses later**. Example numbers, to tune: 1 point per minute per 500 users; VM II 3 points, auto reboot 5, Move II 8, Move III 20, VM VI 60.

Known weak spot of B: while VMs are free, a player can add users and VMs without limit and earn quickly. The cloud bill (money) is what fixes it.

Then to decide, one at a time: the health target (served share only, or latency too), the prices, where the balance shows, and whether a free sandbox mode stays.

### I-158: Users, money and engineering time as one loop, with no soft lock (owner direction, 2026-12-22)

Status: **Accepted (D169)** for no soft lock and unhappy users leaving, **D171** for users earning money that pays for the servers. **D179** for debt that ends with the provider stopping VMs. Engineers are rejected (D175); what else money buys is proposed. Builds on I-010, I-014, I-157; touches I-011 (failure), I-149 (managed components), I-156 (paying for developer upgrades).
**Owner direction:** the player can never be stuck. The load is dynamic: unhappy users leave, so the system always comes back to a manageable state. Money pays for the infrastructure and is earned from the apps' users. Money needs other uses, or the player only has to stay positive and can forget about it. Open for the owner: game over or debt when the money runs out.

LLM proposal, the loop: happy users grow → they bring money → money pays the cloud bill and **engineers** → engineers produce tech points → upgrades make the infrastructure hold more → happy users grow.

- **Users:** they grow slowly while a website works well and leave faster when requests fail or are slow, down to a loyal core that never leaves. The users setting becomes a sandbox or debug tool.
- **Engineers (tech points):** each engineer produces points over time and costs a salary. Trouble slows them down but never to zero (for example half speed), and the first engineer is the player: free, and never leaves.
- **What money buys:** the cloud bill; engineers' salaries; developer upgrades of one app (the second layer of D161); later new websites, managed components (I-149) and discounts for committing to a VM size.
- **No money left:** options: game over; a free overdraft; or **debt with consequences** (LLM recommendation). Below zero, the player can't hire, buy or grow the infrastructure, only shrink it, and hired engineers leave one by one. At the debt limit, the cloud provider stops the most expensive VMs until income covers the bill. No game over.

What prevents a soft lock:

1. Load always falls back to what the infrastructure can hold, down to the loyal core.
2. Points never stop.
3. The loyal core's income covers a smallest setup that can serve it, with some left to repay the debt. The headless balance report (D125) can check it.
4. Shrinking, deleting, rebooting and repairing are always free, and that smallest setup can always be rebuilt, even in debt.

Risk to tune: losing users cuts income at once while the bill stays, so a crash can spiral. Savings, the debt margin and quick downsizing are what absorb it.

### I-159: A budget from the business instead of earned money (owner idea, 2026-12-22)

Status: **Rejected** by the owner (2026-12-27, D171), after being accepted in D169: a budget doesn't reward the player like earning money does.
**Owner's idea:** the business makes the money, and gives the ops team a budget. It fits the ops theme better than running a company. The owner's worry: a less interesting loop.
**Owner direction (2026-12-22):** the product earns the money, not the ops team's work, and an ops person doesn't handle company-wide money. So the budget doesn't pay the developers either (I-160).

LLM proposal: the budget is an **amount per month to divide up**, not a pile to grow.

- **What it covers:** the ops team's own costs, the VMs and the hired engineers, at the same time. Example: of 1,000 a month, 600 on VMs, 300 on two engineers, 100 spare.
- **Unspent budget is lost** at the end of the month, so there is nothing to hoard. A leaner infrastructure frees room for engineers, who make tech points: efficiency is the reward.
- **The monthly review** sets the next budget from the users and the reliability. Growth raises it, but only at the next review, so traffic can outgrow the budget for a while.
- **Overspending** is allowed for a short time, up to a limit, as a cloud bill comes after the fact. Ending a month over budget means a hiring freeze and no raise; staying over makes hired engineers leave.
- **No soft lock:** the budget never falls below what the smallest setup for the loyal core costs, and rebuilding that setup is always allowed. There is no debt to repay.

What is lost against I-158: the pleasure of a growing pile, and saving up for a big purchase. Tech points keep that role.

**LLM proposal after the owner's "layoff" rule (2026-12-22): the team is what the bill leaves.** No hiring button: the budget minus the VM bill pays for the team, so a leaner infrastructure means a bigger team and more tech points, and going over budget shrinks it by itself, down to the player alone. Tech points per minute = team size × the share of its time not spent firefighting, never quite zero.

Open: how long a month lasts, what the review measures, and the overspending limit.

### I-160: Working with the developers without paying or managing them (owner direction, 2026-12-22)

Status: Proposed, for later. Builds on the per-app layer of D161 and on I-140, I-156; replaces "money buys developer upgrades" in I-158.
**Owner direction:** the player will interact with the developer teams, but the game isn't about developing the product: no decisions on features.

LLM proposal: each app has its own developers, with their own roadmap. The player can only **ask**.

- **Requests:** the player asks an app's developers for one operational improvement at a time (faster start, less CPU per request, a clean stop on SIGTERM). It costs no money: it takes them time, and the choice is what to ask for first. The player then deploys the new version.
- **Their own releases:** developers also ship on their own. The player doesn't choose what is in a release, only runs it, and it can change how the app behaves (heavier queries, more memory).
- **Later, the error budget** (I-015): when an app has failed too much, its developers pause their releases and put reliability requests first, as in real error budget policies.

**Paid in growth (owner idea, 2026-12-22):** when there are many issues, the developers have more time for ops requests, but they ship fewer features, so users grow less, or even leave. LLM proposal to make it work:

- Each app's developers split their time between **features** and **ops requests**. With no request open, everything goes to features.
- **Reliability sets the split:** for example 20% for the player's request while the app is healthy, up to 80% when it has failed too much.
- **Features drive growth:** an app always loses a few users on its own, and features more than make up for it. Example per month: +3% with all the time on features, about +2% with a request open on a healthy app, about -1% at 80%.
- It can't be farmed by breaking an app on purpose: that also costs users and tech points (D169). Less growth also lightens the load, which helps against a soft lock.

Alternatives for the split: the player sets it with a slider, or asks for a request to be urgent and accepts the lost growth.

### I-161: Balancing the budget from the reference setups (owner question, 2026-12-22)

Status: **Rejected** with the budget (D171). Its method still applies to money: compare income with the cost of the reference setups (I-162). The ladder fix below is still to do.
**Owner's fear:** the budget will be very hard to balance.

LLM proposal: **calculate the budget, don't guess it.** The business gives what a reasonable setup costs for these users, times a margin: `budget = cost of the reference setup × generosity`.

- The scaling ladder (D126) already has those reference setups. Counting 1 per vCPU, with a generosity of 1.5 (measured with the balance report, 2026-12-22):

  | Users | Reference setup                                        | Cost | Budget | Left |
  | ----- | ------------------------------------------------------ | ---- | ------ | ---- |
  | 900   | 1 app, 1 database, on 1 vCPU VMs                       | 2    | 3      | 1    |
  | 2,000 | the same on 2 vCPU VMs                                 | 4    | 6      | 2    |
  | 5,500 | load balancer, 3 apps, 1 database, on 2 vCPU VMs       | 10   | 15     | 5    |
  | 8,500 | load balancer, 5 apps, 1 database (projected, not run) | 14   | 21     | 7    |

- **To fix first:** the report shows both ladder stages as OFF target. They were designed for 2 vCPU VMs, but don't name a size, so they follow the default, which D164 lowered to 1 vCPU. With 2 vCPU set, both are within ±25% again (stage 1's app fills around 1,900 users, stage 2's database around 8,400 to 8,800).
- What is left pays for either safety (a replica, a spare app server) or engineers. That choice is the game.
- In the game, the budget is a simple formula fitted to those costs: a base per website, depending on what its app needs (search needs its own nodes), plus an amount per user.
- **One main knob:** the generosity. It can also become the difficulty setting.
- **The balance report checks it** after every change: the cost of each reference setup against its budget, a safer version with no single point of failure, and the smallest setup for the loyal core (no soft lock, D169).
- **Mistakes are forgiving:** with the team paid from what is left, a budget that is a bit off makes tech points faster or slower. It doesn't end the game (D170).

What the report can't tell: whether the pace feels good. That needs playtests, and maybe later a scripted player that climbs the ladder and times each upgrade.

### I-162: Money that rewards growth and reliability (owner direction, 2026-12-27)

Status: **Accepted (D172)** for the four rules, with a bigger server as the first purchase and new websites later. The numbers are examples; the built ones are in D179. Builds on I-015, I-158, D126, D170.
**Owner direction:** users make money, the player pays for servers, and the player must be encouraged to grow the app, have more users and stay reliable.

LLM proposal, with example numbers to tune:

- **Served requests pay.** Each served request earns money, a failed one earns nothing, so an outage shows at once in the income. Example: 4 a minute per 1,000 users, against 1 a minute per vCPU.
- **Reliability multiplies it, by the nines.** A website's availability over a recent window sets its rate, like real SLA tiers: under 99% ×0.5, 99% ×1, 99.9% ×1.25, 99.99% ×1.5. Better reliability also makes users grow faster.
- **Growth has milestones.** Reaching 1,000, 2,000, 5,000, 10,000 users... on a website pays a one-time bonus, once each.
- **Money buys growth, not only servers.** The big purchase is a **new website to host**, each one costing more and needing more (a cache, search). That answers "stay positive and forget about it". Also possible: hiring engineers for more tech points, and later managed components.

Against the ladder's reference setups, measured for I-161:

| Users | Reference setup, vCPU | Income at ×1 | Profit a minute |
| ----- | --------------------- | ------------ | --------------- |
| 500   | 2                     | 2            | 0               |
| 900   | 2                     | 3.6          | +1.6            |
| 2,000 | 4                     | 8            | +4              |
| 5,500 | 10                    | 22           | +12             |

So a new game breaks even and has to grow. No soft lock: at 500 users the app and its database can share one 1 vCPU VM, which costs 1: measured with the balance engine, it serves 500 users at about 65% CPU with no failed request.

Settled since: what happens at zero (D179), and no engineers (D175).

### I-163: Sources of tech points (owner question, 2026-12-27)

Status: **Accepted (D174)** for incidents that pay less each time and for user milestones. **D175** for a slow rise on its own, without engineers; game days and the rest stay proposed. Builds on D169 (engineering time, slower when firefighting), I-157, D172.
The owner asked for several ways to earn them. Rules to respect: never stuck, and no reward the player can repeat by breaking things on purpose.

1. **Engineering time:** a steady trickle, slower while firefighting, never zero. Example: 1 point a minute, half when a website is failing.
2. **Postmortems:** the first time each kind of failure hits (a full VM, an OOM kill, a dead primary, a DNS outage), the team learns from it and earns points, once per kind. An outage then helps to buy its own fix.
3. **Game days (chaos engineering):** the player announces a test, kills a VM on purpose, and earns points if almost no request fails. Once per website and per kind of test, again at each user milestone.
4. **Reliability records:** the first time a website holds 99.9%, then 99.99%, over a set time.
5. **Hired engineers:** money buys a faster trickle, for a salary.
6. **User milestones** pay tech points as well as money.

LLM recommendation: **1 as the base, 2 and 3 as bonuses**, then 5 as a later use of money. 4 and 6 mostly reward again what money already rewards (D172).

**Busy engineers (owner idea, 2026-12-27, not sure about it):** engineering time is the time left to research, so an engineer doing something manual earns no points. Money hires more engineers, who do more in parallel while the others keep researching, and automating frees them. The owner's doubts: there won't always be much to do, and the player already wants to automate. LLM view: it makes "firefighting" (D169) concrete, but if building costs points too, the game punishes playing. Options:

- **A. Repairs only (LLM recommendation):** restarting, rebooting or promoting by hand keeps one engineer busy for a while; building, wiring, resizing and moving are free. Nothing ever waits for an engineer: with everyone busy, points just pause, and they resume by themselves. Example: 1 point a minute per engineer, 30 s busy per repair, so a repair costs half a point and auto reboot, at 5 points, pays for itself after 10 reboots.
- **B. Every action, one per engineer at a time:** the player must choose what to fix first in an incident, but waits a lot with a small team.
- **C. No link:** points come from the team's size, slower while a website is failing.

A and B need failures that happen on their own: today a VM only dies when the player kills it.

**Points for solving incidents (owner idea, 2026-12-27):** fixing something broken, such as rebooting a VM, earns points, so breakage is also an opportunity. The owner's questions: how it evolves, whether automated fixes still pay, and that it must not discourage research that lowers the failure rate. LLM proposal, extending source 2 (postmortems): **pay for what the team learns, not for the repair.**

- **Each kind of incident pays less every time.** Example for a dead VM: 5, 3, 2, 1, then nothing.
- **Automating a kind pays its remaining points at once**, so there is never a reason to delay automation. After that, the automated fix pays nothing.
- **New kinds arrive with new components** (a dead primary, a lost Elasticsearch master), so incidents keep paying as the infrastructure grows.
- **The steady trickle takes over:** incidents pay most early, calm engineering time pays most later. Fewer failures then only help: more free engineers, more served requests.
- A failure the player causes (Kill) pays nothing, except in a game day.

Why not the simpler ways: paying the same for every repair (failures become income, and a lower failure rate a loss), and paying automated fixes (the same problem, without the work).

**After research on other games (2026-12-27, [research/game-progression.md](research/game-progression.md)):** the ideas above have precedents: workers' time (RimWorld, Frostpunk), a trickle plus reacting to events (Plague Inc.), pay that shrinks with repetition (Kerbal). LLM recommendation, revised to **three sources**:

1. **Engineers:** a steady trickle, bought with money through salaries. Each extra engineer adds a bit less, as in Frostpunk, so money can't simply buy the tree.
2. **Incidents:** pay for each kind, less every time.
3. **User milestones pay both money and tech points**, as in Cities: Skylines II. This reverses the LLM's earlier advice to skip them: they need no incident system, and make growth the way to both.

Game days come later. A possible addition from Factorio's trigger technologies: living through an incident makes its fix cheaper (a first dead VM lowers the price of auto reboot).

First unlock: one app on 1 vCPU is full at about 950 users, so VM II must be affordable by then. At 1 point a minute, a price of 3 points takes 3 minutes.

### I-164: What hired engineers do besides earning tech points (owner request, 2026-12-27)

Status: **Rejected** by the owner (2026-12-27, D175): the player is the only ops, so no hiring. Tech points rise slowly on their own instead.
**Owner direction:** hiring is fine if engineers have another use than a trickle of tech points.

LLM options:

- **A. On call (LLM recommendation):** a free engineer notices an incident and fixes it alone, slower than the player clicking. Several engineers handle several incidents at once. While fixing, an engineer earns no points; the rest of the time they research. So each kind of incident goes through three stages: the player fixes it, then an engineer does, then a tech does it at once (auto reboot, auto failover) and frees the engineer. Example: 20 s to notice and start the repair, against 5 s for auto reboot (D167), for a salary of 3 a minute.
- **B. Care capacity:** each engineer can look after a number of VMs; past it, failures become more frequent. A reason to hire as the infrastructure grows, but it feels like a tax.
- **C. Work in parallel:** installs, moves and resizes need a free engineer. It limits what the player can do today without limit, so it mostly adds waiting.
- **D. Specialists:** a database or network engineer makes their part's repairs faster and its techs cheaper. More depth, more to manage; could come on top of A.

What no trickle would mean: incidents and milestones both run out, so without engineers a player whose growth stalls could stop earning points (against D169's no soft lock).

VM II must be unlocked before about 950 users (I-163). With no trickle at the start, a first milestone around 750 users could pay for it.

### I-165: Checking the economy with the balance report (owner question, 2026-12-27)

Status: **Accepted (D181)**. The owner asked how to keep costs and income balanced, and whether to add it to the balance script. Builds on D125, D126, D179, I-161.

Measured on 2026-12-27 with D179's numbers (one game minute, after 2 minutes of warm-up):

| Setup                     | Cost a minute | Users | Profit a minute | Kept of the income |
| ------------------------- | ------------- | ----- | --------------- | ------------------ |
| 1 app, 1 database, 1 vCPU | $20           | 250   | −$6             | loss               |
|                           |               | 500   | $10             | 33%                |
|                           |               | 900   | $30             | 60%                |
|                           |               | 1,200 | $0              | overloaded         |
| The same, 2 vCPU          | $40           | 1,500 | $44             | 52%                |
| LB, 3 apps, 1 database    | $100          | 5,500 | $207            | 67%                |
| (2 vCPU)                  |               | 7,000 | $5              | overloaded         |

LLM proposal:

- **The report** adds income, cost, profit and the share kept to every run, and the users at which each setup breaks even.
- **Targets**, checked as ON or OFF like the ladder's: a well-filled setup keeps about 60% of its income, one with no single point of failure about 30%, and an overloaded one about nothing.
- **A test** fails when a change moves them out of range.
- **One knob:** the income per served request. Server prices follow Azure's ratios and stay put.
- **First:** give the ladder's VMs their 2 vCPU (I-161), and add a reference setup with no single point of failure.

What it can't tell: how fast money piles up in real play, and whether saving up feels good. That needs playtests, users who grow and leave on their own, and something else to buy.

### I-166: Users who grow and leave on their own (owner request, 2026-12-27)

Status: **Accepted (D182)**, except the questions at the end. Fills in I-158's "users grow slowly, leave faster, down to a loyal core", whose principle is accepted (D169, D170).

LLM proposal, one rule per website, from the requests of the last 20 s:

- **At least 99% served:** +5% users a minute.
- **Below:** it loses users in proportion to its failures, 25% a minute when everything fails, 2.5% when 10% fails.
- **Loyal core:** never below 500 users, a new website's start (D127), so the player is never stuck.

Tried in the engine on the ladder's setups, in game time, with nobody touching anything:

| Setup                        | Start | Result                                                                                     |
| ---------------------------- | ----- | ------------------------------------------------------------------------------------------ |
| 1 app, 1 database, 1 vCPU    | 500   | Full after about 16 minutes, then stays around 1,000 to 1,100 users, at almost no profit   |
| The same, 2 vCPU             | 1,200 | Full after about 12 minutes, then stays around 2,100 to 2,200                              |
| LB, 3 apps, database, 2 vCPU | 3,000 | A 2-minute full outage at 4,000 users: down to about 2,400, back at 4,000 after 10 minutes |

Losing 50% a minute was tried too: the same outage left 1,500 users and took over 16 minutes to recover from.

To decide after the rule: whether slow answers also drive users away. The users slider is kept for debug (D183).

### I-141: A start uses CPU, per software (owner question, 2026-12-19)

Status: **Accepted (D115)**, the first two points; the third stays for later.
The owner asked whether a start should spike the CPU, and whether that depends on the software. It does (facts in [research/resource-usage.md](research/resource-usage.md), "CPU during a start"): a JVM start is CPU-heavy, a database's start is light unless it recovers from a crash, Redis and load balancers use next to nothing. Proposal:

- **A start CPU per software**, in cores, charged while it starts: JVM (Elasticsearch, later Java apps) about 1.5 cores, Postgres and MySQL about 0.2, Redis, load balancers and today's apps about 0.1 or less.
- **A start needs that CPU to progress:** on a full VM it gets only its fair share, so it **starts slower**, and the components already running there slow down meanwhile. That gives a real chain: an OOM crash loop of Elasticsearch on a shared VM also eats the CPU of its neighbors.
- Later: crash recovery after an OOM kill or a crash makes a database start longer and heavier than a clean start, and a JVM stays slower for a few seconds after it answers (warm-up).

### I-142: Merge repair into restart (owner question, 2026-12-19)

Status: **Accepted (D116)**.
The owner's question: today a repair takes 5 s (D095), then the component starts (D109), two waits for what is one action in real life. What a "repair" is in real life depends on what broke:

- **A crashed process** (what killing a component means today): an operator runs `systemctl restart` (or the service manager does it on its own). The only wait is the software's start.
- **A VM that went down:** it's rebooted or replaced. A cloud VM takes tens of seconds to boot, from the API call to the OS ready _(unverified)_, then its services start.
- **Real breakdowns** (a dead disk, corrupted data, a full disk, a bad config): replace the disk and resync, restore a backup, free space, roll back. Long and specific to each failure. None exists in the game yet.

Proposal:

- **A crashed component: the Repair button becomes "Restart"**, with no 5 s wait: it starts at once, taking its start time (D109, D115). One wait, one progress button ("Starting"). Double-click does the same.
- **A down VM: "Repair VM" becomes "Reboot VM"**: the VM boots first (a boot time, about 10 s in the game), then everything on it starts.
- **The 5 s repair goes away** (amends D095). D095 made breakdowns cost time; the start times now do that, more for heavy software (15 s for Elasticsearch) and almost nothing for a load balancer, like in real life.
- **Later**, real breakdowns get their own fix, longer than a restart (with incidents, I-137).
- Open: the green flash when it's back (D095) stays, at the end of the start.

### I-143: Databases use their real default memory, tuning comes later (owner report, 2026-12-19)

Status: **Accepted (D117)**, the first point; the reboot on resize too (D118). The memory settings in the cards stay for later.
The owner upgraded a VM running MySQL and Elasticsearch: both grew with it and kept being OOM killed. The cause is D106's "to review" choice: Elasticsearch takes 50% of the RAM and MySQL 75% above 4 GB (`innodb_dedicated_server`), both sized as if alone on the machine. Together they need more than the VM at every size: 4,708 MB on 4 GB, 10,852 MB on 8 GB, 21,092 MB on 16 GB. So a bigger VM never helps, it only scales both.

The facts (research/resource-usage.md): Elasticsearch's 50% heap **is** its default (auto-sized heap). But `innodb_dedicated_server` is **off** by default: MySQL's real default buffer pool is 128 MB. Postgres's `shared_buffers` default is 128 MB too; 25% of RAM is only the docs' advice for a tuned server.

Proposal:

- **Now:** Postgres and MySQL use their **real defaults**: a 128 MB cache plus their processes, about 230 MB whatever the VM's size. Elasticsearch keeps its 50% heap, its real default. MySQL and Elasticsearch then fit together on 4 GB (2,788 MB), and a bigger VM gives room instead of a crash loop.
- **Later:** a memory setting in the card of each database and Elasticsearch: `shared_buffers`, `innodb_buffer_pool_size` (or `innodb_dedicated_server`), the JVM heap (`-Xms`/`-Xmx`). Tuning them is real ops work: a bigger cache for a database alone on its VM, a smaller heap to share one. It pays off once memory affects performance (cache hit rate, I-136).
- Related, for later: resizing a cloud VM really needs a stop and a start, so resizing could reboot the VM (D116).

### I-144: Graceful shutdown, in levels that can be upgrades (owner idea, 2026-12-19)

Status: **Accepted (D189)**: levels 2 and 3 together are Rollout II. A clean database shutdown stays proposed.
When a VM is stopped on purpose (a resize, D118; later a planned reboot or a rolling deploy), its components can stop more or less gracefully. Today every stop is hard. The owner's idea, with several levels, some unlocked later (I-140):

1. **Hard stop** (today): the process is killed (SIGKILL). Requests in flight on it fail, and the load balancer keeps sending it requests until its health check notices.
2. **Drain on SIGTERM:** the process stops accepting new connections but finishes the requests it's processing, then exits, within a grace period (like Kubernetes' `terminationGracePeriodSeconds`, 30 s by default). New requests sent to it in the meantime are refused, so the load balancer retries or fails them.
3. **Out of the load balancer first:** the backend is taken out of the load balancer before it stops (HAProxy `set server ... state drain`, AWS connection draining / deregistration delay): the LB stops sending it new requests, the ones in flight finish, then it stops. No request is lost, if another backend can take the load.

A 1 s Stopping phase before a resize's boot was added in D123 (still a hard stop for requests). Open questions: whether the levels are a setting, an upgrade per website or a global unlock; how long the drain takes in the game; and whether databases get their own version (a clean Postgres shutdown, so the next start needs no crash recovery, I-141's later point).

### I-145: JVM memory that grows with requests, and garbage collection (owner idea, 2026-12-19)

Status: **Accepted (D119)**, points 1 to 4; point 5 stays with I-143.
Today a JVM component (Elasticsearch) holds its full heap as soon as it has started (D106, D113). In reality (research/resource-usage.md, "How much of its heap an Elasticsearch node really uses") it reserves the whole heap but only part of it is resident at first, and it grows as it works. Two numbers matter, and they behave differently:

- **Resident memory (what Linux sees):** counted in the VM's memory bar and by the OOM killer. It only **grows**: every page of the heap the JVM touches stays resident, and with `-Xms` = `-Xmx` it's never given back. Garbage collection doesn't lower it.
- **Heap used (what the JVM sees):** the **sawtooth**. Requests allocate objects, so it climbs; a garbage collection frees the dead ones and it drops back to the live data. It shows in JVM metrics (`_nodes/stats`, `jstat`), not in the VM's memory.

Proposal, all numbers _(unverified, orders of magnitude)_:

1. **Start:** resident memory rises during the start (D113) to a **baseline, about a quarter of the heap**, plus off-heap, instead of the whole heap.
2. **Running:** each request **allocates** heap: about 2 MB for a search, 1 MB for an indexing write, 0.1 MB to coordinate. Allocated memory touches new pages until the whole heap has been touched, so resident memory climbs from the baseline to the full heap, faster under heavy traffic (a few minutes of game time at the starter's load). An idle node stays near its baseline.
3. **Garbage collection:** heap used climbs with allocations; when it reaches about 70% of the heap a collection drops it back to the live data, about 30% (more with more indexed data, later). The engine tracks it now; it shows as a sawtooth in the component's usage tab once that tab has graphs (D102).
4. **OOM:** a VM can be fine when the node starts and run out minutes later, as the heap becomes resident under load: a delayed OOM, like in real life. A clue that arrives before the incident (I-137).
5. Later, with memory settings (I-143): `bootstrap.memory_lock` or `AlwaysPreTouch` make the whole heap resident at start, so an overcommitted VM fails at once instead of later; a heap too small for the live data makes GC run constantly and then fail with `OutOfMemoryError` (the JVM's own, not the kernel's).

### I-011: Failure condition

Status: **Accepted (D170)**: option A, no game over but losses that hurt. Since D206, running out of money does end the game. Being fired (B, C) stays a later idea for a hard mode or scenarios.
A hard game over (bankrupt, or reputation at zero) or an endless soft fail with recovery?

**Owner question (2026-12-22):** with no soft lock (D169), there is no real way to lose. Is that an issue, and is a game less fun without risk?

LLM view: a soft lock (stuck, with nothing to do about it) is different from losing. The game needs something to lose, not necessarily a game over. Options:

- **A. No game over, but losses that hurt (LLM recommendation):** users leave much faster than they come back; the team shrinks; a website that fails for too long is taken away from the player for good; data lost without a backup stays lost (I-126). The player keeps the tech tree.
- **B. Fired:** after several bad monthly reviews in a row, the business replaces the player and the run ends. Clear and on theme, but it ends a long game, which players of incremental games tend to take badly, and it makes experimenting feel dangerous.
- **C. Both, as modes:** A in the main game, B in a hard mode or in scenarios with a goal and a time limit.

Risk with A: everything that helps a player recover (load falling, developers helping) can also make failing too comfortable. The losses must be felt at once and take a while to win back.

### I-167: Apps made of several services (owner idea, 2026-12-27)

Status: Proposed, under discussion. Builds on D021 (an app server runs one website's app), I-012 (request types), I-134 (technologies), I-160 (developers).
**Owner's idea:** the app is too basic: the player deploys app servers, adds more, and nothing changes. Instead, several different servers to deploy and connect to each other, like microservices.

LLM proposal: **an app starts as one block and gets split.** The full app (a monolith) does everything. Parts of it can become services of their own, each with its own tile, VMs, wires and load.

- **Each service has a different profile**, so it wants a different home: Catalog (many reads, a cache helps), Checkout (few requests, many writes, must not fail), Images (few requests, heavy CPU).
- **Services call each other** through the same HTTP wires, directly or through a load balancer. A request crosses several of them before it is answered.
- **Required or optional calls:** without Checkout, orders fail; without Recommendations, the page is still served.
- **What splitting gives:** a failure stays in one part, each part gets a VM that fits, and a service can have its own database, which relieves the primary.
- **What it costs:** more VMs, a network hop per call, and more things that can break: three required services in a row at 99.9% each give about 99.7%. Total CPU doesn't go down.
- **Not splitting stays valid** for a small website, as in reality.

**First question, what makes a service appear:**

- **A. The player decides to split (LLM recommendation).** The app gets heavier parts as the website grows; the player sees which part uses the CPU and chooses when to extract it. An architecture choice, not a product feature, so it respects I-160.
- **B. The developers decide.** At a user milestone they ship a new service, and the player must host it. More surprise, less choice.
- **C. Fixed from the start.** Each website comes with its list of services. Simple, but heavy for a new player.

**Owner direction (2026-12-27): a bit of both.** The player asks developers for optional changes, and developers ask ops to support new things, as in reality; each side brings different changes.

LLM proposal for the line between them: **developers change what the app does, the player changes how it runs.**

- **Developers ask for support:** search (needs Elasticsearch), sessions or carts in Redis, image uploads (an Images service), payments (a Checkout service), emails (a queue and workers). Today a website's needs are drawn at its creation (D051, D083); they would arrive over time instead, so a new website starts simple.
- **The player asks for changes, all optional:** split a part into a service, cache reads in Redis, send reads to replicas (D046 left it for later), give a service its own database, less CPU per request, faster start (I-160).
- **Both take the same developers' time:** one change at a time per website, so asking for a split delays their next feature.
- **A feature goes live only when its infrastructure is wired and running**, and the player presses Ship.

**Next question, a developers' request the player leaves waiting:**

- **A. It waits, and growth slows (LLM recommendation).** No deadline; a shipped feature brings users, a waiting one makes growth slow down until it stops. Never a failure the player didn't cause.
- **B. A deadline.** After it, the feature ships anyway and its requests fail until the infrastructure exists. More pressure, but it can hit a player who can't afford it yet.
- **C. No effect.** Shipping only brings a bonus.

Open, for later: the price of a split, which services each website has, services with their own database, and background work through a queue and workers (an email or an image doesn't make the user wait).

### I-168: Upgrades the player deploys, app servers first (owner idea, 2026-12-27)

Status: **Accepted (D185)** for the first version, with the word Deploy instead of Upgrade and a penalty for mixed versions. The rest ("Later" and the ideas at the end) stays proposed. Comes before I-167. Builds on I-020 (deploys), I-140 and I-160 (developers), I-144 (graceful stop), D109 (starts), D182 (users come and go).
**Owner's idea:** components get upgrades, and deploying them is the player's job. App servers first, load balancers and databases later. App upgrades will come from the developers' work. An upgrade releases new features: a website that releases gets more users, one that doesn't gets fewer.

LLM proposal for the first version:

- **Releases:** each website's app has a version. Its developers publish a new one every 4 minutes or so, on their own for now.
- **Deploy:** each app server shows the version it runs, with an Upgrade button when it's behind, straight to the latest. The server stops (1 s) and starts (5 s), and doesn't answer meanwhile. New app servers are placed with the latest version.
- **One server or several:** with a single server, or all at once, the website is down for about 6 s. Behind a load balancer, one at a time, the others keep serving, but the stopped one still gets its share of requests until the health checks notice, about 3 s.
- **Growth follows the version**, in place of D182's fixed +5% a minute for a healthy website: up to date +6%, one version behind +3%, two behind 0, three or more behind -3%, down to the loyal core. Failures still lose users as in D182.
- **A website's version is the oldest one its app servers run**, so a release counts once it's deployed everywhere.

Later: taking a server out of the load balancer before it stops (I-144 level 3) and rolling deploys as tech tree unlocks; bad releases and rollback (I-020); changes asked by either side (I-167) shipped inside a release; load balancer and database versions, which come from the software's vendor rather than the developers and bring fixes or speed rather than users (a database is upgraded replicas first, then a switchover).

**Backward compatibility (owner idea, 2026-12-27):** an upgrade that reduces the effect of mixed versions. LLM proposal: a change asked of a website's developers (I-160), since it's code: its releases then keep working with the one before, so mixed versions fail nothing when they are one release apart, and as today when further apart.

**Measured on 2026-12-27** (one seed, 20 minutes, 3 app servers behind a load balancer, 2,000 users at the start):

| Deploys              | Users at the end | Money at the end (from $1,000) |
| -------------------- | ---------------- | ------------------------------ |
| Never                | 2,091            | $2,491                         |
| Only one server      | 2,037            | $748                           |
| One server at a time | 4,598            | $1,914                         |
| All at once          | 4,743            | $2,082                         |

- **One at a time isn't better than all at once:** each stop drops the requests in progress and those sent until the health checks notice, so three small failures cost about as much as one big one.
- **Deploying costs money:** any deploy takes availability under 99% for the next 2 minutes, which halves the income (D179).
- **LLM recommendation:** take the server out of the load balancer before it stops (I-144 level 3) in every deploy behind one, so one at a time loses nothing. A single server still has its short outage. Kept as a tech tree unlock instead, the early game would keep this problem.

### I-169: One tech line for updates, moves and stops (owner idea, 2026-12-27)

Status: **Accepted (D189)**, named Rollout I to III after "Maintenance" was refused (an update isn't maintenance).
**Owner's idea:** updates with less downtime as an upgrade: first take the server out of the load balancer, wait for its pending requests, then stop it. It's close to the move upgrades, so maybe one common graceful stop instead of "Move x".

LLM proposal: yes, one line of three, **Maintenance I to III**, for everything the player does on purpose: an update, a move, a Stop, a VM stop or resize.

| Level                 | Update                                                        | Move                                                    | Stop, VM stop, resize        |
| --------------------- | ------------------------------------------------------------- | ------------------------------------------------------- | ---------------------------- |
| I, from the start     | stops at once, then starts: about 6 s down                    | stops, installs, starts: about 11 s down                | stops at once                |
| II, **graceful stop** | leaves the load balancer, finishes its requests, then as in I | installs first, then the same graceful stop, and starts | leaves, finishes, then stops |
| III, **start first**  | the new version starts beside the old one, then takes over    | the new copy starts on the new VM, then takes over      | as in II                     |

- **An update already installs first** (D185), so Move II's install before the stop joins level II.
- **Finishing requests** has a limit, 30 s as Kubernetes' default grace period; what's left then fails.
- **II needs a second server:** with one, nobody serves while it restarts. **III doesn't**, but both copies share the VM for a few seconds: it needs the memory and CPU for two.
- **Any component** finishes its requests; only those behind a load balancer can leave it first.
- **Price:** II cheaper than Move II's 25 points, about 10, since updates come every 4 minutes and don't pay without it (I-168); III stays at 80.
- Crashes and kills never go through it.

### I-170: Add and remove replicas from a group, then automatic placement and scaling (owner idea, 2026-12-27)

**Status:** Step 1 Accepted (D194); steps 2 to 4 Proposed. The owner wants a + and a − button on a group, picking the VM by hand at first, and later automatic placement based on labels and auto-scaling node groups. The details below are LLM proposals, each step an upgrade in the Groups branch (D193).

1. **Accepted (D194).** **+ and −, VM picked by hand.** App servers first; then every kind of group (D196).
   - **+** opens the host picker (D035). The new app server gets the group's website and wires, joins the group, then installs and starts as any new one (D156). It runs **the version the group runs**, not the latest: adding capacity isn't a release, and a newer version would start failing mixed requests (D185).
   - **−** removes one member, named in the button's tooltip: a broken one first, then one sharing its VM with another member, then the newest (close to how Kubernetes picks). It stops gracefully from Rollout II (D189). Its VM stays, and stays billed, until the player deletes it.
   - **Down to one:** − stops at one member and the group stays, so + is still there (amends D070, where a group left with one member dissolves). Ungroup still dissolves it.
2. **Placement by label.** VMs get labels (`role=web`) and a group says which label it needs, like Kubernetes' `nodeSelector`. + then needs no picker: it takes a matching VM with room, spreading members over different VMs. With no room, the replica waits as **Pending**, with the reason.
3. **Node groups.** A set of identical VMs with one label, one size, and a minimum and maximum count. A pending replica adds a VM; a VM left empty for a while is removed. Like the Kubernetes Cluster Autoscaler over an AWS Auto Scaling group.
4. **Replica autoscaling.** The group follows a CPU target between a minimum and a maximum, like Kubernetes' HorizontalPodAutoscaler. Separate from step 3: this one adds app servers, step 3 adds the VMs they need. The group then holds a wanted count, so it's no longer only a view (amends D063).

The owner removed autoscaling from the tech tree on 2026-12-22 (D163); steps 3 and 4 would bring it back as designed upgrades. Real behaviors and numbers to research before steps 2 to 4.

### I-171: Continuous deployment (CD), updates that deploy themselves (owner idea, 2026-12-28)

**Status:** Accepted (D198), except the last point (CD II). **Owner's idea:** an upgrade, "CD", that deploys new updates of the application automatically, one server at a time. Only for apps, not databases.

LLM proposal:

- **What it does:** when a website's developers release (D185), its app servers update one after the other. The next one starts only once the last one answers again.
- **A switch per website,** off by default, on the website's card. Manual Update stays.
- **Each server updates as the player's Rollout level says** (D189): CD decides when, Rollout decides how.
- **Needs Rollout II.** With hard stops, updating one at a time loses requests at every release (measured in I-168).
- **It pauses instead of making things worse:** if an updated server doesn't come back, or another one is down, it waits and says so, like a Kubernetes rolling update that stops progressing.
- **A website with one server** has a short outage at each release until Rollout III, so the switch warns about it.
- **Price:** about 25 points, between Rollout II (10) and III (80).
- **Databases stay manual:** their versions come from the vendor, and updating one means replicas first, then a switchover.
- **Risk, later:** with bad releases (I-020), CD would ship them too. Checking the first server before going on, and automatic rollback, could be CD II.

### I-172: Make Postgres and MySQL play differently (owner question, 2026-12-28)

**Status:** Proposed. The owner: "What's the point of having both postgres and mysql, we need to differenciate them for gameplay purpose".

**Today** they behave the same (D051): same CPU, memory, start time, replication and promotion. The app decides which one it needs (50/50 at random), so the only effect is that a Postgres website and a MySQL website can't share a cluster.

**LLM proposal: the app still decides, but each engine grows its own way.** Facts in [research/postgres.md](research/postgres.md) and [research/mysql.md](research/mysql.md).

1. **Connections, first.** Each app server keeps a pool of connections open, say 10.
   - **Postgres** runs one process per connection, a few MB each, and allows 100. Around the 10th app server, new ones get `too many clients already`. The answer is a new component, **PgBouncer**, which shares a few connections between many apps but is one more hop and one more thing that can die.
   - **MySQL** runs one thread per connection, so idle ones cost little; busy ones still take memory. Its limit (151 by default) can simply be raised, as long as the VM has the RAM: the answer is a setting and a bigger VM, not a new component.
2. **Automatic failover, later**, as an upgrade of D202's Promote button.
   - **MySQL** has it built in (Group Replication), but needs a majority: **3 database servers per cluster**.
   - **Postgres** needs an outside tool: **Patroni with a 3-node etcd**. That's more to build at first, but one small etcd serves every Postgres cluster, each with only 2 database servers.

So MySQL is simpler for one website, and Postgres costs more setup but gets cheaper as clusters multiply.

**Alternatives:**

- **The player picks the engine** for a new website. A real choice, but only once the engines differ, and changing later means a migration.
- **Different speeds** (one better at reads, the other at writes). Easy, but real benchmarks disagree, so it would feel made up.
- **Remove MySQL.** Less to maintain, but websites get more alike.

**Open questions:** connections per app server, whether raising MySQL's limit is a setting or an upgrade, and what happens when a website grows past the limit during a rollout (starting the new version first doubles that server's connections for a moment).

### I-173: Updates for databases, caches and load balancers (owner idea, 2026-12-28)

**Status:** **Accepted (D203)**, with crashes as the con. The alternatives and "Later" stay proposed. The owner: "Let's implement update for other component, less often one every 10min. What should the update add? What are the con of not updating?" Builds on D185 (app releases), D187, D189 and D202.

**LLM proposal: app updates bring growth, software updates bring safety.**

- **When:** each software (Postgres, MySQL, Redis, Elasticsearch, load balancer) has its own release about every 10 minutes, for all its servers at once: a new Redis is out for every Redis. Only software the player runs counts.
- **What it adds:** bug fixes, nothing else. That's what real minor releases are. No speed bonus, which would add up over a long game or have to be capped.
- **The con of not updating: crashes.** One release behind is safe, so there are about 10 minutes to react. Two behind, a server crashes about every 10 minutes; three or more, about every 5. It stays down until the player restarts it. The card says so before it happens ("2 updates behind: known crash bug").
- **The con of updating:** the server restarts, so a lone database is down for about 6 s. With a replica: update the replica, promote it, update the old primary, for about 2 s down.
- **No tech points** for repairing a crash caused by missed updates, or neglect would pay.

**Alternatives for the con:** security breaches (a cryptominer eats the VM's CPU, as really happens to exposed Redis servers), a good second step as a rare urgent update; or slower and slower software, easy but not what happens in reality.

**Later:** the real update order (MySQL replicas before the source, Elasticsearch masters last) with a penalty for getting it wrong; automatic updates for these too; major versions with features and a migration.

**To settle:** whether a crashed server stays down or restarts by itself; whether Rollout II and III apply to these.

### I-174: VMs that fail on their own (LLM idea, asked for by the owner, 2026-12-28)

**Status:** **Accepted (D204)**. The alternatives, "Later" and tech points stay proposed. The owner: "Do we have random failure for node and databases already?", then "Yes, write the proposal for random VM failures". Builds on D116 (reboot), D167 (auto reboot), D202 (Promote) and D203 (crashes of outdated software); covers "Node hardware failure" in I-041.

**Today** a VM only goes down when the player stops or kills it, or for debt. A player who keeps software updated and VMs large enough never has a surprise, so replicas and Auto reboot have little to protect against.

**LLM proposal: every running VM has the same small chance to fail, whatever its size or load.**

1. **How often:** once an hour of game time per VM on average. The more VMs, the more often one fails, as in a real fleet:

   | VMs | A failure about every |
   | --- | --------------------- |
   | 3   | 20 min                |
   | 6   | 10 min                |
   | 12  | 5 min                 |
   | 20  | 3 min                 |

   A VM down about 20 s each time is up 99.4% of the time, close to the 99.5% AWS promises for a single instance ([research/vm-recovery.md](research/vm-recovery.md)). Real VMs fail far less often, but game time is compressed.

2. **What happens:** the same as Kill today. Everything on the VM stops at once, and load balancers notice through their health checks. Nothing on its disk is lost.
3. **How it comes back:** the player clicks Reboot, and it boots in 10 s, then its components start. With **Auto reboot** it does so on its own after 5 s. A replica of a dead primary can be promoted meanwhile.
4. **When it starts:** the first time the player runs **3 VMs**, and it stays on from then, so deleting a VM doesn't switch it off. A beginner's only server never dies from bad luck.
5. **One at a time** (**rejected** by the owner: several VMs can fail at the same time, with no limit): no new failure while a VM that failed is still down or booting. Losing a primary and its replica together would feel unfair (I-137).
6. **What the player sees:** the VM shows "failed" instead of "down", so it's clear they didn't cause it.

**No warning comes first.** I-137 says failures without one should stay rare. The defense is the design: spread replicas over several VMs.

**Alternatives:**

- **Two kinds of failure:** most are an OS crash, fixed by a reboot; about 1 in 5 is a dead host, where the VM must move to other hardware and takes longer. Realistic, and a good second step, since it's the case where waiting for the reboot is worse than promoting.
- **Failures on a schedule**, one every 10 minutes whatever the fleet. Easier to balance, but a bigger fleet would then be safer per VM, which is the opposite of real life.
- **Overloaded VMs fail more.** Rejected by the LLM: full CPU makes a real VM slow, it doesn't kill it, and lack of memory is already covered by the OOM killer.

**Later:** failures of a whole zone or rack (I-041), and warnings before some of them (I-137).

**To settle:**

- The rate, and whether 3 VMs is the right start.
- Whether repairing one pays **tech points** now. D174 already says solved incidents pay, less each time, and was waiting for this. The amounts are open; the example in I-163 is 5, 3, 2, 1, then nothing.
- Whether the balance report should include failures. LLM recommendation: no, keep its runs free of them so its targets stay stable, and test failures apart.

### I-175: Main menu over a live game (owner idea, 2026-12-28)

**Status:** **Accepted (D205)**, with layout B and a simpler background: only the two whole views. The close-up scenes (3 and 4) stay proposed. The owner wants a menu as the first screen, with **New game** and **Load game**, and the actual game running behind it like Factorio's: packets flowing, things repaired automatically, maybe a moving view that sometimes switches to the infrastructure view, so players see what the mid and late game look like. The layout and the background's details are theirs to choose.

**Precedent:** Factorio's menu background is a real animated simulation of the game, not a video ([FFF #362](https://factorio.com/blog/post/fff-362)); its scenes rotate at random, and a graphics setting turns it off (from search summaries, not a full read).

**Layouts drawn for the owner:**

- **A. Left column:** title and entries in a panel on the left, the game bright and unobstructed on the rest. _LLM recommendation:_ it shows the game best, and leaves room for the list of saves.
- **B. Centered:** a big title and buttons in the middle, the game dimmed behind. The classic, but it hides the middle of the scene.
- **C. The menu is a diagram:** the title is a website node, wired to entries that are components, with requests flowing to them. The most original, but the game behind must be very dim, and a save list doesn't fit as well.

**Background (LLM proposal):** the real engine runs a prebuilt late-game world, with a scripted player that clicks as a player would. The camera drifts slowly and cuts every 15 to 20 s between scenes:

1. The whole logical view, with traffic flowing.
2. The infrastructure view: a VM fails and Auto reboot brings it back.
3. Close on a database cluster: the primary dies, a replica is promoted.
4. A new release rolls out one app server at a time.

It has no sound, stands still for players who ask their system for less motion, and can be turned off in Settings.

### I-012: Request types with dependencies

Status: Proposed
`static` (CDN or web server), `read` (app + DB, can be absorbed by a cache), `write` (app + DB primary), `search` (app + search engine), `async job` (app → queue → workers). New request types appear with progression and force new components.

### I-013: Customers with a request mix

Status: Proposed
Each customer has a mix (for example 70% reads, 20% writes, 10% search) and an SLO tier.

### I-014: Traffic shape

Status: Proposed
A daily curve (evening peak), growth tied to reputation, and spike events (front page, Black Friday). Random arrivals and slow waves of about 15% are built (D135); the rest is still proposed.

### I-015: SLOs, error budget, SLA

Status: Proposed
Customers have SLOs (for example 99.5% availability, p95 under 300 ms) evaluated over rolling windows. The error budget is a visible resource. Late game adds SLA contracts with penalty credits.

### I-016: Game speed controls

Status: Accepted (D012): pause, 1×, 2×, 4×
Pause, 1x, 2x, 4x, maybe 16x for idle phases.

### I-017: Realistic config knobs

Status: Proposed
Examples: LB algorithm and health-check thresholds; Redis `maxmemory`, eviction policy, persistence and Sentinel quorum; Postgres pool size and sync or async replication; ES shards and replicas; DNS TTL.

### I-018: Manual operations

Status: Proposed
Restart a node, fail over manually, drain a node, roll back a deploy.

### I-019: Automation as late game

Status: Proposed
Autoscaling, auto-failover, runbooks that react to alerts, scheduled backups, IaC templates. Idle-game satisfaction.

### I-020: Deploys as a mechanic

Status: Proposed. Open question.
Shipping features increases revenue but risks incidents (memory leaks, bad deploys). It would unlock canary and rollback strategies.

### I-149: Cloud managed components (owner idea, 2026-12-19)

Status: Proposed. For later.
Managed versions of the components (a managed database, cache, search cluster, load balancer) that the player buys instead of building. They **cost a lot more** than running the same software on VMs, but the player **doesn't manage the VM**: no VM sizing, no OS boot, no OOM killer, no restarts by hand. The trade-off is money against operational work, like the real "buy vs build" choice. Vendor-neutral names (I-003), for example "Managed Postgres", not RDS.

Open points for later: what is still the player's job (the instance size or tier, its limits, maybe its maintenance windows); which failures still happen and how they look (a managed failover still takes time, a tier still has a capacity); fewer knobs than self-hosted. Related: I-112's "Managed Postgres" row (RDS Multi-AZ, Aurora, Cloud SQL), I-010 (money), I-019 (automation as late game).

---

## Progression

### I-030: Eras

Status: Proposed

1. **Garage:** a domain plus one VPS running app and DB.
2. **Startup:** split app and DB, add an LB and several servers, health checks.
3. **Scale-up:** cache, CDN, read replicas, queues, search, monitoring.
4. **Enterprise:** HA everywhere (Sentinel, Postgres failover, ES clusters, Kafka), multi-AZ, logs and tracing, SLAs.
5. **Hyperscale:** multi-region, Kubernetes-like orchestration, chaos engineering, full automation.

### I-031: Problem before solution

Status: Proposed
A component unlocks only after the player has felt the problem it solves.

### I-032: Observability as progression

Status: Proposed
| Level | What the player sees |
|---|---|
| None | Only money and reputation going down |
| Basic metrics | CPU, memory and RPS per node, node health colors |
| Dashboards | Time series graphs, latency percentiles, error rates |
| Alerting | Pages before reputation drops |
| Logs | Root-cause lines ("OOMKilled", "too many connections") |
| Tracing | Per-hop latency breakdown |

### I-033: Scenario or challenge levels

Status: Proposed
"Survive Black Friday on $500/month" style challenges, alongside the main mode.

---

## Incidents

### I-040: Incident structure

Status: Proposed
Each incident has a trigger (random, load-based or config-based), symptoms (visible only with the right observability), a root cause, and one or more fixes.

### I-041: Incident catalog

Status: Proposed
| Incident | Trigger | Lesson |
|---|---|---|
| Node hardware failure (built, D204) | random | SPOF, health checks |
| AZ outage | random | Multi-AZ, quorum placement |
| Front-page spike | event | Autoscaling, cache, CDN |
| Disk full (logs) | time and load | Log rotation |
| Memory leak after deploy | deploy | Rollback, canary |
| TLS certificate expired | time | Automated renewal |
| DNS misconfig / TTL | config | "It's always DNS" |
| Cache stampede | flush or expiry under load | Request coalescing, jittered TTL |
| Connection pool exhaustion | load | Pool sizing, pgbouncer |
| Network partition | random | Quorum, split-brain |
| Noisy neighbor | random | Dedicated instances |
| DDoS | event | WAF, rate limiting |
| Domain expired | time | "Someone forgot to renew" |

### I-137: Incidents you can see coming (LLM idea, 2026-12-19)

Status: Proposed
The best incidents are foreshadowed: a disk at 85% and climbing, a TLS certificate expiring in 6 days, replication lag growing, a spot VM's 2-minute reclaim notice. The player who watches can prevent them, which feels smart; the one who misses one feels it was fair. Fully random incidents with no warning feel cheap and should stay rare (hardware failure). Builds on I-040, I-032 (what you can see depends on observability).

### I-115: Vendor licensing events: relicensing "rug pulls" and price hikes (owner idea, 2026-12-06)

Status: Proposed. The owner wants this; how it plays is still to decide.
**Owner's idea:** business events, not technical failures. Two examples: "the component provider has made an open-source rug pull" and "the provider has quadrupled its license price, so switch to an open-source fork".

Real precedents that make it authentic (general knowledge, dates to verify before writing flavor text; Redis is sourced in [research/redis.md](research/redis.md)):

| Year | Vendor move                                                                              | Community answer                             |
| ---- | ---------------------------------------------------------------------------------------- | -------------------------------------------- |
| 2018 | MongoDB moves to SSPL                                                                    | (none widely adopted; distros drop it)       |
| 2021 | Elastic moves Elasticsearch/Kibana to SSPL + Elastic License                             | **OpenSearch** (AWS)                         |
| 2023 | HashiCorp moves Terraform/Vault to BSL                                                   | **OpenTofu**, **OpenBao** (Linux Foundation) |
| 2024 | Redis 7.4 moves to RSAL/SSPL                                                             | **Valkey** (Linux Foundation)                |
| 2024 | Broadcom/VMware: subscription-only bundles, large price increases _(unverified figures)_ | Migrations to Proxmox, OpenStack, etc.       |

Twist worth keeping: some vendors later go back (Elastic added AGPL in 2024, Redis 8 added AGPL in 2025), so the "right" call isn't always obvious.

Open questions for the owner (one at a time):

1. **Depends on the economy** (D007): price hikes need money, and the cost of a migration needs something to pay with (money, time, tech points). Before that, should it exist as flavor only?
2. **What the player chooses between:** pay the new price, stay on the last open version (frozen: no fixes, maybe security incidents later), or migrate to the fork (one-time cost, maybe a short risk window).
3. **How a migration plays:** an instant swap, a rolling replacement node by node (like a real Redis → Valkey upgrade, which is wire-compatible), or a project that takes game time.
4. **Real names or generic "provider" wording** in the event text, given the trademark discussion (hobby project, plain names OK). Real forks (Valkey, OpenSearch, OpenTofu) would fit "realism is a feature".
5. **Frequency and trigger:** random, scripted at a stage of progression, or tied to how much the player depends on one vendor.

---

## Components (detailed behaviors)

### I-050: Component spec template

Status: Proposed
Each component defines its role, ports, stats, config knobs, cluster behavior and failure modes.

### I-051: DNS

Status: Proposed
TTL; multiple A records; failover records. Changing a target takes up to TTL to propagate. Failures: misconfig, expiry, provider outage.

### I-052: Load balancer

Status: Proposed
Algorithms (round-robin, least-conn, weighted), health checks (a dead backend is detected after `interval × unhealthy_threshold`), draining, TLS termination. The LB itself is a SPOF unless HA.

### I-053: App server / VPS

Status: Proposed
Sizes S to XL with vCPU, RAM and $/h. Latency rises with utilization. Failures: hardware, OOM, memory leak, disk full, noisy neighbor.

### I-054: PostgreSQL

Status: Proposed
One primary plus read replicas. Async replicas lag, so reads can be stale. Sync replication adds latency, and blocks writes if the sync replica is down. Automatic failover (Patroni-like) loses unreplicated writes. Failures: too many connections, slow query, disk full.

### I-055: Redis, progressive modes

Status: Proposed
Standalone → primary plus replicas → Sentinel (SDOWN/ODOWN quorum, then a majority elects a failover leader) → Redis Cluster (16384 slots, per-shard failover). Hit ratio depends on memory versus working set and on eviction policy. Failures: stampede, memory full with `noeviction`, failover data loss, split-brain when sentinels are misplaced.

### I-056: Elasticsearch

Status: Proposed
Master-eligible and data roles, majority master election (two master-eligible nodes is a trap), green/yellow/red health, shard relocation after node loss, disk watermark makes indices read-only, legacy `minimum_master_nodes` split-brain event. It could also be the backend of an unlockable log stack.

### I-135: Elasticsearch in the game, first version (owner request, 2026-12-18)

Status: **Accepted (D083 to D088)**, all six topics. Built; implementation choices to review in D089. Facts in [research/elasticsearch.md](research/elasticsearch.md). Builds on I-056.
**Owner's request:** add Elasticsearch as a new database, with its real replication and leader election.

**What makes it different from Postgres and MySQL in the game** (all from the research): the master is **elected automatically by a majority** of master-eligible nodes (the SQL clusters fail over by hand, D031); data is split into **shards**, each a primary plus replicas, spread so a copy never sits on the same node as its primary; a write is copied to the replicas **synchronously** before it's acknowledged (SQL replication is async, D079); **replicas serve searches too** (SQL standbys don't, D046); and the cluster has a **health color**: green, yellow (a replica is missing), red (a primary is missing).

**Topics to settle, one at a time** (LLM recommendation in each):

1. **How apps use it.** **Accepted (D083).** Recommendation was: search is a new app need, like Redis (D051): some websites need Elasticsearch, drawn at random. A share of their reads become **searches** sent to Elasticsearch; their writes still go to SQL and are then **indexed** into Elasticsearch by the app (dual write). Elasticsearch is not the source of truth, which matches how it's used.
2. **Nodes and clusters.** **Accepted (D084)**, with the lines drawn from the master to every other node; changed to a line between every pair (D090). Recommendation was: an Elasticsearch node joins a cluster by the same diamond link as SQL (D031). Every node has the default roles (master-eligible and data); dedicated master or data nodes come later. One node is the **elected master**, shown with a badge.
3. **Master election.** **Accepted (D085).** Recommendation, refined with the research:
   - **Voting configuration, as real:** the master-eligible nodes that vote, always an odd number. With an even number of nodes, one is left out (shown as "not voting"). When a node leaves, the configuration shrinks, but never below 3 (`cluster.auto_shrink_voting_configuration`).
   - **Election:** when the master is gone, the remaining nodes elect a new one if they hold **more than half of the voting configuration**. The election itself takes well under a second.
   - **Detection depends on how the node died, as real:** killing the Elasticsearch process closes its connections, so the others notice **at once**; killing its VM leaves them waiting on timeouts, so it's noticed after **3 failed checks of 10 s, about 30 s** (like the load balancer's health checks, which already run in real time).
   - **No master** (not enough votes): indexing is rejected (`cluster.no_master_block = write`), searches still answer from the last known state. No split brain, ever.
   - **The 2-node trap falls out of the rules:** with 2 nodes only one votes; losing the other is fine, losing the voter leaves no master. 3 nodes survive one loss, not two.
4. **Shards.** **Accepted (D086).** **Owner's input (2026-12-18): a website has several indices**, not one (for example `products`, `orders`, `users`). Recommendation for the rest:
   - **Which indices:** a website that needs search gets **2 or 3 indices**, drawn at random from common names (`products`, `orders`, `users`, `articles`, `reviews`, `comments`, `listings`), prefixed with its name so websites sharing a cluster don't collide: `pixelcart-products`. Each search or indexed write targets one of them at random.
   - **Shards:** each index has **1 primary shard and 1 replica**, the real defaults. The number of replicas can be changed per index in the cluster's card (0, 1, 2...); the number of primary shards stays 1 at first (in reality it's fixed at creation and changing it means a reindex, a later topic).
   - **Placement by the master, as real:** a replica is never on the node holding its primary, and shards are spread so each node holds about the same number of copies. A new node joining makes the master move some copies onto it (rebalancing).
   - **Created on first use,** like the SQL databases (D052): an index appears on the cluster when the app first indexes or searches it.
   - **Shown in the details, not on the diagram** (owner's input, 2026-12-18): a node's card lists the shard copies it holds, each with the index name and **P** or **R** (for example `pixelcart-products P`). The standard view stays as it is. A missing replica (nowhere to put it, like a single node) is listed as **unassigned** in the cluster card.
   - **Health per index** (green, yellow, red), the cluster's health being the worst; shown on the master's node and in the card.
   - **Size:** each indexed write grows the index, in data time like the SQL databases (D057), so copying a shard to a new node takes longer as it grows (topic 5).
5. **Node loss and recovery.** **Accepted (D087).** Recommendation, as real:
   - **Promotion at once:** when the master removes a dead node (D085 timing), every primary it held is replaced by promoting an in-sync replica elsewhere. Those indices turn **yellow**: all data still there, one copy short.
   - **Delayed allocation, 1 min** (`index.unassigned.node_left.delayed_timeout`): the missing replicas wait, in case the node comes back. If it's back within the minute (a restart), its copies are reused and only catch up on the writes they missed: quick.
   - **After the minute, rebuild elsewhere:** the master picks another node, and the new replica copies the **whole shard over the network**, taking time that grows with the index size (D086). It's shown as **initializing** in the card; the index turns green when it's done. If no node can take it (the replica would sit beside its primary), it stays **unassigned** and the index stays yellow.
   - **Red:** an index whose primary is lost with no in-sync replica left is **red**: its searches and indexed writes fail. If the node comes back, its copy on disk becomes primary again; if the node is deleted, that data is gone: the index is recreated empty (the app's database still has the rows, so a later reindex topic could rebuild it).
   - **Master node dying:** election first (D085), then the same steps run under the new master.
6. **Packets.** **Accepted (D088).** How it really works: the app can send any request to **any node** (the coordinating node; clients usually round-robin over all nodes). For a write, that node forwards it to the **primary of the shard that holds the document**, and the primary forwards it to its replicas in parallel and waits. So every write of one shard goes through that shard's primary, but with several indices (and later several shards) the primaries are **spread across nodes**, so writes are spread too, unlike a SQL cluster where every write hits one primary node. A search goes to one copy (primary or replica) of each shard it needs, picked by adaptive replica selection, and the coordinating node merges the answers. Recommendation:
   - **The app is wired to Elasticsearch nodes** like to SQL, and spreads its requests round robin over the nodes it's wired to (the receiving node is the coordinating node).
   - **Hops inside the cluster are drawn as straight node-to-node packets,** like the SQL replication packets (D079), without needing a wire between every pair of nodes; a hop is skipped when the receiving node already holds the right copy.
   - **Indexing:** app → receiving node → the index's primary → its in-sync replicas in parallel; the app's request is answered only once every replica has it (synchronous, unlike D079), so a slow or distant replica slows indexing.
   - **Search:** app → receiving node → one copy of the index (1 shard for now, so one copy and no merge), preferring the receiving node's own copy, otherwise the least busy copy (a simple stand-in for adaptive replica selection).
   - **Rebuilding a replica** (D087) shows as a stream of packets from the primary to the new copy while it's initializing.
   - Capped like the replication packets (D080), so dots stay apart.

Later: dedicated master nodes, disk watermarks (flood stage makes indices read-only), oversharding, the 6.x `minimum_master_nodes` split brain as a historical scenario, logs (ELK) as a second use.

### I-057: Other components

Status: Proposed
CDN (hit ratio, purge stampede), WAF/rate limiter, workers + queue (RabbitMQ-like), Kafka (partitions, ISR, `acks`, `min.insync.replicas`, KRaft quorum, consumer lag), object storage, a Kubernetes-like orchestrator.

### I-058: Shared consensus models

Status: Proposed
| Component | Model |
|---|---|
| etcd, Kafka KRaft, ES 7+ | Raft-like majority, terms, election timeout |
| Redis Sentinel | Quorum for ODOWN, then a majority for the failover leader |
| Redis Cluster | Majority of primaries authorizes promotion |
| Postgres + Patroni-like | Leader lock in a DCS with a TTL |

---

### I-110: App servers belong to a website (owner topic, 2026-12-06)

Status: **Accepted (D021)**: option C, with the load balancer routing by Host.
Today every app server is the same generic box that serves any website's traffic. In reality each server runs a given application. Options:

- **A. Deploy a website on the server.** Each app server runs one website's app, chosen in its card (a new server defaults to the website whose traffic first reaches it, or asks). A request for another website fails at that server (like a 404 for an unknown host). A shared load balancer routes by Host header: it sends a request only to backends running that website (like nginx `server_name` or ALB host rules / one target group per site).
- **B. Derived from wiring, nothing to set.** A server belongs to whichever websites' traffic can reach it. Simple, but servers aren't really different.
- **C. One app type per website in the palette.** Placing a website adds a matching "app" tile (e.g. "metroleaf.app server"). Clear, but the palette grows with every website.

LLM recommendation: A. It matches real deployments, makes misrouting a real failure mode, and keeps shared load balancers meaningful.

### I-111: Several Postgres clusters (owner topic, 2026-12-06)

Status: **Accepted (D022)**: option A, cluster name on each node.
Today all Postgres nodes form one global cluster: one primary in the whole world, one failover timer. Each cluster should be independent (its own primary, replicas and failover). How is membership defined? Options:

- **A. Cluster name on each node** (like Patroni's `scope`). Set in the Postgres card; nodes with the same name form a cluster. A new node joins the cluster of the app it's wired from, or starts a new one. No extra wires.
- **B. Replication wires.** Wire a replica to its primary (streaming replication, `primary_conninfo`). A cluster is a primary plus the replicas wired to it. Very visual, but on failover the wires must re-point automatically to the new primary, which is odd for wires the player drew.
- **C. Cluster box on the diagram.** A group frame that contains its members (drag a Postgres into the box to join). The most readable, more UI work.

Also to settle: an app server wired to members of two clusters (today it would pick any primary). Probably refuse it, or treat each cluster as a different database.
LLM recommendation: A for the model (realistic, simple), possibly shown as C later.

### I-112: How Postgres is deployed, and how each setup could play (owner topic, 2026-12-06)

Status: Proposed. Reference catalog, to pick from over time. Nothing here is decided.
The owner asked for every common way Postgres is run, so the model chosen now doesn't block any of them later. The real-world facts behind it are in [research/postgres.md](research/postgres.md).

**Three separate concerns.** Real setups mix and match three independent layers. Keeping them separate in the model is what keeps every setup below possible:

1. **Replication topology:** who streams WAL from whom (primary → standbys, cascades, delays, logical subscriptions).
2. **Failover and leader election:** who decides which node is primary (nobody/manual, Patroni + etcd/Consul, repmgr, pg_auto_failover monitor, a cloud provider).
3. **Client access:** how apps find the primary and the replicas, and how connections are limited (direct, DNS/VIP, HAProxy rw/ro ports, PgBouncer pooling, Pgpool-II, cloud writer/reader endpoints).

**Catalog.** For each setup: how it really works, and a gameplay angle.

| #   | Setup                                 | How it works                                                                                                                                                             | Gameplay angle                                                                                                                                                                                                                                |
| --- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Standalone**                        | One server, no replica.                                                                                                                                                  | Starting point. Node dies, all writes and reads fail until repaired. Data loss if the disk dies and there's no backup (see 13).                                                                                                               |
| 2   | **Hot standby for HA only**           | Streaming replica that apps don't query (`hot_standby` on, but no traffic sent). Promoted on failure.                                                                    | The replica costs money and serves nothing until the day it saves you. Teaches "redundancy isn't capacity".                                                                                                                                   |
| 3   | **Read replicas**                     | Apps send reads to standbys, writes to the primary (read/write split in the app, a proxy, or separate endpoints). Async: replicas lag.                                   | Scale reads. **Replication lag** becomes visible: stale reads, a "read your own write" bug incident, lag growing under write load.                                                                                                            |
| 4   | **Manual failover**                   | Replica exists, but a human runs `pg_ctl promote` and repoints the app.                                                                                                  | Early game: the player clicks "Promote" during an incident. Downtime = their reaction time.                                                                                                                                                   |
| 5   | **Automatic failover (Patroni-like)** | Each node runs an agent; a leader lock with a TTL lives in a DCS (etcd, Consul, ZooKeeper). Lock expires → a replica takes it and promotes; others follow it.            | Unlock or build it: needs an **etcd cluster** (3 nodes, quorum). Lose etcd quorum → no failover (Patroni demotes to avoid split-brain). Ties to I-058/I-066. Today's 5 s election timeout is a simplified version.                            |
| 6   | **Synchronous replication**           | `synchronous_commit` + `synchronous_standby_names`; a commit waits for a sync standby. Quorum form: `ANY 1 (a, b)`.                                                      | Trade-off knob per cluster: no data loss on failover, but **higher write latency**, and **writes block** if the only sync standby is down (unless quorum with spares).                                                                        |
| 7   | **Cascading replication**             | A replica streams from another replica (`primary_conninfo` → a standby).                                                                                                 | Offload the primary's WAL senders, cross-region chains. Lag adds up along the chain.                                                                                                                                                          |
| 8   | **Delayed replica**                   | `recovery_min_apply_delay = 1h`.                                                                                                                                         | Insurance against human error: an incident "someone ran DROP TABLE" is recoverable from it. Useless for failover.                                                                                                                             |
| 9   | **Connection pooling (PgBouncer)**    | Pooler in front of Postgres; transaction pooling multiplexes many client connections on few server ones.                                                                 | `max_connections` (default 100) becomes a real limit: adding app servers eventually triggers "too many connections". PgBouncer fixes it; it's also a SPOF unless doubled. Pool saturation = queueing latency.                                 |
| 10  | **HA endpoint / proxy**               | HAProxy checks Patroni's REST API (`/primary`, `/replica`) and exposes a rw port and a ro port; or a VIP (keepalived, vip-manager); or DNS (Consul).                     | Replaces today's "the app knows the primary instantly". Without it, after a failover the app keeps writing to the dead primary. **Discovery delay** (DNS TTL, health check interval) becomes visible, like the load balancer's health checks. |
| 11  | **Read/write splitting proxy**        | Pgpool-II, pgcat, PgDog: one endpoint, the proxy routes SELECTs to replicas.                                                                                             | Convenience upgrade vs app-level splitting; can send a read to a lagging replica.                                                                                                                                                             |
| 12  | **Managed Postgres**                  | RDS Multi-AZ (standby not readable, ~60 s failover, writer/reader endpoints), RDS read replicas, Aurora (shared storage, up to 15 readers, fast failover), Cloud SQL HA. | Late game "buy instead of build": one node that hides the cluster, costs more, fewer knobs, fewer incidents.                                                                                                                                  |
| 13  | **Backups and PITR**                  | Base backups + continuous WAL archiving to object storage (pgBackRest, WAL-G, Barman). Restore to a point in time; also used to bootstrap replicas.                      | Data-loss incidents (disk dies, bad migration) are survivable only with backups. Restore takes time proportional to size. A backup that was never tested may fail.                                                                            |
| 14  | **Logical replication / CDC**         | Publications/subscriptions per table; or Debezium reading the WAL into Kafka, then Elasticsearch or a warehouse.                                                         | A different kind of link (row changes, not WAL): feeds search (Elasticsearch, already a planned component) or analytics. Zero-downtime major-version upgrades.                                                                                |
| 15  | **Multi-region / DR**                 | Cross-region async replica (often cascading), promoted manually when a region fails.                                                                                     | Region outage incidents. Latency between regions. RPO/RTO as score.                                                                                                                                                                           |
| 16  | **Sharding**                          | Citus (coordinator + workers) or app-level sharding by tenant.                                                                                                           | Very late game: one cluster can't take the write load anymore.                                                                                                                                                                                |
| 17  | **Multi-master**                      | BDR/pgEdge: several writable nodes, conflict resolution.                                                                                                                 | Rare in practice; probably out of scope, or an "exotic" late unlock.                                                                                                                                                                          |

**What the model chosen now must allow.**

- A **cluster entity** with its own settings (name, sync mode, failover manager, later: backups). Membership can come from links (I-113), but the cluster still exists as an object, so cluster-level settings have a home.
- **Per-node settings** in Patroni terms: `nofailover` (never promote, e.g. delayed or DR replicas), `noloadbalance` (don't send reads, i.e. HA-only), `replicatefrom` (cascading), `recovery_min_apply_delay`, sync priority. Read replica vs HA-only is a node setting or a client-routing choice, not a different component.
- **Client access as its own layer.** Today the app wires straight to every member and "knows the primary". Later an endpoint or pooler can sit between app and cluster (HAProxy, PgBouncer, managed endpoint) without changing how clusters work. The current direct wiring stays the simple early-game case.
- **Several link kinds:** physical replication now; logical replication / CDC later, with another port shape (D023's protocol-per-port rule already fits this).
- **Pluggable failover:** manual promote, automatic with a timeout (today), automatic with a DCS quorum (etcd), managed.

**Owner direction (2026-12-06):** failover starts **manual**: the player promotes a replica during an incident (#4). Automatic failover (Patroni-like, #5) comes later as an upgrade. Applied to the sandbox in D031.

**Owner direction (2026-12-06):** by default apps send **reads to the primary too**. Reading from replicas (#3) needs an app change and is a conscious choice, to handle with the different Postgres setups. Applied in D046.

**Possible progression** (to discuss, not decided): standalone → hot standby + manual promote → automatic failover → read replicas and lag → PgBouncer when connections run out → HA endpoint → sync/quorum replication → backups/PITR → cascading and multi-region → logical replication into search → managed or sharded at scale.

### I-113: Link Postgres nodes to form a cluster, with a hover port (owner idea, 2026-12-06)

Status: Accepted (D031), option A, with manual failover.
**Owner's idea:** a Postgres node gets an extra connection point, at the top or bottom, shown only when hovering the node (because replication is optional). Dragging it onto another Postgres links them: they now form a cluster.

**How it fits the catalog (I-112).** The open question is what a link _means_. Two options:

- **A. A link means "same cluster" (membership).** Links are undirected bonds. Who streams from whom isn't drawn by the player: it follows the current primary, like Patroni does (on failover, the other replicas re-point to the new leader). The UI can still show the live direction by animating WAL flow from the primary along the links. Cascading (7) and delayed (8) replicas become node settings (`replicatefrom`, delay), as in Patroni. No wire ever needs to re-point by itself.
- **B. A link means "streams from" (replication edge).** Links are directed: upstream → downstream, like `primary_conninfo`. Cascading is drawn directly. But on failover the drawn wires no longer match reality and must be re-pointed automatically (the issue raised in I-111 option B).

LLM recommendation: **A**. Simple to draw, matches how Patroni-managed clusters behave, never rewires itself, and leaves cascading, delays and sync settings to the node/cluster settings that I-112 needs anyway.

**Details to settle if accepted:**

- Port shape and place: a new shape for replication (e.g. a diamond) at the top and bottom, visible on hover and while dragging a replication link (like D025's halos).
- Linking two nodes of different clusters: merge clusters? The dragged node joins the target's cluster as a replica (its own data is replaced, like re-cloning with `pg_basebackup`), which is realistic.
- Unlinking: deleting a link splits the cluster; the side without the primary has no primary (a new standalone cluster after promotion, or it stays a broken replica until promoted).
- Cluster name: kept as a label on the cluster (default from the first node), editable in the card, but no longer what defines membership.
- Should replication links carry visible WAL packets, so replication lag can be seen later (I-112 #3)?

## Simulation

### I-060: Determinism

Status: Accepted (D012)
A seeded RNG. No `Math.random()` or `Date.now()` in the engine. The same seed plus the same actions gives the same result, which enables replays and reproducible tests.

### I-061: Fixed timestep

Status: Accepted (D012), with a 1/60 s tick instead of 1 s
1 tick = 1 simulated second. Game speed changes the number of ticks per real second.

### I-062: Flow-based traffic

Status: Proposed
Simulate request _rates_ per tick, not individual requests:

1. Generate a rate per request type.
2. Route it through the graph (LB splits, cache hit ratio, read/write split).
3. Each node computes utilization, latency (`base / (1 - util)`) and errors above capacity.
4. Aggregate end to end.

Packets on wires are cosmetic samples drawn by the UI.

### I-136: Capacity and load, the pressure that makes the game a game (owner topic, 2026-12-19)

Status: Proposed. The owner picked it as the next topic to decide, one question at a time. Builds on I-053, I-062, I-114, I-118 (sizes), I-134. Unblocks money (a cloud bill only means something when capacity costs), incidents and SLOs.
**Why:** today nothing saturates (SIMULATION.md, known simplifications), so the best answer is always "add more" and scaling solves nothing. With capacity, traffic growth creates the problem and the player's architecture is the answer (I-031, "problem before solution").

Questions for the owner, in order (LLM recommendation for each; numbers to verify into `docs/research/` before modeling):

1. ~~**What limits a component.**~~ → **Accepted (D098):** option A, the VM's CPU, and its memory too (D104). A ceiling per component on top of it later (I-139).
   - **A. The VM:** each VM has a size (vCPU, RAM), and every component on it draws from the same CPU. Sharing a VM (D034) becomes a real trade-off: cheaper, but the noisy neighbor is your own Postgres. Matches reality, and gives I-118's sizes their meaning.
   - **B. The component itself:** each component has its own fixed capacity; VMs stay shared fate only. Simpler, but VM placement only matters for failures.
   - LLM recommendation: A, starting with CPU only (RAM, disk and connections later, one at a time).
2. ~~**What happens when a component is full.**~~ → **Accepted (D099):** queues, then timeouts, each kind in its own real way. Realistic: requests **queue**, latency grows, then they **time out** and fail, and each kind overloads in its own real way: an app server's worker pool queues then the LB answers 502/504, Postgres slows down past a few active queries per core (research/postgres.md), Redis is single-threaded so its latency climbs for everyone, Elasticsearch rejects with HTTP 429 when its search thread pool queue is full _(unverified)_. The alternative is a hard cap where excess fails at once (simpler, less realistic, no visible "getting slow" phase). LLM recommendation: queues and timeouts.
3. ~~**Cost per request.**~~ → **Accepted (D100):** a CPU cost per request type per component, real orders of magnitude. Not every request costs the same: an LB hop is nearly free, a Redis hit is cheap, a write costs more than a read, a search costs more still, and a cache miss costs the app twice. LLM recommendation: a CPU cost per request type per component, real orders of magnitude.
4. ~~**Latency as a number the player sees.**~~ → **Accepted (D101):** two clocks, real latency in ms, the animation a slowed-down view. Where it's shown is question 5. Today a hop takes 0.45 s to animate, which isn't real network time. Proposal: the animation stays a slowed-down view; the reported latency is queue wait + service time in milliseconds, shown per website (p50, p95) and per node. LLM recommendation: yes, keep both clocks apart.
5. **How load shows on the diagram.** ~~A CPU bar on each node and VM, latency in the website card and status bar~~ → **Accepted (D102):** details in a usage tab of each card (website: throughput and latency graph; VM: total bar in the infrastructure view, breakdown in its card), and the diagram shows a clue only when something is wrong. Still open:
   - ~~**Requests waiting** in front of a full node: later (owner, 2026-12-19).~~ → **Accepted (D134):** a gauge at the component's input, flashing red when it refuses.
   - ~~**The clue, and a starved component**~~ → **Accepted (D152)**: options A (wanted vs got in the CPU graph) and C (a "CPU pressure" notice); "throttled" stays for a cgroup limit. Original proposal (owner question, 2026-12-19: if the VM is full, the app is starved, not at its own limit, so its percentage alone misleads). Facts in [research/linux-cpu.md](research/linux-cpu.md): on a plain VM a process has no cap; when the VM is full every process on it gets less than it wants and slows down, while its own CPU % can look moderate. A process is capped only when it's single-threaded (I-139) or under a cgroup limit (containers, Kubernetes, I-118), where it's throttled even if the VM has room. With D098 alone, only the first case exists. Proposal:
     - Each component tracks what it **wanted** and what it **got**. Its usage tab shows its CPU in cores (`0.8 / 2 vCPU`, like `top`'s per-core %), with the unmet part hatched: "wanted 1.4, got 0.8".
     - **VM full:** ~~the clue is on the VM box in the infrastructure view (its bar turns amber, then red)~~ → **Accepted (D103)**, with CPU and memory as two bars on one line at the top of the box. **Rejected** by the owner (2026-12-19): no warning in the logical view; the clue is on the VM box only. ~~In the logical view, an amber "CPU starved" mark on each component that isn't getting what it wants, naming the cause ("vm-1 is full"). The symptom is where the player looks, and it points to the cause, as an engineer goes from a slow app to the host's load average.~~
     - **CPU pressure in the logical view (owner request, 2026-12-20): Accepted (D166), option B.** the owner reopened the earlier rejection and asked for "some icon or some way of representing the contention" on starved components in the logical view. Five options, each shown only while the component is under pressure (D152's definition): **A** a dot at the top right with the share it gets ("36%"), amber then red past half missing; **B** a thin bar under the box, solid for what it gets and hatched for what it misses, like its CPU graph; **C** a hatched outline, no number; **D** a tag above naming the full VM and who shares it ("app-1 full · +App 2"); **E** requests going into it crawl and turn amber, no extra mark. The owner chose B.
     - **Component at its own cap** (later, with I-139 or Kubernetes limits): a different mark, "at its CPU limit" or "throttled", since the fix is different (scale out or raise the limit, not move it).
6. **Scale.** Real app servers handle hundreds of requests per second per core _(unverified)_, and today 2,000 users ≈ 20 req/s, so with real costs the starter world never saturates. Either users go much higher (with packets standing for several requests, D008), or capacities are scaled down (unrealistic). LLM recommendation: real costs and bigger user counts.
7. **What the player can do about it** in the sandbox: scale out (more app servers behind the LB), scale up (a bigger VM, free for now, costed with money later), spread components across VMs, add a cache. Read replicas stay a later, deliberate setup (D046).
8. ~~**Engine model**~~ → **Accepted (D130):** a queue per component, the VM's CPU shared fairly; 30 s per component, timed-out requests still processed (D131). (affects scale and what the player sees): keep one request per packet with a queue at each node, so latency emerges by itself, and weight packets when rates get high; or switch to I-062's flow model (rates and a `base / (1 - util)` latency formula, packets cosmetic). LLM recommendation: queues per request now, since the engine already moves requests one by one.

Later, not in this topic: timeouts with client retries (retry storms), autoscaling, connection limits (I-114), app server technologies (I-134), traffic curves (I-014).

### I-139: Each component has its own ceiling, and gets slower as it gets busier (owner idea, 2026-12-19)

Status: Proposed, for later (after D098's VM capacity). The owner's direction: on top of the VM's limit, a component has an upper limit of its own, and the more requests it handles the slower the whole thing gets, like a curve that flattens.
**What's real here** (to verify and write into `docs/research/` before modeling):

- **Throughput flattens, then can drop.** The Universal Scalability Law (Neil Gunther) models it: throughput `X(N) = λN / (1 + σ(N−1) + κN(N−1))` for N concurrent requests, where σ is contention (waiting on a shared lock or resource, which flattens the curve, like Amdahl's law) and κ is coherency (keeping copies in sync, which makes the curve go **down** past a peak). So the shape is often worse than logarithmic: past the peak, more load means less work done. Postgres is the textbook case: throughput peaks at a few active connections per core, then falls (research/postgres.md).
- **Some ceilings don't move with the VM:** Redis runs commands on one thread, so it tops out near one core whatever the VM size _(unverified: I/O threads since Redis 6 help only network I/O)_; a Node.js process is one event loop; PgBouncer is single-threaded (research/postgres.md). A bigger VM doesn't help them; more instances (sharding, more processes) do.
- **Latency rises before throughput stops:** queueing makes latency climb steeply as utilization nears 100% (about `1 / (1 − utilization)`), which is the "slower and slower" the player feels.

**How it could play:** scaling up stops paying off at some point and the player has to scale out, which is the real lesson. Each component gets its curve (σ, κ, single-threaded or not) from its real behavior; the VM's CPU (D098) stays the outer limit.

### I-063: Graph model

Status: Proposed
Nodes (type, config, state, ports), directed edges between compatible ports, and clusters (a group of nodes with shared state: leader, term, shard map), which can be shown as one expandable node.

### I-064: Incidents only change state

Status: Proposed
An incident changes node state. Consequences on traffic emerge from component logic.

### I-065: Network partitions

Status: Proposed
A connectivity matrix between nodes or AZs. Cluster logic checks reachability when counting quorum.

### I-066: Consensus primitives module

Status: Proposed
Shared building blocks: failure detection, quorum check, Raft-like election with a randomized timeout, replication offset and lag, data loss on failover, and split-brain when config allows it.

### I-067: Metrics

Status: Proposed
Every node exposes metrics every tick, with a history ring buffer. The engine computes everything, and the UI shows only what observability unlocks allow.

### I-068: Performance target

Status: Proposed
200+ nodes at 4x without jank. Move the engine to a Web Worker when needed.

### I-069: Scenario tests

Status: Proposed
Build a topology, run with a fixed seed, inject an incident, and assert the outcome (for example "a 2-node ES loses its master when one node dies").

---

## Tech and workflow

### I-080: Libraries

Status: Partially accepted. React Flow → D010; Vite, Vitest, ESLint + Prettier, npm → D011; no state library → D013.
Vite, ~~React Flow (`@xyflow/react`)~~, Zustand, uPlot or Recharts, Vitest, ESLint + Prettier, pnpm.

### I-081: Repo layout

Status: Implemented in the first iteration (D014), see ARCHITECTURE.md. Open to review.
`src/sim/` (pure engine: engine, traffic, consensus, incidents, economy, components), `src/game/` (store, bridge, save), `src/ui/` (React). A lint rule blocks `src/sim` from importing the UI.

### I-082: Command and snapshot data flow

Status: Partially implemented: the UI sends commands, the engine notifies changes (D013). Replay isn't built.
The UI sends commands. The engine applies them at the next tick and publishes snapshots. Command log + seed = replay.

### I-083: Saves and hosting

Status: Saves **accepted (D028)**: versioned JSON in localStorage, plus clipboard and file. Hosting **accepted (D209)**: GitHub Pages, deployed by hand.
Versioned JSON saves in localStorage or IndexedDB, with migrations. Static hosting (GitHub Pages or Netlify), no backend.

### I-084: Development rules

Status: Proposed
Small vertical slices with the game always runnable. Tests for every component and failover behavior. TypeScript strict mode with no `any`. No new dependency without a decision.

---

## Roadmap

### I-090: Milestone plan

Status: Proposed

- **M1:** headless engine (scaffold, RNG, ticks, graph, flow traffic, DNS → server → Postgres, first scenario test).
- **M2:** playable canvas prototype plus LB.
- **M3:** economy, traffic growth, incidents v1, first unlocks, saves.
- **M4:** consensus, partitions, Postgres replicas, Redis Sentinel.
- **M5:** CDN, queues, ES, observability tiers, automation.
- **M6:** Kafka, Redis Cluster, multi-AZ, tutorial, polish.

---

## Later

### I-114: Database connections as a resource, PgBouncer as the cheap fix (owner idea, 2026-12-06)

Status: Proposed. Builds on I-112 #9. Facts in [research/postgres.md](research/postgres.md) ("Why a pooler instead of just raising `max_connections`").
**Owner's idea:** Postgres has a connection limit; a PgBouncer proxy costs less than scaling up the Postgres server.

How it could play, matching reality:

- Each app server opens a **pool** of connections to each Postgres it uses (e.g. 20). The Postgres node shows `used / max_connections` (default 100). Over the limit: new connections fail with `too many clients already`, so adding app servers eventually breaks the database.
- **Raising `max_connections`** is possible (self-hosted) but realistic costs apply: it needs a restart (short downtime), uses RAM, and past the server's sweet spot (a few active queries per core) throughput drops and latency rises. Scaling the server up (more cores/RAM) costs more.
- **PgBouncer** (a new component between apps and Postgres): many client connections share few server connections. Cheap. Downsides to model: an extra hop, a single point of failure unless doubled, and a pool that can queue when saturated.
- Bonus tie-in with manual failover (I-112 owner direction): PgBouncer's `PAUSE`/`RESUME` lets the player do a planned switchover with queued requests instead of failed ones, and it is the one place to repoint after a failover.

Needs a capacity model first (connections and queries in flight), which the sim doesn't have yet (SIMULATION.md "Known simplifications").

### I-117: Port shapes by family, not by protocol (owner idea, 2026-12-06)

Status: **Accepted (D032)** for HTTP (circle) and data stores (square, color per component). Was numbered I-115 by mistake, a number already taken.
**Owner's idea:** there won't be a shape for every protocol, so shapes should be reused by family: for example a square for data stores (Postgres and Redis share it), another shape for message queues, the diamond for replication (D031), the circle for HTTP.

Still proposed:

- The next families: message queue (triangle?), search (Elasticsearch: a data store, or its own family?).

### I-116: Split-brain when a former primary comes back (owner interest, 2026-12-06)

Status: Proposed. Later; D031 makes a repaired primary come back as a replica for now.
In real life, a former primary restarted without `standby.signal` comes back as a **second primary**. Apps with a multi-host connection string connect to the first host in their list that accepts writes, so different apps can write to different primaries and the data diverges. Real defenses: fencing/STONITH, Patroni's DCS leader lock (a primary that loses the lock demotes itself), and rebuilding the old primary with `pg_rewind`. Gameplay: an incident where the player must demote/rewind the old node, and later a reason to buy automatic failover with a DCS.

### I-118: VMs as a hosting layer, Kubernetes as an abstraction over them (owner idea, 2026-12-06)

Status: **Accepted (D033 to D039)**, first version implemented, for VMs shown in two views (option C below), shared from the start, a host picker when placing a component, with creation and wiring in the logical view and actions and moves in the infrastructure view. Everything else here is still proposed.
**Owner's idea:** add Kubernetes as an abstraction over VMs. That needs VMs first: components are assigned to VMs, and VMs have events of their own.

**Why it fits:** today every component is implicitly its own machine. A VM layer adds **shared fate** (one host dies, everything on it dies), which is the real lesson behind spreading replicas, anti-affinity and AZs. It also makes I-030's "Garage" era real (one VPS running app and DB) and gives I-053's sizes and I-041's noisy neighbor somewhere to live.

**Step 1: VMs.** Each component runs on a VM. Existing saves migrate with one VM per component (implementation choice, to review in D039).

- Ways to show it (to choose):
  - **A. VM boxes on the diagram:** a VM is a frame, and components are dropped inside it (React Flow parent nodes). Shared fate is visible at a glance; the diagram gets busier.
  - **B. A host field in the component card:** the diagram stays logical; a badge on each node names its VM. Light, but shared fate is hidden.
  - **C. Two views:** a logical view (today's diagram) and an infrastructure view (VMs and what runs on them), toggled. Also the natural home for Kubernetes nodes later.
- VM events (real behaviors, numbers to verify in a `research/vm.md`): hardware failure (all its components go down), scheduled retirement/maintenance with advance notice (AWS instance retirement, GCP live migration), spot/preemptible reclaim with a short notice (about 2 min on AWS, 30 s on GCP _(unverified)_), reboot needed for a kernel patch, disk full, OOM killer killing the biggest process, CPU steal from a noisy neighbor, later AZ outage (all VMs in one AZ).
- Sizes (vCPU, RAM) only matter with a capacity model, which the sim doesn't have yet (SIMULATION.md). VMs could come first with only shared fate and events, and capacity later.

**Step 2: Kubernetes.** A cluster is a set of VMs (nodes) plus a control plane. The player stops placing components on VMs and declares what they want: a Deployment with `replicas: 3`; the scheduler places pods on nodes.

- On the diagram, a Deployment is **one node** with a replica count (and a Service in front of it replaces the per-server wiring); the pods and nodes are in the infrastructure view. That's the abstraction: the player manages intent, not machines.
- Real behaviors worth modeling: a dead node goes `NotReady` after the node monitor grace period (40 s, maybe 50 s in recent versions _(unverified)_), and its pods are evicted only after the default 300 s `tolerationSeconds`, so a node loss means minutes of reduced capacity unless replicas are spread. Readiness probes gate traffic like LB health checks. `Pending` pods when no node has room (needs capacity), `OOMKilled` and `CrashLoopBackOff`, PodDisruptionBudgets during node drains, then HPA and cluster autoscaler as automation unlocks (fits "tech points for automations" in ROADMAP).
- The control plane is a failure domain too: etcd quorum (ties to I-058/I-066). With a managed cluster (EKS/GKE-like) the provider hides it.
- Stateful components (Postgres) on Kubernetes need StatefulSets, volumes and an operator (CloudNativePG-like): a late topic, or keep databases on VMs.

Open questions for the owner (one at a time):

1. ~~How VMs appear~~ → option C, two views (D033).
2. ~~Can components share a VM from the start?~~ → yes, and a single VM is encouraged early (D034).
3. ~~Where a new component goes~~ → a host picker when dropping it (D035). Details accepted (D036): the picker preselects the VM used last (so "one VM" stays a single click and is the path of least resistance) and lists "New VM" last; Escape cancels the placement. The host can also be changed later from the component's card, as a shortcut for a move in the infrastructure view.
4. ~~VM actions~~ → create, move by drag (instant, D037), kill/repair, delete only when empty, rename (D038). Reboot and resize later.
5. How "a single VM is encouraged" works before the economy exists (D007): only the default placement, or a cost later.
6. Does Kubernetes replace VMs in the late game, or live next to them (common in reality: stateless apps on Kubernetes, databases on VMs or managed)?
7. Which comes first: VMs, or the capacity model they eventually need?

### I-119: Player actions take time (owner direction, 2026-12-06)

Status: Proposed. The owner wants it later (D037); the details are to decide. **Repairs: Accepted (D095)**, 5 s of real time, not cancellable, a fill-bar button.
Today every other action is instant: moving a component to another VM (D037), promoting a replica. In reality they take time, and that time is what makes redundancy worth it. Things to decide:

- **Which actions take time** and roughly how long, matched to reality: a move is a stop, a setup and a start (seconds to minutes); repairing a dead VM is a reboot (a minute or two) or a replacement (several minutes); a Postgres promotion is seconds; a new replica needs a base backup first (depends on the data size). Real numbers go in `docs/research/` first.
- **What the component does meanwhile:** down (requests fail), or a visible "moving / repairing / cloning" state with a progress bar.
- **Shortcuts as progression:** live migration, faster repairs or auto-repair as unlocks or tech-point automations (ROADMAP).
- **Cancelling** an action in progress.
- **Moves and installs (owner request, 2026-12-20): Accepted (D155, D156):** the owner made the orders a progression: stop first by default, install first and start first as upgrades; a new component installs too. How the upgrades unlock, a VM failing mid-move, cancelling and a database's data stay open. The owner asked that a move not be instant: stop the app, a 5 s move, then its start on the new VM; and whether the 5 s should instead be a **setup/install time on the new VM**, also for a new component. Proposal: nothing travels in a real move, the new VM installs the software (pulls its image or package), so the 5 s becomes an **Installing** phase on the new VM, and a new component goes Installing, then Starting (D111). Two orders to choose from:
  - **A, stop first:** Stopping on the old VM (1 s, like D123), then Installing, then Starting on the new one. Down for all three. The owner's order.
  - **B, install first:** Installing on the new VM while the old copy keeps serving, then the old one stops and the new one starts. Down only for the stop and the start: how a careful operator migrates by hand.
  - The owner prefers **B** as more realistic (2026-12-20), and asked how to show the doubled component, since the logical view has one node. Options shown: (1) the node keeps serving with a "moving to app-3" strip and a countdown, and the new VM shows a dashed **ghost chip** "installing"; (2) a dashed ghost node behind it in the logical view too; (3) the logical view unchanged until the switch, the ghost only in the infrastructure view. After installing, the switch: the old copy stops, the node shows Starting (D111) on the new VM.
  - Either way, a later unlock could remove the downtime (start the new copy before stopping the old, like a rolling update).
  - Open: install time per software (game values, to research); whether an installing component holds memory or CPU on its new VM; a database's data doesn't come with it (a real migration copies it, I-128).

### I-120: A website wired to several load balancers spreads its traffic (owner idea, 2026-12-06)

Status: **Accepted (D040)**: option A. B, C and D are still proposed. Facts in [research/dns.md](research/dns.md) ("Several load balancers behind one domain"). Extends I-051.
**Owner's idea:** when a website is wired to a second load balancer, it should send requests to it too, like a domain with two A records.

Before D040 the website sent everything to its first wire (`website.ts`), so a second LB was ignored. Ways to make it match reality (to choose):

- **A. Simple round robin, no failure handling:** requests alternate between the wired targets. A dead LB still gets its share and those requests fail. Easy, but harsher than real browsers.
- **B. Round robin with client retry:** like A, but a request sent to a dead LB is retried on the other one after a connect delay (users see latency, not errors). Closest to browser behavior.
- **C. Sticky per client group + TTL:** users are split into groups that each stick to one LB for the TTL, so removing or killing an LB takes up to the TTL to drain. Most realistic, needs DNS TTL (I-051) first.
- **D. Active/passive VIP instead:** two LBs share one floating IP (keepalived); only one gets traffic, the standby takes over in seconds. A different component/feature, could come in addition to A–C.

LLM recommendation: B now (two LBs become real redundancy, with a visible cost when one dies), and C once DNS TTL exists.

### I-121: Showing DNS TTL on the diagram (owner question, 2026-12-06)

Status: **Accepted (D041)**: option A, with the drain and ramp-up. Built with D045 (TTL presets D044, outage D042, D043). Builds on I-051 and I-120 option C.
**Owner's question:** with a TTL, requests keep going to a removed target for a while. Is the deleted wire kept for the delay, or is the wire the DNS record, removed at once while packets still go to the target?

In reality, deleting a record changes only the authoritative zone. Resolvers that cached the answer keep handing out the old IP until their copy expires, and clients connect to that IP directly, so the old server keeps getting traffic (and keeps serving it, if it's alive). Options:

- **A. The wire is the DNS record; stale traffic is a ghost path.** Deleting the wire removes the record at once. A faded dashed "cached" line with a countdown stays while cached clients still send to the old target, and disappears after the TTL. Matches reality: the record is gone, the traffic isn't.
- **B. The wire stays in a "deleting" state** for the TTL, then disappears. Simpler to draw, but says the record still exists, which is wrong.
- **C. No visual, only behavior:** the wire disappears and packets keep flying to the old target along a straight line.

Behavior under any option (realistic either way):

- Users are split into resolver groups that refresh at staggered times, so a removed target's share **drains linearly over the TTL**. Deterministic: group `i` refreshes at offset `i × TTL / N`.
- **Symmetric for adding:** a new wire's share ramps up over the TTL instead of jumping, which is the same cache at work.
- Deleting the target **node** itself: cached clients still send to its IP and those requests fail (connection refused/timeout), until the TTL expires.
- The TTL is a website setting (common values 60 to 300 s); lowering it before a migration only helps once the old TTL has passed.

LLM recommendation: A, with the drain and ramp-up. It teaches the real lesson ("I deleted the record, why do I still get traffic?") and the dashed line makes it visible.

### I-122: TTL as a trade-off the player sets (owner question, 2026-12-06)

Status: **Accepted (D042, D043)** for the DNS provider outage incident as the counterweight, triggered by a player button in the sandbox. TTL presets accepted (D044). The rest (query cost, latency, clamping, where the TTL is set) is still proposed. Follows D041. Facts in [research/dns.md](research/dns.md) ("Why not always use a short TTL").
**Owner's question:** what's the benefit of a long TTL, why not always short?

For TTL to be a real choice, a short one must cost something. Candidates, matching reality:

- **DNS provider outage incident:** the authoritative DNS goes down; cached clients keep working for up to the TTL, so a long TTL rides it out and a short one makes the site vanish fast. The strongest counterweight ("it's always DNS").
- **Query cost:** once the economy exists, the DNS bill grows with users ÷ TTL.
- **Latency:** more cache misses add lookup time to new connections, once latency is modeled.
- **Minimum TTL clamping:** below a floor (e.g. 30 s), some groups ignore the TTL, so very short values don't deliver.

Later, a **DNS provider node** shared by several websites: one outage hits all of them (like Dyn in 2016), and a second provider wired in is the fix. D043 puts the outage button in the website's card for now.

**Outage duration vs TTL** (D043 fixes the duration, the value is open): the trade-off only shows if some TTL presets are shorter than the outage and some longer. For example a 5 min outage with presets 60 s, 300 s, 1 h: 60 s drops the site after about a minute, 300 s drops the groups progressively until the end, 1 h rides it out but makes every wire change slow. Real outages last from minutes to hours (Dyn 2016: several hours in waves _(unverified)_), so the game compresses them.

Where it's set: a TTL field in the website's card, with presets (60 s, 300 s, 1 h, 1 day). Default to choose.

### I-123: Speeding up simulated time for slow processes (owner direction, 2026-12-06)

Status: **Accepted (D045)**: option C, DNS TTL timers at 10×. Still proposed: compressing failover timers the same way later (owner's suggestion). Follows D044.
**Owner's direction:** the player shouldn't wait 15 real minutes for a 900 s TTL; simulated time must go faster. Today the speeds are pause/1×/2×/4× (`gameLoop.ts`, 60 ticks per simulated second), and packets take 0.45 s per hop.

Ways to do it (to choose):

- **A. Higher game speeds** (for example 10×, 30×, 60×): 900 s takes 15 s at 60×. Everything speeds up the same way, so timings stay consistent and realistic. At 60× a packet crosses a hop in under 10 ms and failure pulses would flash constantly, so at high speeds the diagram should switch to showing rates (wire thickness, counters) instead of individual packets. Engine cost: 3,600 ticks per real second, probably fine at today's scale _(to measure)_.
- **B. Skip ahead:** while something slow is in progress (TTL drain, outage), a "Skip to the end" / "+1 min" button runs the simulation fast without drawing, then resumes at normal speed. Precise, no blurred visuals, but the player doesn't watch the drain happen.
- **C. A compressed clock for slow processes only:** TTLs and outages run, for example, 10× faster than packets and health checks. No waiting at 1×, but timings become inconsistent (a 1 s health check vs a TTL running at 10×), which breaks realism.

LLM recommendation: A, with the rates view at high speeds, and B later as a convenience. C goes against "realism is a feature".

### I-124: Choosing a DNS provider, with different limits and costs (owner idea, 2026-12-06)

Status: Proposed. Later, needs the economy. Facts in [research/dns.md](research/dns.md).
**Owner's idea:** the player picks a DNS provider, and providers differ in limitations and cost.

Real differences worth modeling: price per query and per zone, minimum TTL allowed, health-checked failover records (and their check interval), routing features (weighted, latency, geo), anycast network size (outage risk, lookup latency), DDoS resilience, and using **two providers** at once as the fix for a provider outage (D042). Ties to I-122's shared DNS provider node.

### I-125: Each website's data lives in a Postgres cluster, and grows (owner idea, 2026-12-06)

Status: **Implemented (D052 to D060)** except Redis as a data store. **Accepted (D052)** for the core and question 1 (option A, on first connection), for both SQL engines (D051). Question 2 **accepted (D053)**: sharing allowed, with logical databases inside the server. Question 6 **settled (D054 to D056)**. Question 3 **accepted (D057, D058)**. Question 4 **accepted (D059)**. Question 5 **accepted (D060)**. Still proposed: does Redis as a data store (D051) hold data the same way? The core of a data topic split in four (I-125 to I-128). Facts in [research/postgres.md](research/postgres.md) ("Databases inside a cluster, and moving one").
**Owner's idea:** each app has data that lives in the database and grows over time. An app can't simply be wired to another Postgres: it fails, because its data isn't there.

How it matches reality: each website gets **its own database** (named after the website, like `CREATE DATABASE shop_xyz`) inside one Postgres cluster. Replication copies it to every replica of that cluster. Its **size grows with writes** (30% of requests today), shown in the cluster's card (for example `shop_xyz: 1.2 GB`). Wiring an app server to a cluster that doesn't hold its database: every request fails with `FATAL: database "shop_xyz" does not exist`.

Open questions, one at a time:

1. **Where is the database first created?**
   - **A. On first connection** (the app's migrations create it): the first cluster a website's app servers reach becomes its home. Simple and invisible, but the player can create it by accident on the wrong cluster.
   - **B. Explicitly by the player:** a "Create database" action in the cluster card, for a chosen website. Wires to a cluster without it fail until then. More realistic for an ops role, one more step.
   - **C. At website creation:** the website starts with a database on a cluster the player picks (like the VM host picker, D036).
2. **Several websites on one cluster:** allowed (realistic, and it's how small companies run). They share the cluster's capacity and fail together. Later, a reason to split them (I-128).
3. **Growth rate and unit:** **accepted (D057)**: a small start size, then 10× accelerated growth, with a random data-size and write-share multiplier per app. Numbers **accepted (D058)** as proposed:
   - **Start size:** 8 to 64 MB, times the data-size multiplier (a young app; real Postgres is already ~8 MB per empty database, _unverified_).
   - **Bytes per write:** 2 KB, times the data-size multiplier.
   - **Data-size multiplier:** ×0.25 to ×4, drawn on a log scale (so ×1 is the middle), shown in the website card ("small rows" / "large rows", or the number).
   - **Write-share multiplier:** ×0.33 to ×2 on the 30% base, so 10% writes (read-heavy, like a blog) to 60% (write-heavy, like an analytics collector), log scale. Websites from older saves get ×1 and ×1.
   - Example: 2,000 users, ×1 and ×1 → about 430 MB per real hour at 10×; a write-heavy, large-row app (×2, ×4) → about 3.4 GB per hour.
     Earlier notes: bytes per write (for example a few KB per write, so a busy website reaches GBs in a play session), with game-time scaled like D045 if real rates are too slow to feel. Rough numbers: 2,000 users ≈ 20 req/s, 30% writes = 6 writes/s; at ~2 KB per write that is ~43 MB per hour, so ~1 GB per day in real time, ~2.4 hours at 10× (D045). Options: **A.** realistic KB per write, real time (sizes barely move in a session); **B.** realistic KB per write, data time accelerated like DNS (10×, shown as such); **C.** a starting size per website (an app that already has years of data), plus realistic growth. LLM recommendation: C + B, so a website arrives with a believable size (hundreds of MB to a few GB) and visibly grows. _(2 KB per write is an assumption: a row plus index and WAL overhead, unverified.)_
4. **What size changes now vs later:** **accepted (D059)**: only a number for now. now, only a number in the card. Later: disk full (I-112), backup and restore time (I-126), cloning a new replica takes time proportional to size (I-119), migration time (I-128).
5. **Accepted (D060).** **A database in two clusters** (after a migration copy, or a split cluster): which one is the real one? Ties to I-128 and split-brain (I-116). This can already happen today: unlinking a node splits a cluster (D031), and linking a node joins it as a replica. What real Postgres/MySQL do, as an LLM proposal:
   - **Split:** each side keeps a full copy of every database as of the split (a replica holds everything, research "Databases inside a cluster"). The copies then grow apart. The website's app keeps its home cluster; the other copy is a stale leftover, shown in that cluster's card.
   - **Join:** a node linked into a cluster takes the cluster's data and loses its own (re-cloned like `pg_basebackup`, D031 already says so), so databases only on that node are gone.
   - LLM recommendation: both, as above. It costs little and keeps D052's "data is where it is" honest.
6. **How logical databases are shown, and what the player can do with them** (follows D053). "Where" **accepted (D054)**: a list in the cluster card, nothing on the node. System databases **accepted (D055)**: listed, greyed out. Actions: **none for now (D056)**; later ideas below:
   - **Where:** a list in the cluster's card (name, owning website, size), a small count or stack on the node itself, or both.
   - **System databases:** also list the real built-in ones, for flavor and realism (Postgres: `postgres`, `template0`, `template1`; MySQL: `mysql`, `information_schema`, `performance_schema`, `sys`)?
   - **Actions:** none at first (they appear on first connection, D052), then later drop (a data-loss incident by hand), dump, restore, migrate (I-126, I-128).
   - LLM recommendation: a list in the cluster card, system databases greyed out, no actions yet.

LLM recommendation: **A** to start (closest to how apps actually behave, nothing new to click), with the home cluster shown in the website card; B can come later as an "ops" upgrade.

### I-126: Losing a database without a backup (owner idea, 2026-12-06)

Status: Proposed. Later, needs I-125, and reputation or customers (I-010, I-013) to have a cost. Facts in [research/postgres.md](research/postgres.md) ("Backups and recovery").
**Owner's idea:** losing the data with no backup means unhappy customers.

How it could play: if every node of a cluster loses its disk (VM deleted, disk failure incident, a bad `DROP`), the databases on it are **gone**. Repaired nodes come back empty: the website fails with `database does not exist` and its data size restarts at zero. Backups (I-112 #13) are the fix: a scheduled backup to object storage, restore time proportional to size, and **RPO** = time since the last backup (or seconds with WAL archiving). "Replication is not a backup": a `DROP TABLE` incident hits replicas too, only a backup or a delayed replica saves it.

### I-127: Writes lost on failover because replication is async (owner idea, 2026-12-06)

Status: Proposed. Needs I-125 and replication lag (SIMULATION.md "Known simplifications"). Extends I-112 #6.
**Owner's idea:** replication has a small delay, so a failover loses a little data and makes some customers a little angry (reputation?).

How it matches reality: the primary's position is its **LSN**; each async replica trails it by its lag. On an unplanned failover, the writes between the promoted replica's LSN and the dead primary's are lost (and discarded again if the old primary rejoins, `pg_rewind`, research "Failover"). A planned switchover (Promote with the primary running, D031) loses nothing. Shown as "N writes lost" on the cluster and per website. Synchronous replication (I-112 #6) is the counter: zero loss, slower writes, and writes hang without a sync standby. The cost of lost writes (reputation, customers leaving, refunds) is decided with reputation (I-010).

### I-128: Migrating a database to another cluster (owner idea, 2026-12-06)

Status: Proposed. Later, needs I-125; the owner isn't sure how yet. Facts in [research/postgres.md](research/postgres.md) ("Databases inside a cluster, and moving one").
**Owner's idea:** a way to migrate data at some point.

Real ways, which could become a progression (cheap and painful first, smooth later):

- **Dump and restore:** the website's writes stop (or fail) for a time proportional to its size, then the player repoints the app. Always available.
- **Replica then promote:** already possible in the sandbox (link a new node, promote it, unlink the old ones, D031), but it moves the whole cluster and every database on it, not one website.
- **Logical replication:** a new link kind (I-112 #14) from one cluster to another for one database; initial copy, catch-up, then a short cutover. Near-zero downtime, an unlock.
- **Restore from backup** into a new cluster (I-126).

Open: is a migration an action with a progress bar (I-119), a link the player draws, or both? What happens to writes during the copy?

### I-129: Groups in the logical view, shown as a stack of replicas (owner idea, 2026-12-06)

Status: Proposed; point 1 Accepted (D063, view only), point 2 Accepted (D064, identical members only), point 3 Accepted (D065, wiring a group wires every member), point 4 Accepted (D066, stacked look), point 5 Accepted (D067, expand in place), point 6 creation Accepted (D068, drag onto an identical node or select and group), joining Accepted (D069, an unwired node adopts the group's wires), ungrouping and leaving Accepted (D070), point 7 Accepted (D071, editable name), point 8 Accepted (D072, infrastructure view unchanged), kinds Accepted (D073, any kind but websites and SQL nodes), nesting Rejected for now (D074, identical groups merge instead), expanded state saved (D075), SQL and Elasticsearch clusters as groups Accepted (D096, drag and drop within one cluster, partial clusters allowed). Ties to D010 ("collapsible cluster nodes" as a planned mitigation) and I-118 (Kubernetes).
**Owner's idea:** group related things together in the logical view to build abstractions. Three identical app servers become one group node with the same inputs and outputs; the stack shows there are several replicas. The player can look inside and ungroup.

Real-world counterparts: a load balancer **target group** / AWS Auto Scaling group, a Kubernetes **Deployment** (replicas behind one Service), an Nginx `upstream` block. They all say "these N instances are interchangeable".

**Proposal (to discuss point by point):**

1. **Accepted (D063).** **What a group is: a view abstraction first.** The group is stored in the save and in the UI, but the simulation doesn't know about it: members keep their own wires, VMs, state and failures. Grouping changes nothing in what happens, only in what is drawn. (Alternative B: the group is a real simulation object with a replica count, like an ASG; better kept for autoscaling or Kubernetes later, I-118, where "+1 replica" clones a member with its wires.)
2. **Accepted (D064).** **Who can be grouped: interchangeable members only.** Same component kind, same settings (for app servers: same website, D021), and the same wires in and out. The point is that the group's ports mean exactly what each member's ports mean. Grouping things that differ is refused, with the reason (e.g. "app-2 isn't wired to Redis"). _Later alternative (the owner wants to try something different later):_ allow members that differ, with a warning on the group such as "2/3 wired to Redis".
3. **Accepted (D065).** **Wiring a group wires every member.** Drawing a wire to or from the group node adds that wire to each member; deleting the group's wire removes it from all. This keeps rule 2 true over time. The group's wire is drawn once, with a "×3" label; its popup (D062) sums the members' rates.
4. **Accepted (D066).** **Look: a stack of offset cards.** The group node is the member card with 2 offset copies behind it (2 layers maximum, whatever the count), plus a **×N** badge. Health per member is shown as small dots (green up, red down), and the top card turns red only when every member is down; a partial outage tints one back layer red. Packets go to the group node; a failure pulse (D016) plays on the stack.
5. **Accepted (D067).** **Looking inside: expand in place.** A chevron (or double-click) opens the group into a dashed frame with its name, showing the real member nodes and their individual wires; collapse folds it back. The group's card lists members, each with its host VM and a Repair button (D018), so many actions don't need expanding.
6. **Accepted (D068 to D070).** **Creating and ungrouping.** _Creation (D068):_ select several nodes (shift-drag box or ctrl-click), then a **Group** button appears (and Ctrl+G); the owner added dragging a node onto an identical node. _Ungrouping and leaving (D070):_ The group card has **Ungroup**, which puts the members back where they were. A member can be dragged out of the expanded frame to leave the group; a matching node dropped into it joins (_Accepted, D069:_ a node with no wires adopts the group's wires; one with different wires is refused).
7. **Accepted (D071).** **Name:** editable label in the group's card, default from the content (`shop-xyz app`; the badge shows the count).
8. **Accepted (D072).** **Infrastructure view:** unchanged, members stay chips on their own VMs. Grouping three app servers that share one VM is allowed, and is exactly the hidden trap the infra view reveals (D039).

**Accepted (D096), with Elasticsearch too, created by drag and drop within one cluster instead of following it.** **Later: SQL clusters.** A Postgres or MySQL cluster (D031, D051) is already a natural group, so it can collapse with the same mechanism: the top card is the primary, the back layers are replicas, the replication lines are hidden while collapsed, the badge reads "1 primary + 2 replicas", and Promote stays in the card. Membership follows the cluster (linking adds a member) instead of rule 2, and the "primary down" state shows on the stack. Redis replicas and Sentinel later fit the same shape.

Open: _(answered by D073: any kind, same rules, except websites and SQL nodes)_ are groups only for app servers at first, or any component kind (load balancers, Redis)? _(answered by D074: no nesting for now; identical groups merge)_ Can groups nest (a group of groups, e.g. per region)? _(answered by D075: yes, it's saved)_ Should a group remember its expanded or collapsed state in the save?

### I-100: Misc

Status: Parked
A fake terminal for ops commands (`kubectl`-like), saving a topology as an IaC template, a chaos engineering mode, multi-region.

### I-146: VM size shown as text, with a button to change it (owner idea, 2026-12-19)

Status: **Accepted (D121)**, option A.

The VM card's size select becomes the current size as text ("2 vCPU · 4 GB") with a **Change size** button. The button opens one of:

- **A. Size cards:** a 2×2 grid of the four sizes, the current one marked; a click resizes at once (the VM reboots, D118).
- **B. List with fit check:** a list of the sizes, each with whether what runs on the VM fits in its memory (from the current resident memory), so a too-small size is flagged before an OOM. A click resizes.
- **C. Pick, then confirm:** a row of size buttons, then a summary of the change (2 → 4 vCPU, 4 → 8 GB) and what a resize does (stop, 10 s boot, starts), with Resize and Cancel. Guards against a misclick that reboots a VM.

### I-147: Show the OS boot in the VM graphs (owner question, 2026-12-19)

Status: **Accepted (D122)**, option A.

Today a booting VM has no usage: its graphs show a gap for the 10 s boot (D116, D120). A real boot does use the machine: the kernel, systemd and cloud-init keep a vCPU busy for most of it, and memory climbs to the OS baseline. Two real views exist: the cloud's own metrics (CloudWatch's CPUUtilization comes from the hypervisor) see the boot, while an agent on the VM (node_exporter, the CloudWatch agent) only reports once it has started, so its graphs have a gap.

- **A. Show the boot:** while booting, the VM uses about 1 vCPU for the OS (capped at its vCPUs), and its memory ramps from 0 to the OS's 256 MB with the boot's progress, like a component's start (D113). The graphs draw it; the bars in the Usage tab show it as "Linux". Nothing else changes: components only start once the boot ends.
- **B. Keep the gap:** like an agent-based monitoring view; the boot stays visible only as the gap and the Booting status.

Suggested: A, because it shows what a resize or reboot costs, and the 1 vCPU figure is _(unverified)_ and could go in `docs/research/resource-usage.md` once checked.

### I-148: How to balance the game: owner targets, a headless balance report, tuned numbers (owner question, 2026-12-19)

Status: **Proposed**; point 2, the balance report, is **Accepted (D125)**.

The owner noticed CPU looks low. Why: the per-request costs are realistic (app 10 ms, a SQL read 0.2 ms, D100), but traffic is small: 2,000 users send 20 requests/s (`requestsPerUserPerSecond` 0.01), so three app servers share 0.2 cores, about 3 to 5% of a 2 vCPU VM each, and Postgres uses a few thousandths of a core. A real server handles hundreds or thousands of requests per second.

Proposed split of the work:

1. **The owner sets the targets** (design, so it's the owner's call): for example, the starter scenario's VMs sit at 20 to 40% CPU; one app server on a 2 vCPU VM saturates around N users; a database becomes the bottleneck before the app tier at some point; how fast the player should feel pressure.
2. **An LLM builds a balance report:** a headless script (for example `npm run balance`) that runs scenarios with a fixed seed at several user counts and prints, per component and VM, CPU, memory, latency and failures. Deterministic, so every run is comparable, and it runs in seconds.
3. **An LLM tunes the numbers** to hit the targets and records them in a balance doc. The levers, each with a realism cost: more requests per user (or "one request in the game stands for N real ones"), higher costs per request, smaller VMs, or more users per website.
4. **The owner playtests** and adjusts the targets; the report is rerun after every change to the numbers.

Open question: which lever to use. Scaling traffic (more requests, same costs) keeps the per-request numbers real, which matters for realism (the owner is a DevOps engineer).

**What the industry does (searched 2026-12-19), and how it maps here:**

- **One master table of tuning values, checked against fixed test scenarios.** For a city builder, Robert Zubek's team kept every value in a master spreadsheet that fed models of several _test cities_ (small, large, specific building mixes); a change propagated to all of them at once, and values drifting too far were highlighted ([How to Tune a Simulation Game](https://gamedeveloper.com/design/how-to-tune-a-simulation-game)). Here: `SIM_CONFIG` is already the master table; the balance report runs a set of **reference infrastructures** (the starter, a minimal one, a large one, a database-heavy one) and flags each number outside its target range.
- **Targets and core ratios first, numbers second.** Balancing is tuning after the structure is set; keep a few core ratios in view ([DEV Community guide](https://dev.to/hiroshi_takamura_c851fe71/game-economy-balancing-how-to-tune-rewards-costs-and-progression-2ale)). Here, candidate ratios: users one vCPU of app serves; the headroom of the starter at its starting traffic; which tier saturates first as traffic grows.
- **Simulate the curve, not one point, and several player types.** Check progression over time for different player profiles, not one snapshot (same guide); a difficulty curve is how difficulty moves over time, and progression is a separate ramp ([Schreiber and Romero, Game Balance](https://www.routledge.com/Game-Balance/Schreiber-Romero/p/book/9781315156422)). Zubek raises sinks and consumption as the player advances. Here: run each reference infrastructure across a sweep of users (traffic is the pressure that grows), and later along the game's progression.
- **Search the parameters automatically.** Studios run many headless playthroughs and search parameter combinations, grid or smarter, to find values that meet the targets ([Unity Game Simulation](https://blog.unity.com/en/technology/over-the-past-year-unity-game-simulation-has-enabled-developers-to-balance-their-games)); research tools let the designer draw the target and search for parameters that come closest ([Exploring Gameplay With AI Agents](https://arxiv.org/pdf/1811.06962), [arXiv 2304.08699](https://arxiv.org/abs/2304.08699v1)). Here: the deterministic engine makes this cheap; an LLM or a script can sweep the levers.
- **Simulation doesn't measure feel.** It misses perceived fairness and how surprises feel, so playtests stay necessary (DEV Community guide); balancing never ends cleanly and relies on measuring play ([Game Developer](https://gamedeveloper.com/programming/game-balancing-the-science-behind-a-fun-and-successful-casual-game)). Here: the owner's playtests set and correct the targets.
- **Don't auto-balance at runtime.** Adjusting the economy automatically while playing can damage a game ([Game Developer](https://www.gamedeveloper.com/design/the-trials-and-tribulations-of-balancing-your-in-game-economy)). Here: balancing changes `SIM_CONFIG` between versions, never during a game.

### I-149: The scaling ladder: reference stages, each ending at a chosen bottleneck (owner idea, 2026-12-19)

Status: the ladder of stages is **Accepted (D126)**; stage 1's anchors (start at 500, end around 2,000) are **Accepted (D127)**; the lever is **Accepted (D128)**: more CPU per request, for the app and SQL; stage 2 ending at the database around 10,000 is **Accepted (D129)**; the two missing pieces below are still **Proposed**. Turns I-148's targets into stages the balance report checks (D125).

The owner's idea: the most basic setup (one website, one app, one database) works until some number of users, then forces the player to add app servers behind a load balancer; that setup works until a next number, and so on. This is the classic path of a growing web service, so each stage is a reference infrastructure with **the bottleneck that ends it** and **the users where it ends**:

| Stage | Infrastructure                     | Ends when                     | Player's way out                            |
| ----- | ---------------------------------- | ----------------------------- | ------------------------------------------- |
| 1     | website → 1 app → 1 database       | the app's CPU is full         | resize the app VM (buys time), then stage 2 |
| 2     | website → LB → N apps → 1 database | the database is full          | stage 3                                     |
| 3     | + Redis cache, read replicas       | the primary's writes are full | later stages (sharding, queues...)          |

**How to pick the numbers.** A stage's ceiling follows from a few values: users an app server holds ≈ its vCPUs ÷ (requests per user per second × CPU per request). Today: 2 ÷ (0.01 × 10 ms) = **20,000 users** for one app on 2 vCPU, which is also the website's maximum (`maxUsers`), so stage 1 never ends. Choosing the ceilings is a pacing choice (how long each stage lasts), then the values are set to produce them. Proposed anchors, to adjust in playtests:

- start a game at **500 users**; stage 1 ends around **2,000 users** on a 2 vCPU app (around 8,000 if resized to 8 vCPU);
- stage 2 with 3 apps of 2 vCPU holds about **6,000**; the database should end it somewhere around **10,000**;
- raise `maxUsers` so later stages have room.

**Which value to change to get there**, each with a cost:

- **Requests per user** (0.01 → 0.1, one request every 10 s per active user, which is realistic): keeps CPU per request real, but makes 10× more packets, which costs browser performance at high traffic.
- **One packet stands for several requests** (sampling, allowed by D008): same effect on load with no extra packets; the dots become a sample.
- **CPU per request** (app 10 ms → 100 ms): no extra packets, but 100 ms of CPU is a heavy page.

**Two things that must exist for a stage to "end" visibly:**

- **Saturation has consequences**: today a starved VM changes nothing for requests. Queues and timeouts (D099) make a full app slow, then fail, which is what pushes the player to the next stage.
- **The database becomes a bottleneck** (done by D129, through costlier queries): before it, Postgres used under 5% even at 600 req/s, since each request cost it one 0.2 ms query. Real pages make several queries per request, and real Postgres also limits connections (`max_connections`, 100 by default). One of these is needed for stage 2 to end at the database.

**Vertical scaling:** resizing the app VM to 8 vCPU multiplies stage 1's ceiling by 4. That's realistic (scale up first, then out) and fine as a way to buy time; without money in the game it's free, so the ladder may need a cost or a size cap later.

### I-150: Make an overload visible and give it its real side effects (LLM proposal, 2026-12-19)

Status: Proposed. Follows D130 and D131: requests now wait and time out, but the player only sees red VMs and failures.

- **Show the wait**: ~~the website's latency graph (D102, p50 and p95 in ms, D101)~~ → **Accepted (D142)**; ~~in a component's Usage tab, its line~~ → **Accepted (D149)**: requests waiting, and the oldest one's wait, against the 30 s timeout.
- ~~**Draw the line**~~ → **Accepted (D134):** a gauge at the component's input shows how full its line is.
- ~~**Health checks wait too**~~ → **Accepted (D148)**: a real app's `/health` endpoint waits behind busy workers, so an overloaded app fails its probes and its load balancer takes it out, sending its load to the others, which then fall too (a cascading failure).
- ~~**Real limits on lines**~~ → **Accepted (D133)** as one limit per kind of component; real worker pools and connection pools later: an app's worker pool and listen backlog, Postgres `max_connections` (100 by default, `too many clients`), HAProxy's `maxconn` and `timeout queue` (503). Each refuses at once past its limit instead of letting the line grow (I-114).

### I-151: Make the Logical / Infrastructure switch stand out

**Status:** Accepted (D138): option A, big tabs. The owner: the two views are "very important view and critical part of the game, they should be more visible thant the standard top bar setting thing". Options:

- **A. Big tabs above the canvas:** two large tabs with an icon each ("Logical", "Infrastructure"), set apart from the settings buttons.
- **B. Centered segmented switch:** a wide toggle in the middle of the top bar; speed, Reset and the menus move to the right.
- **C. Floating switch on the canvas:** a large pill in a top corner of the diagram, like a map's layer picker.
- **D. Left rail:** a narrow vertical bar with two big icons, with room for more views later.

### I-152: Load balancer retries, as an upgrade (owner idea, 2026-12-20)

**Status:** Proposed, for later. The owner: "keep that as an LB upgrade option for later". It would be an upgrade of the load balancer (see I-140 for how upgrades are earned).

- **What it does:** a request that fails at a backend (connection refused, backend down) is sent again to another backend, like HAProxy's `retries 3` with `option redispatch` (research/load-balancer.md, "Retries").
- **The good side:** a crash or a refusing app is hidden from users while the health checks (D148) take it out: they see a little latency, not errors.
- **The cost:** under overload, every refused request comes back as several, so retries multiply the load on apps that are already full, a **retry storm**, and they can turn D148's cascade into a full outage. Retrying a write that isn't idempotent is risky too.
- **Open questions:** what gets retried (connection failures only, as HAProxy does by default, or timeouts and 5xx too), how many times, whether retries wait (backoff), and whether a retry budget caps them (Envoy's `retry_budget`, Linkerd's budget, about 20% of requests _(unverified)_).

### I-153: Availability zones and regions (owner idea, 2026-12-20)

**Status:** Proposed, for later. The owner: "Later on I'd like to add availibility zone and region too".

- **Where a VM runs:** each VM in a zone of a region, picked when it's created (like EC2's subnet), shown in the infrastructure view.
- **Network time:** a hop between zones of one region costs more than within one (about 0.6 ms one way against 0.3 ms, 1 to 2 ms round trip, research/network-latency.md), between regions tens of milliseconds. D151's 10 ms between VMs (scaled up for the game) would then be split into these, keeping their ratios.
- **Why a player would spread out:** a zone outage (an incident) takes down every VM in it, so a website survives only with apps and database replicas in another zone; a region outage is the bigger version (multi-region / DR, see I-068's table, row 15).
- **The costs that make it a choice:** cross-zone latency on every hop, synchronous replication across zones (I-068) costing more, and, once money exists, cross-zone data transfer billed by the cloud.

### I-154: Faster links, as an upgrade (owner idea, 2026-12-20)

**Status:** Proposed, for later. The owner: "Idea for later, upgrade the link speed".

- An upgrade that cuts the network time of hops between VMs (D151's 10 ms), for example in steps, like moving to faster networking: enhanced networking (AWS ENA, SR-IOV), a cluster placement group that packs VMs close together, or a better switch fabric _(real effects to research)_.
- It would give a player a second way to cut latency, besides putting components on one VM, without sharing their CPU.
- See I-140 for how upgrades are earned, I-153 for zones and regions.

### I-155: An app's memory that moves with its work (owner question, 2026-12-20)

**Status:** Proposed; a ±5% wobble stands in meanwhile (D153). The owner: "the memory always stay at a flat 512mb could we make it move a bit? Either random or also make it interact with the number of requests processed/waiting?" Today an app's memory is a fixed stand-in (D106) since its language isn't modeled (I-134).

- **LLM proposal: tied to its work, not random.** Each request in flight or waiting holds a little memory (its request and response buffers, a few hundred KB _(unverified)_), so a full line shows as rising memory, and a very long line can push a small VM toward the OOM killer (D107), as a real backlog does.
- **With a language later (I-134):** a JVM-like app grows its heap with allocations and drops at each garbage collection, a sawtooth, as Elasticsearch already does (D119); a Go or Node app rises and falls more smoothly.
- **Random noise:** rejected by the LLM as the first choice: it moves without a cause, so a player can't learn from it.

### I-176: Playable on a phone, landscape first (owner question, 2026-12-28)

Status: Proposed (the opening zoom is done, D212)

The diagram flows left to right, so a phone on its side suits it. The simulation doesn't change.

1. **Room:** one slim top row with the money, tabs, speed and settings, and no bottom bar. The palette becomes a strip on the left or a "+" button. Cards open as a full-height panel on the right. Upright, a message suggests turning the phone.
2. **Touch:** tap a tile, then the diagram, to place a component (browser drag and drop is unreliable on touch). Pinch to zoom the tech tree.
3. **No hover:** the reason a button is disabled shows as text, and graphs are read by sliding a finger.
4. **Real phones:** test iOS Safari and Android Chrome, above all the packets' frame rate on a large infrastructure.

### I-177: Tap to connect (LLM idea, asked for by the owner, 2026-12-28)

Status: Proposed

Ports are too small for a finger, and the replication diamond only shows on hover.

- A component's card has a **Connect** button. The components it can connect to light up, and the others dim.
- Tapping anywhere on a lit component makes the wire. Its type decides which port is used; between two Postgres, two MySQL or two Elasticsearch nodes, it's the replication or cluster link.
- The mode stays on for several wires, until **Done** or a tap on empty space. Tapping a dimmed component says why it can't connect.
- Dragging from a port still works, and the wire can be dropped anywhere on the target, on desktop too.
