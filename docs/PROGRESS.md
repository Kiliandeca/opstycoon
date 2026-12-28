# Progress

A snapshot of where the project stands and what's planned next. Keep "Current state" and "Next steps" short and current. Notable milestones go in the log at the bottom.

## Current state

- **First playable iteration** (D014): a free sandbox at the repo root (`npm run dev`).
  - Components: Website (random domain name, users that generate requests, D019, DNS records cached by resolver groups with a TTL slider, a ghost path for deleted records, and a DNS provider outage button, D040 to D045), Load balancer (layer 7 with Host routing, or layer 4; either can front other LBs, D047, D048), App server (one per website, D021), Redis, Postgres and MySQL (clusters by replication links, manual promote, D031, D051; apps read and write on the primary, replicas are standbys, D046; each write streams a replication packet to every replica, D079). Each website's app needs Postgres or MySQL, and Redis as a cache, a data store or not at all, drawn at random (D051).
  - Behaviors: LB health checks (detection delay), manual Postgres failover (Promote), Redis cache hits and misses.
  - VMs (D033 to D039): every component but a website runs on a VM, and killing a VM takes down everything on it. A logical view (build and wire, host picker on drop) and an infrastructure view (VM boxes, drag components between them, create/rename/kill/repair/delete VMs).
  - Groups (D063 to D075, D096): identical app servers, load balancers or Redis nodes, or nodes of one Postgres, MySQL or Elasticsearch cluster, grouped into a stack (drag one onto another, or select and Group/Ctrl+G); a wire to the stack goes to every member; expand in place, ungroup, rename.
  - Player actions: drag components from the bottom tile bar (D015), wire them (invalid wires refused), move, delete, kill or restart nodes (a large Restart button over crashed nodes, D018; Restart on a crashed node and Reboot on a down VM, which boots for 10 s, D095, D116; components start before they answer, per software, and restart on their own after the OOM killer, D109 to D111), inspect a node in a popup card (D018) that can be moved and pinned (D061), with Overview and DNS tabs on a website's card (D076), see a wire's req/s when clicking it (D062), draw wires straight or curved from the Display menu (D078), set each website's users, game speed (pause/1×/2×/4×), reset or clear the world.
- **Experiment to try (I-130, not decided yet):** a served request turns into a response that goes back the way it came, and counts as served only when it reaches the website. A response can fail on the way back (for example at an app server that died while waiting for Postgres), and flashes where it fails. Responses are the same dot as requests, on the same line, and the wire popup shows `req/s · resp/s`. Code marked `EXPERIMENT (I-130)` in `src/sim/systems/traffic.ts`. If the owner keeps it: record the decision and move it into `SIMULATION.md` and `GAME_DESIGN.md`; if not, revert it.
- Quality: TypeScript strict, ESLint (with architecture rules), Prettier, 208 Vitest tests. `npm run check` passes and the production build works.
- Stack and engine decisions: D010 to D013. Code structure: `docs/ARCHITECTURE.md`.
- Everything not in a design doc is still a proposal in `docs/IDEAS.md`.
- Research notes on the real software (Postgres, Redis, load balancers, DNS) are in `docs/research/` (D030).

## To review (interface choices made during implementation)

These weren't explicitly decided by the owner. Keep or change them:

1. ~~Inspector panel on the right~~ → decided by the owner: a popup card just right of the clicked node, and a Repair button inside broken nodes (D018).
2. **Double-click** a node to kill or restart it (quick shortcut).
3. ~~Palette on the left~~ → decided by the owner: floating tiles at the bottom, drag and drop (D015).
4. **Delete/Backspace** removes the selected node or wire.
5. _(A new game starts smaller since D205.)_ **Clear** (in the Settings menu, D139) empties the world, and **Reset** reloads the starter topology: three websites, to check everything still works (D091).
6. There is no status bar (D137): the top bar ends with the frame rate counter.
7. Every session starts from the same fixed seed (reproducible).
8. The visual style: a dark theme, a colored tag per component type (WEB, LB, APP, RDS, PG, MY).
9. When a node is too close to the right edge for the inspector card to fit, the card opens on the node's **left** instead (D018 only says "right of the component").
10. Port placement and colors (D023 implementation details): input left-centered, outputs spread on the right (order decided: most important first, Postgres above Redis), protocol colors. Sizes and the triangle direction are decided (D024). Shapes are per family since D032 (Redis is a square).
11. **Postgres linking details** settled during D031's implementation (only the dropped-onto node moves, refused link/unlink that would split an app across clusters, promote = switchover when the primary runs, lines of a primary-less cluster drawn from its first member): see D031.
12. **DNS TTL details** settled during D045's implementation (20 resolver groups, no negative caching, countdown label in DNS seconds, deleted server → `connectionFailed` at the website): see D045. DNS outage button details: see D043.
13. **App needs and MySQL details** settled during D051's implementation (30% of requests in a Redis store, a cache app skips a down Redis, starter and old saves are Postgres + Redis cache): see D051.
14. ~~Movable and pinned cards details~~ → kept by the owner as implemented (D061).
15. **Wire popup details** settled during D062's implementation (only source-to-target requests count, replication links show only the button, rates aren't saved): see D062.
16. **Groups details** settled during D063 to D075's implementation (wiring one member wires all, placement of newcomers, drop feedback, chevrons, no Delete on a group): see D063.

17. **Card tabs details** settled during D076's implementation (only websites have tabs, "Overview" first and default, reset on selection change): see D076.
18. **App requirements details** settled during D077's implementation (met = wired even if down, ✓/✕/– marks, the website node still shows its needs as a subtitle): see D077.
19. **Wire style details** settled during D078's implementation (Display page of the Settings menu, D139, per-browser, Curved by default): see D078.
20. **Replication packets details** settled during D079's implementation (in the engine and saved, one hop time, legend entry): see D079. Packet spacing 25% of the line (at most 4 dots): see D080. The drag rubber band also takes the engine color, the replication legend entry is gone, the SQL tile stays violet: see D081.
21. **Elasticsearch details** settled during D083 to D088's implementation (and which end a deleted cluster line detaches, D090) (its yellow, its own port color, the odds and shares, a write failing without Elasticsearch, recovery speed, election and voting tie-breaks, linking and unlinking, rebalancing): see D089.
22. **Cluster groups details** settled during D096's implementation (default name = cluster name, a linked node with other wires stays beside the group, the diamond on the stack, which end a deleted line to a stack detaches, the card's roles): see D096. Their layout (when it runs, spacing, replicas on the right): see D097.

## Next steps

1. The owner plays the first iteration and reviews the list above.
2. Decide what the next MVP step contains. The owner picked **capacity and load** (I-136) as the next topic; its questions are being decided one at a time. Decided: the VM's CPU limits its components (D098); a full component queues, then times out (D099); CPU cost per request type and component (D100); real latency in ms, the animation a slowed-down view (D101); load details in a metrics tab, the diagram shows only what's wrong (D102); a VM box shows CPU and memory bars and turns amber then red when full (D103); memory modeled too (D104); cloud-like VM sizes (D105); memory footprints by runtime family (D106). **Implemented:** CPU and memory accounting, the VM box bars, the size picker and the per-component breakdown in the VM card (no effect on traffic yet). The OOM killer (D107) and component cards in the infrastructure view (D108) are implemented too, and so are start times per software with auto-restart after an OOM kill (D109 to D111), memory that rises during a start (D113), a 2 s "OOM killed" pause before the restart (D114), the Elasticsearch card's Node and Cluster tabs (D112), start CPU per software, with starts slowed on a full VM (D115), Restart and Reboot VM in place of the 5 s repair (D116), database caches at their 128 MB defaults (D117), a resize that reboots the VM (D118), a JVM heap that grows with requests, with garbage collection tracked for later graphs (D119), and VM graphs: the VM card's Metrics tab shows CPU and memory over the last 2 minutes (D120), with the limit following resizes; the VM size is changed through size cards (D121); a booting VM shows its OS's CPU and memory (D122); a resize stops the VM for 1 s before it boots (D123); component cards have a Metrics tab with CPU and memory graphs (D124). Balancing (I-148): `npm run balance` prints the balance report (D125); next, the owner sets the targets, then the numbers are tuned to them. The targets follow a scaling ladder (D126): the report measures stage 1 (website, 1 app, Postgres) and stage 2 (LB, 3 apps, Postgres) and projects where each ends. First reading: stage 1 ends at about 20,000 users, stage 2 at about 60,000, both at the apps; the database never fills. Stage 1's target is set (D127: start at 500 users, end around 2,000 at the app) and met: app and SQL requests cost 10 times their real CPU, and new websites start at 500 users (D128); the report reads OK. Stage 2's target is set and met (D129: SQL costs 50 times real, so its database fills around 9,000 to 10,000 users; its 3 apps fill around 6,000 first, and the player adds more). Saturation now has consequences: each component works through a waiting line, sharing its VM's CPU fairly (D130), a request has 30 s at each component, after which it fails there while the component still processes it, cheaply if not started (D131, D132), and a full line refuses new requests at once (D133): an overloaded app serves its capacity, a few seconds late, and refuses the rest. A line shows on the diagram as a gauge at the component's inputs once half full, orange, red from 90%, with a red ring flashing at each refusal (D134); a component card's Overview shows its line, waiting against the limit and the oldest wait (Elasticsearch: its search and write queues). The top bar shows the frame rate, a dev aid to watch performance (D137). Traffic fluctuates at a fixed number of users: random arrivals around a rate drifting by up to 15% in slow waves (D135); a daily curve and spikes stay proposed (I-014). An app server counts the requests it handles as served (D136). A website's latency is measured: p50 and p95 of its requests served in the last 10 s, shown in its Overview, and its Metrics tab graphs latency and requests served and failed over 2 minutes (D142). A load balancer and an app server graph their full request time and requests (D145); every Metrics tab has a 2/10/30 min range (D146) and keeps its history across reloads (D147). Health checks wait in the backend's line, so an overloaded app falls out of its load balancer and load cascades (D148); every Metrics tab graphs its waiting line and oldest wait (D149). A hop between two components on one VM costs no network time (D150), a hop between VMs 10 ms (D151). A component under CPU pressure shows it: its CPU graph draws what it got against what it wanted, and its card an amber "CPU pressure" notice naming its full VM, with a button to open it (D152). An app's and the OS's memory wobble by up to 5% (D153); memory moving with the work stays proposed (I-155). Hovering a waiting gauge shows `Requests waiting: N / limit`, the card's label too (D154). A move takes time: stop, install, start by default, two faster moves as upgrades (built in D163), shown as "Moving"; a new component installs before it starts (D155, D156). Its button is one bar over the whole sequence, naming the phase (D157). The infrastructure view names each app's website and each database's cluster on its entry (D158). The cards' Usage tab is now called Metrics (D159). A resized VM's button fills once over its stop and boot (D160). Upgrades come in two layers, a global tech tree for ops and per-app upgrades from the developers (D161); the tree is a free radial tree, one path to each upgrade (D162). **The Tech tab is built** (D163): free instant unlocks in the sandbox, the whole planned tree with what exists unlocked, and the two faster moves (install first, start first) working once unlocked; an option hides far branches. **The VM branch is built** (D164): Azure's three families (general purpose to VM VI, memory optimized from 2 vCPU and compute optimized from 4 vCPU, both after VM II), every VM starting at 1 vCPU / 2 GB, locked sizes greyed in the size picker. The tree has a ring per entry and a fixed force layout (D165). A component under CPU pressure shows a got-and-wanted bar under its box in the logical view (D166). **Auto reboot is built** (D167): once unlocked, a dead VM boots on its own after 5 s. The balance ladder (D127, D129) reads OFF on 1 vCPU VMs, to retune with prices. Next on the tree: which planned entries to design, what pays for them, and the developer upgrades (I-156). For later: load balancer retries as an upgrade (I-152), availability zones and regions (I-153), faster links as an upgrade (I-154). Next: stage 3's numbers later (I-149). Proposed next: graceful shutdown levels (I-144). An idea for later: upgrades that shorten starts or cut CPU and memory, from a tech tree or from the developers (I-140). Next: build queues and timeouts (D099); a ceiling per component later (I-139). One topic at a time. Elasticsearch is built (D083 to D089); the owner reviews D089.
3. The owner tries the VM version (D033 to D039) and reviews the "settled during implementation" list in D039. Still open in I-118: VM events, sizes and capacity, Kubernetes.
4. Data per website is implemented (D052 to D060); the owner reviews the "settled during implementation" notes in D052, D055, D058 and D060. Redis as a data store is still open in I-125; data loss, lost writes and migration are proposals (I-126 to I-128)., then implement. Data loss, lost writes and migration follow (I-126 to I-128).
5. Groups in the logical view (I-129): a group is a view only (D063) and holds identical members only (D064); wiring a group wires every member (D065); a collapsed group is a stack of offset cards (D066) that expands in place (D067), created by dragging onto an identical node or selecting and grouping (D068); an unwired node joins by adopting the group's wires (D069); Ungroup and dragging out (D070); an editable name (D071); not shown in the infrastructure view (D072); any kind but websites and SQL nodes (D073); no nesting (D074); expanded state saved (D075). **Implemented**; the owner reviews the "settled during implementation" list in D063. Postgres, MySQL and Elasticsearch nodes group within their cluster (D096), **implemented**; the owner reviews D096's list.
6. Design the economy, one question at a time: users earn money that pays for the servers (D171, D172), tech points are engineering time (D169), lasting losses (D170), and a game over only when out of money (D206). Tech points are built (D176), except those for incidents, and so is money (D179). So is how users grow and leave (D182), and the releases they follow (D185). Open: whether slow answers drive users away, how developer time is paid for (I-160), failures that happen on their own (I-040, I-137).
7. Keep reviewing `IDEAS.md` as needed.

---

## Session log

### 2026-12-06: Project kickoff

- Defined the concept with the owner and recorded the high-level choices.
- The first draft of the docs contained many LLM-made design choices. At the owner's request, they were moved to `IDEAS.md` as proposals, and the rule "the human decides the experience" was added (D006, `CLAUDE.md`).
- Built two renderer prototypes (D009). The owner chose React Flow + a packet canvas layer (D010).
- Built the first iteration of the game from prototype A (D011 to D014).
- Interface feedback from the owner: bottom tile palette (D015), red failure pulse (D016), help popup (D017), inspector popup card and in-node Repair button (D018), Website component with users replacing Users and Domain (D019), capped failure pulses (D020), app servers per website and Postgres clusters (D021, D022), inputs and outputs per protocol with shapes (D023), optically sized ports (D024), accepting ports light up while wiring (D025), wire delete button (D026), wires end at port centers (D027), autosave and export/import (D028), loading closes open panels (D029), research notes (D030), Postgres links and manual failover (D031), port shapes by family (D032), VMs with a logical and an infrastructure view (D033 to D039), website round robin across several load balancers (D040), implemented.
- Groups in the logical view (I-129): decided point by point with the owner (D063 to D075) and implemented: stacks, group-aware wiring, expand in place, drag to group, Group button.
- Owner feedback: when a busy hop is drawn as a wide line instead of packets, the port shapes at both ends are now redrawn on top of the line (same shape, color and size as the node handles), so the line no longer swallows them. The lines have round ends.
- Node setup on the new laptop: nvm with Node 26 (`.nvmrc`); `.claude/launch.json` loads nvm before `npm`. Conventional Commits rule added to `CLAUDE.md`.
- Built the response experiment (I-130) for the owner to try: requests come back as responses along their path.
- Design talk on DNS and TLS (I-131): DNS stays in the website (D076); its card now has Overview and DNS tabs. TLS placement and a DNS provider setting are proposals in I-131.
- Owner feedback: component cards now open above the component bar at the bottom instead of behind it.
- Owner feedback: scrollbars (a long card, for example) use a thin rounded bar in the game's colors instead of the browser's default.
- Owner feedback: app needs moved from the website card to the app server card, as requirements marked met or not (D077); the website card shows its read/write profile.
- Built the curved wires experiment (I-132) for the owner to try.
- The owner kept curved wires as a display setting: Straight or Curved in a new Display menu (D078).
- Researched how Postgres (WAL streaming) and MySQL (binlog) replication move data (research notes), then built replication packets (D079): one purple packet per write from the primary to each replica, `WAL n/s` or `binlog n/s` on the line.
- Owner feedback: replication packets capped so the dots stay apart (D080); the line's rate still counts every write.
- Owner feedback: Postgres is now its logo blue; replication lines and packets take their engine's color (blue or orange), and the popup says "Replication WAL" or "Replication Binlog" (D081).
- Owner feedback: Redis is now its logo red, `#FF4438` (D082).
- Elasticsearch designed with the owner (D083 to D088, I-135; research in docs/research/elasticsearch.md). Next: implement it, starting with the sim (component, cluster, election, shards), then UI and packets. Still open: its color, the odds of an app needing search, the share of reads that are searches.
- Built Elasticsearch (D083 to D088): component, clusters with majority master election, indices and shard copies with allocation, recovery and rebalancing, search and dual-write routing with synchronous replica acknowledgements, the node's card. Choices to review in D089. Also fixed: a node gaining ports after a save import now re-measures them, so its new wires draw.
- Owner feedback: Elasticsearch cluster lines now join every pair of nodes, since they all talk to each other (D090).
- Owner feedback: the Reset world now has three websites: the original, a MySQL app behind an L4 balancer, and a search app with a 3-node Elasticsearch cluster (D091).
- Owner feedback: an index's replicas are now set with − and + buttons around the number (D092).
- Owner feedback: one Database tile on the bar offers Postgres, MySQL, Redis and Elasticsearch (D093).
- Owner feedback: the cluster health is now a green, yellow or red dot next to the cluster name on every Elasticsearch node (D094).
- Owner feedback: packets move at half the speed, 0.9 s per hop (D173). Tests that waited a fixed time for traffic to arrive now wait a round trip.
- Built tech points (D176): they rise slowly, slower while a website is failing, websites pay some at user milestones, and every upgrade has a price.
- Each website now adds to the tech point rate by its size (D177), so points come faster later in the game.
- Raised the upgrade prices to match those rates, and removed the "+N" from the tech tree (D178).
- Built money (D179): served requests pay by availability, VMs cost a running price, milestones pay a bonus, debt blocks growth and at its limit the provider stops VMs.
- Built the Billing tab (D180): server costs over time by resource type or by server, and income per website.
- The balance report now checks the economy (D181): income against server costs on three reference setups, with targets and a test. All are within range.
- Users now come and go on their own (D182): healthy websites grow, failing ones lose users down to a loyal core.
- A website's Metrics tab draws its users over time, and the users slider is now a debug tool (D183).
- The Billing tab ends with a graph of the cash (D184).
- Built releases and deploys (D185): developers publish versions, the player deploys them on each app server, users follow, and mixed versions fail requests after a minute. A trial showed that deploying one server at a time doesn't pay more than all at once yet, and that deploying earns less money than never deploying over 20 minutes: to settle with the owner.
- The action is called Update and has a button on the app server in the logical view (D186).
- Added Stop for components and VMs; Kill is now a debug tool, double-click no longer kills, and a debug button publishes a release (D187).
- A VM the player stopped costs nothing until it starts again (D188).
- The infrastructure view has action buttons: Update, Start and Restart on components, Stop on VMs (D190), and shows components' progress bars (D191).
- Settings can hide the debug actions (D192).
- Grouping in the logical view is now an upgrade, Groups, for 5 tech points (D193).
- A collapsed group's card is bigger: its traffic, then its dots and count on their own row (D195).
- Every group has + and − buttons to add or remove a replica, each kind in its own way (D194, D196). Next steps, not designed yet: placement by label, node groups, autoscaling (I-170).
- A deleted wire stays dashed until the responses still due over it are back (D197).
- Continuous deployment, an upgrade after Rollout II: a website's app servers update on their own, one at a time (D198). Next step, not designed yet: bad releases, then checks and rollback.
- Most releases are fixes, a patch version (D199).
- Move I to III became Rollout I to III (D189): graceful stops, then start first, for updates, moves and stops. Updating one server at a time now pays from Rollout II.
- Services (I-167) and requests between the player and the developers are proposals, after deploys.
- The VM picker has two buttons on top: Random (was Auto) and New, which asks for the new VM's size (D200).
- A new VM is provisioned for 5 s, then boots for 10 s, before its components install (D201).
- A SQL replica shows a Promote button when its primary is down, and a promotion takes 2 s (D202).
- Databases, Redis, Elasticsearch and load balancers have versions and updates, about every 10 minutes each; two versions behind, they start to crash (D203).
- VMs fail on their own, about once an hour each, from the third running VM on (D204).
- The game opens on a main menu over a live late-game world. Each game has its own save, and a new one starts with one small website (D205).
- At the debt limit with every VM stopped, the game is over (D206).
- Availability counts the last 5 minutes for the income, which goes up to ×1.25 (D207).
- The bars of a VM box change every 5 s, to the highest value (D208).
- Added a manual deploy to GitHub Pages (D209). The first deploy is still to be run.
- The project is licensed under AGPL-3.0 (D210).
- "How to play" is split into six pages, with Previous and Next buttons (D211).
- On a phone, the diagrams and the tech tree open fitted to the screen, and the page is no longer wider than it (D212). The rest of mobile support is proposed (I-176, I-177).
