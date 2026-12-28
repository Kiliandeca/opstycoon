# Decision Log

Only decisions **explicitly approved by the project owner** go here. Proposals live in [IDEAS.md](IDEAS.md).

Append-only. Each entry: date, decision, why, and alternatives considered. To reverse a decision, add a new entry that supersedes it.

---

## D001: Web platform, TypeScript and React (2026-12-06)

- **Decision:** A browser game written in TypeScript. React for the UI, a node-graph canvas to wire components, and a simulation engine in pure TypeScript.
- **Why:** Easy to share and play. LLMs are strongest at this stack.
- **Alternatives:** Godot, Rust + Bevy, terminal UI.
- **Not decided yet:** the specific libraries (graph canvas, state, build, test tooling). See IDEAS.md.

## D002: Core loop is tycoon plus incidents (2026-12-06)

- **Decision:** A real-time simulation. Traffic grows, you earn money from served requests and pay a cloud bill. Incidents happen (a node dies, a traffic spike, disk full), and you scale or re-architect. Unlocks follow a tech tree. _(D169 replaced earned money with a budget; D171 brought earned money back.)_
- **Why:** Closest to the feel of a real ops job.
- **Alternatives:** Hand-made scenario puzzles, campaign plus sandbox.

## D003: Behavioral simulation model (2026-12-06)

- **Decision:** A tick-based simulation that captures real behaviors and failure modes: quorum, split-brain, election timeouts, replication lag, cache hit ratio, connection pool exhaustion. Messages are abstracted but can be visualized.
- **Why:** Authentic for engineers without the cost of protocol-level simulation.
- **Alternatives:** Protocol-level simulation (Raft messages, heartbeats), light stat-based abstraction.

## D004: Clean architecture-diagram visual style (2026-12-06)

- **Decision:** It looks like an architecture diagram or Grafana: nodes, animated packets flowing along wires, live metrics panels.
- **Why:** Achievable without artists. Familiar to engineers.
- **Alternatives:** Pixel-art datacenter, factory-game grid.

## D005: Design knowledge lives in markdown in the repo (2026-12-06)

- **Decision:** Vision, design, decisions, ideas and progress are written in markdown in `docs/`.
- **Why:** The project is developed across many LLM sessions. The design is bigger than any single conversation, and sessions need a shared, consistent source of truth.

## D006: The human decides, the LLM proposes (2026-12-06)

- **Decision:** Every design and technical choice must be explicitly approved by the owner before it enters the design docs or this log. LLM suggestions go to `IDEAS.md` as Proposed. Decisions are made step by step, one topic at a time.
- **Why:** The owner wants a human to shape the game's experience, not have the LLM design everything. An earlier draft of the docs had many unapproved choices baked in; they were moved to IDEAS.md.

## D007: Start with a free sandbox MVP (2026-12-06)

- **Decision:** The first playable version is a sandbox where every component is free to place. There's no money, reputation or tech points yet. Those come in later steps, one at a time: money and how it's generated, tech points for implementing automations, reputation, and so on.
- **Why:** Validate the core (placing and wiring components, watching the simulation) before designing the economy. Step by step.
- **Alternatives:** Designing the resources and economy first.
- **Note:** This doesn't replace D002. The tycoon loop is still the target. The MVP is the first step towards it.

## D008: Traffic is shown as sampled moving elements (2026-12-06)

- **Decision:** We don't animate every request. Something must visibly move along the wires to suggest traffic. Moving elements (packets) are a sample that represents the flow.
- **Why:** Movement makes the infrastructure feel alive. Animating every request is unnecessary and too expensive.
- **Open:** Whether packets also show timing, such as the delay of a failover or switchover (see I-005).

## D009: Prototype both renderers before choosing (2026-12-06)

- **Decision:** Build two throwaway prototypes of the same scenario: (a) React + React Flow with a canvas layer for packets, and (b) React panels + one custom 2D canvas for the diagram. The owner compares them, then picks.
- **Why:** The owner isn't sure which approach is better. With LLM-assisted coding, a prototype is cheap, and changing later is also cheap.
- **Location:** `prototypes/renderer-comparison/`. Not production code.

## D010: React Flow for the diagram, a canvas layer for packets (2026-12-06)

- **Decision:** The diagram (nodes, wires, editing) uses React Flow. Moving packets are drawn on a transparent canvas layered on top. The owner chose this after comparing both prototypes (D009).
- **Why:** Nodes are React components, so rich node content (cluster status, metrics, buttons) is easy. Editing features come built in. The per-frame animation is already on a canvas.
- **Condition from the owner:** "only if it doesn't limit us in the future". To keep that true:
  - The simulation engine never depends on React Flow or React.
  - All React Flow code stays in one UI module (the diagram view). The rest of the UI talks to the simulation, not to React Flow.
  - Known limits to watch: many DOM nodes on screen at once (hundreds), and heavy visual effects. Planned mitigations: collapsible cluster nodes, rendering only visible elements, and moving more drawing to the canvas layer.
  - If a limit is reached, raise it with the owner. The fallback is replacing only the diagram view with a canvas or PixiJS renderer (prototype B shows it works).
- **Alternatives:** A fully custom 2D canvas (prototype B), kept as the fallback.

## D011: Tooling (2026-12-06)

- **Decision:** Vite (build and dev server), Vitest (tests), ESLint with typescript-eslint (strict), Prettier (formatting) and npm (package manager). TypeScript in strict mode, including `noUncheckedIndexedAccess`.
- **Why:** The same build tool as the prototype. A strong quality baseline for a codebase written mostly by LLMs. npm is already installed.
- **Alternatives:** pnpm.

## D012: Deterministic simulation engine (2026-12-06)

- **Decision:** The engine uses a seeded random generator (stored in the state) and a fixed tick (1/60 s of simulated time). Game speed controls (pause, 1×, 2×, 4×) change how many ticks run per real second. `Math.random()` and `Date.now()` are banned in `src/sim` (enforced by ESLint).
- **Why:** The same seed and the same commands give the same result. Tests can assert exact behavior (for example "the replica is promoted after 5 s"), and replays become possible.
- **Alternatives:** Frame-based timing with `Math.random` (as in the prototype).

## D013: No state library between engine and React (2026-12-06)

- **Decision:** The engine notifies subscribers when its `revision` changes. React reads it with the built-in `useSyncExternalStore`. Packets are drawn every frame straight from the engine, without going through React.
- **Why:** No dependency, and React only re-renders on visible changes.
- **Alternatives:** Zustand.

## D014: First iteration = the prototype as a sandbox (2026-12-06)

- **Decision:** The first version of the game rebuilds prototype A properly: the same components (Users, Domain, Load balancer, App server, Redis, Postgres) and behaviors (LB health checks, Postgres failover with an election timeout, Redis cache hits and misses), as a free sandbox (D007). The code must be maintainable and well separated.
- **Why:** The owner asked to "create the first iteration based on the prototype".
- **Interface choices made during implementation (to review with the owner):** see `PROGRESS.md` → "To review".

## D015: Component palette as floating tiles at the bottom (2026-12-06)

- **Decision:** The component palette sits at the bottom of the screen, floating over the diagram. Each component is a separate rounded square tile, and the diagram shows through the gaps between tiles. Components are added by dragging a tile onto the diagram.
- **Why:** The owner's choice after reviewing the first iteration (it replaces the left sidebar list).

## D016: Request outcomes on the diagram (2026-12-06)

- **Decision:** Served requests simply disappear when they reach their destination (no green ring). When a request fails at a node, the node's whole rectangle flashes red and emits a red outline that grows and fades (no small red circle or cross).
- **Why:** The owner's choice: less noise on healthy traffic, and failures are visible at the level of the component.

## D017: "How to play" as a dismissible popup (2026-12-06)

- **Decision:** The "How to play" help is a rectangle floating at the top right of the diagram, which the player can dismiss. Dismissal is remembered in the browser, and a small "?" button reopens it. The Inspector no longer shows the help; with nothing selected it shows a one-line hint.
- **Why:** The owner's choice: the help took too much permanent space.

## D018: Inspector as a popup card, Repair button on broken nodes (2026-12-06)

- **Decision:** Clicking a component opens a rounded card **just right of that component** with its details and buttons (Kill/Repair, Delete). The card follows the component when the view pans or zooms, and keeps a constant readable size. It replaces the permanent right column. The card has a close button, which also deselects the node. A broken component shows a **Repair** button inside its node on the diagram, so it can be repaired without opening the card. "Revive" is renamed "Repair".
- **Why:** The owner's choice: the permanent inspector column took space, and repairing a node shouldn't need opening its details. A first version docked the card at the right edge of the screen; the owner asked for it next to the component instead.
- **Also settles:** "To review" item 1 in `PROGRESS.md` (selecting a node shows its details). The double-click shortcut (item 2) stays under review.

## D019: Website component with users, replacing Users and Domain (2026-12-06)

- **Decision:** The Users and Domain components are merged into one **Website** component: an application or website with a random domain name (for example `pixelcart.io`). It has a number of users who generate its requests, and it wires to a load balancer or an app server.
  - The number of users is set **per website**, in its inspector card. The global Traffic slider is removed.
  - **Realistic scale:** thousands of users, each sending a request now and then. 2,000 users make about 20 req/s.
  - The name is a **domain name** generated from word lists with the seeded RNG, unique among websites.
  - The player can place **several websites**; each is an independent traffic source with its own name and users.
- **Why:** The owner's choice: a website with real users is closer to what the game is about than an abstract "Users" box plus a separate domain. Options chosen by the owner in the conversation.
- **Implementation values (tunable in `SIM_CONFIG.website`):** 0.01 req/s per user, 2,000 users for a new website, 0 to 20,000 users. A website can't be killed (like Users before). Each request is one packet at this scale.

## D020: Cap on failure pulses (2026-12-06)

- **Decision:** A node where many requests fail no longer turns solid red. Each node shows at most one new red ring per 0.15 s (about 4 rings on screen at once, with the 0.6 s lifetime), and its red tint is drawn once, from the newest failure, instead of stacking. Heavy failure still reads as separate expanding rings.
- **Why:** The owner's request: with many failures the animation disappeared under an opaque red block. The 0.15 s interval is an implementation value (`FAILURE_PULSE_MIN_INTERVAL` in `trafficRenderer.ts`).

## D021: App servers belong to a website, one palette tile per website (2026-12-06)

- **Decision:** An app server runs one website's application. Each website on the diagram adds its own app-server tile to the palette (for example "metroleaf.app server"), and servers placed from that tile belong to that website.
  - A load balancer may be wired to app servers of several websites. It **routes by Host**: each website's requests go only to that website's app servers (like nginx `server_name` or ALB host rules).
- **Why:** The owner's choice (I-110, option C, plus Host routing): in reality each server runs a given application, and the tile makes that explicit.
- **Details settled by the owner when implementing:**
  - Deleting a website removes its palette tile, but its app servers **stay, orphaned**: they run no application and get no traffic.
  - Wiring a website directly to **another website's** app server is refused.
- **Implementation details:** packets carry the website they're for. A request whose website has no app server behind a load balancer fails there (`unknownHost`, like a 404 for an unknown host). Without any website, the palette has no app server tile.

## D022: Several Postgres clusters, by cluster name (2026-12-06)

> Membership by name and automatic failover were replaced by D031 (links, manual promote). Several clusters and "an app uses one cluster" still hold.

- **Decision:** Postgres nodes no longer form one global cluster. Each Postgres has a **cluster name**, set in its card (like Patroni's `scope`). Nodes with the same name form a cluster with its own primary, replicas and failover. A new node joins the cluster of the app server it's wired from, or starts a new cluster.
- **Why:** The owner's choice (I-111, option A): independent clusters per application, with realistic Patroni-like terminology.
- **Detail settled by the owner when implementing:** an app server talks to **one** cluster: wiring it to a second cluster is refused. A node alone in its cluster joins the app's cluster when wired, instead of being refused.
- **Implementation details:** new clusters are named `cluster-1`, `cluster-2`...; the starter one is `main`. Names use 1 to 32 lowercase letters, digits, `-` or `_`. Moving a node to another cluster is refused if an app server wired to it also uses its current cluster. The status bar shows an alert per cluster without a primary.

## D023: Separate inputs and outputs per protocol, shown by shape (2026-12-06)

- **Decision:** Each node's inputs and outputs are separated by protocol, at different places on the node, and their shape tells what fits: **circle for HTTP** requests, **square for Postgres**, **triangle for Redis**. An output only connects to an input of the same shape. An app server has two outputs: a square to Postgres and a triangle to Redis. _Shapes per protocol superseded by D032 (shapes per family); the rest stands._
- **Why:** The owner's request: wiring should show what kind of connection it is, as in reality (HTTP, the Postgres wire protocol, Redis' RESP).
- **Implementation details (to review with the owner):** the input is on the left, centered; outputs are on the right, spread evenly from top to bottom, most important to the component first: on an app server, **Postgres above Redis** (the owner's choice). The starter world (Reset) follows the same order: the Postgres pair on top, Redis at the bottom. Postgres ports use the Postgres purple and Redis ports the Redis red; HTTP stays the neutral handle color. Hovering a port names it ("Postgres output"). Packets leave from and arrive at the matching port.

## D024: Port shapes are optically sized; the triangle points up (2026-12-06)

- **Decision:** The Redis triangle points **up** _(Redis is a square since D032; the triangle is kept for a future family)_. Port shapes are sized so they _look_ the same size: **equal area**, derived from the square's side `s`. Circle diameter = 2s/√π ≈ 1.13 s; equilateral triangle side ≈ 1.52 s (height ≈ 1.32 s), centered on its centroid. Ports have no border, so the box is the visible fill. The square is 8 px.
- **Why:** The owner's request: the shapes looked too big and unequal. Designers know that equal boxes don't look equal (a square reads biggest), and compensate optically, like type overshoot. Google's Material icon keylines pair an 18 dp square with a 20 dp circle (≈ 1.11×, close to equal area).
- **Where:** the rule and the constants are in `src/ui/diagram/geometry.ts` (`PORT_SQUARE_SIDE` and the derived sizes). To resize ports, change only the square.
- **Sources:** [Material Design system icons](https://material.io/design/iconography/system-icons.html), [Overshoot (typography)](<https://en.wikipedia.org/wiki/Overshoot_(typography)>), [Optical effects in user interfaces](https://iconscout.com/blog/optical-effects-in-user-interfaces).

## D025: Inputs that accept the wire being dragged light up (2026-12-06)

- **Decision:** While the player drags a wire from a port, every port that would accept it shows a pulsing halo in its protocol color. A port qualifies only if it has the same protocol (shape) and the wiring rules allow the wire. So an input that's already wired, a second Postgres cluster, or another website's app server stays dark. Dragging backwards from an input lights up the matching outputs the same way.
- **Why:** The owner's request: make it easy to see where a wire can go.
- **Implementation details:** the halo is a separate circle behind the port, because the triangle's clip-path would cut off a glow on the port itself. With "reduce motion" turned on in the OS, it doesn't pulse.

## D026: Delete a wire with an "×" next to the cursor (2026-12-06)

- **Decision:** Clicking a wire shows a small round "×" button next to the cursor, with no text. Clicking it deletes the wire. Clicking elsewhere, or pressing Escape, hides it. Selecting a wire and pressing Delete/Backspace still works too.
- **Why:** The owner's request: there was no visible way to delete a wire.
- **Implementation details:** the button sits 14 px up and to the right of the click point and follows the wire when panning or zooming.

## D027: Wires end at the center of the port shape (2026-12-06)

- **Decision:** A wire runs from the center of the source port's shape to the center of the target port's shape (the centroid for the triangle), not to the edge of the shape. Ports are drawn on top, so the line goes into the shape.
- **Why:** The owner's report: wires stopped at the border of the triangle.
- **Implementation details:** a custom React Flow edge (`src/ui/diagram/WireEdge.tsx`) uses the same port points as the packets (`geometry.ts`), so packets ride exactly on the wire.

## D028: Saves: silent autosave, and export/import with three options (2026-12-06)

- **Decision:**
  - **Autosave, resume silently:** the world is saved in the browser automatically; a page refresh puts the player back exactly where they were. Reset still loads the starter world.
  - **A save is the whole world:** topology and everything live (nodes up or down, Postgres roles and failover timers, health check state, packets in flight, RNG), so resuming continues exactly.
  - **Export** has three options: **copy to clipboard**, **save in the browser** (any number of named saves), **download a file**. **Import** mirrors them: load a browser save (or delete one), paste text, upload a file.
- **Why:** The owner's choices: save and resume, for example across a page refresh, and move saves around freely.
- **Implementation details:**
  - Versioned JSON (`format: "ops-tycoon-save"`, `version: 1`), checked on import: a broken or foreign file gives a readable error instead of crashing.
  - Autosave every 5 s while the tab is visible, and when the tab is hidden or closed. All tabs share one autosave, so a tab that has only been in the background never writes it.
  - Default save name: first website and date ("metroleaf.app 2026-12-06 16:47"), also used for the file name.
  - Game speed and the help popup aren't part of a save. Loading replaces the current world without asking.
  - Code: `src/sim/save.ts` (format, pure), `src/ui/saves.ts` (browser storage), `src/ui/panels/SaveMenus.tsx`.

## D029: Loading a world closes the open panels (2026-12-06)

- **Decision:** Loading a world closes what belonged to the previous one: the inspector card (and the node selection) and a wire's "×" button. This applies to loading a save, and also to Reset and Clear, which load a world too. The help popup stays as it is.
- **Why:** The owner's request: after loading, an app's details stayed open even though it was a different world.
- **Implementation details:** the engine bumps `worldGeneration` whenever a whole world is loaded; the UI reacts with `useOnWorldLoaded`.

## D030: Research notes per real-world component (2026-12-06)

- **Decision:** Every component that imitates real software gets a markdown file in `docs/research/` with what is known about how that software is used in real life: topologies (active-active, active-passive, replicas...), replication, failover, typical defaults and failure modes, with source links. Sessions read it before modeling the component and add new findings to it.
- **Why:** The owner's request: future sessions shouldn't redo the same research, and the notes avoid realism mistakes.
- **Implementation details:**
  - These files are facts, not design decisions. Gameplay ideas built on them still go through `IDEAS.md`.
  - Numbers not checked against a source are marked _(unverified)_.
  - First files: `postgres.md`, `redis.md`, `load-balancer.md`, `dns.md`, indexed in `docs/research/README.md`. The rule is in `CLAUDE.md`.

## D031: Postgres clusters by linking, and manual failover (2026-12-06)

- **Decision:**
  - **Linking builds clusters** (I-113): a Postgres node shows a diamond ◆ on its right side when hovered. Dragging it onto another Postgres (anywhere on that node) makes that node a replica of the dragged-from cluster. This replaces D022's "type the same name".
  - **Lines are real replication streams** (owner's choice, 2026-12-06): each cluster is drawn as a star, a dashed line from its **primary to each replica**, like Patroni pointing every replica at the leader. Dragging from a replica still attaches the new node to the primary. After a promotion the lines **re-point to the new primary**. Deleting a line detaches that replica from the cluster.
  - **Floating line ends** (owner's choice): lines run between the two nodes and stop at each node's border, on the side facing the other node, so they never look odd wherever the nodes are. The diamond is only for starting a drag. Unlike wires (D027), replication lines don't end on a port shape.
  - **Failover is manual** (I-112 #4): there is no automatic failover. When a primary dies, writes fail until the player clicks **Promote** on a replica. Automatic (Patroni-like) failover comes back later as an upgrade.
  - **An app finds the primary through its wires**: an app server's Postgres wires are like a libpq connection string with several hosts and `target_session_attrs=read-write`. Writes go to whichever wired node is the primary now, so after a promotion an app not wired to the new primary can't write.
  - **A repaired former primary comes back as a replica**, as if the player rewound it (`pg_rewind`) and set it up as a replica while fixing it. Split-brain is left for later (I-116).
- **Why:** The owner's choices (2026-12-06): drawing replication is clearer than matching names, and each line should be a real stream from the primary; doing the failover is gameplay and automating it is a later upgrade; wiring per node is the realistic multi-host connection string.
- **History:** the first version stored undirected "same cluster" links exactly where the player drew them, with a diamond at the top and bottom of each node. The owner then asked to drag from primary to replica, then to draw the star from the primary, a single diamond with floating ends, and the diamond on the right side.
- **Settled during implementation (to review):**
  - Only the node dropped onto changes cluster; the rest of its old cluster stays put. It becomes a replica if the cluster has a primary (re-cloned, like `pg_basebackup`).
  - Linking a node to its own cluster is refused, and so is a link or unlink that would leave an app server wired to two clusters (the line's × is greyed, with the reason as its tooltip).
  - A detached replica keeps running as a read-only standby in a cluster of its own until promoted.
  - If a cluster has no primary (e.g. it was deleted), its lines are drawn from its first member so it still reads as one group.
  - Promote on a replica while the primary is running is a **switchover**: the old primary becomes a replica.
  - Wiring an app to a database of another cluster is refused ("link this database to it first").
  - The cluster name stays as an editable label (renames the whole cluster).
  - A node that would accept the link being dragged pulses with a purple outline (like D025's halos).
  - The status bar alert says "primary down, writes are failing. Promote a replica."
- **Implementation details:** membership is the nodes' `cluster` name; replication lines are derived (`replicationLinks` in `clusters.ts`), not stored, and shown as React Flow edges attached to invisible center handles. The drag is custom (`linkDrag.ts`, `LinkDragLayer.tsx`), not a React Flow connection, so the drop target can be the whole node. The diamond is the square turned 45° (same area, D024). Saves are now version 3; versions 1 and 2 are migrated.

## D032: Port shapes by family, color per component (2026-12-06)

- **Decision:** Port shapes are shared by **family** instead of one per protocol: **circle for HTTP** requests, **square for data stores**, so **Redis is now a square like Postgres**. Each port keeps its component's color (purple Postgres, red Redis). Wiring still checks the exact protocol: a Redis output doesn't fit a Postgres input. The diamond stays the replication link (D031).
- **Why:** The owner's idea (I-117): there won't be a shape for every protocol, so shapes have to be reused, grouped by what the component is. Color already tells protocols apart.
- **Supersedes:** the per-protocol shapes of D023 and the Redis triangle of D024. The equal-area sizing of D024 stays, and the triangle is kept for a future family.
- **Not decided yet:** which family gets which shape next (message queues, search). Proposed in I-117.
- **Implementation:** `PortFamily` and `FAMILY_SHAPE` in `src/ui/presenters/componentStyle.ts`; each protocol names its family.

## D033: Components run on VMs, shown in a separate infrastructure view (2026-12-06)

- **Decision:** Components run on **VMs**, and VMs have events of their own (the owner's idea, I-118). VMs are shown in **two views**: the diagram stays the **logical view** (components and wires, as today), and a toggle switches to an **infrastructure view** that shows the VMs and what runs on each.
- **Why:** The owner's choice (I-118, option C). VMs add shared fate (one host dies, everything on it dies) without crowding the logical diagram, and the infrastructure view is the natural home for Kubernetes nodes and pods later.
- **Not decided yet** (still proposed in I-118): when components may share a VM, which VM events exist, VM sizes and capacity, how the infrastructure view looks and works, and everything about Kubernetes.

## D034: VMs can be shared from the start; both views are working views (2026-12-06)

- **Decision:** Several components can run on the **same VM from the start**. Early on, the game **encourages a single VM** (like a first VPS running app and database together); spreading out comes as the player feels shared fate.
- **Player experience** (the owner's requirement):
  - The **logical view** stays where the player **creates components and wires them**, as today.
  - The **infrastructure view** is a working view, not just a display: the player **sees** the VMs and what runs on each, **acts** on them, and **moves components between VMs**.
- **Why:** The owner's choice (I-118 question 2): the realistic start is one box running everything, and the player has to be careful about the experience in both views.
- **Not decided yet** (proposed in I-118): whether the host can be chosen from the logical view (the owner said "maybe"), where a new component goes by default, which actions exist on a VM, and how "encouraged" works before there is an economy.

## D035: Pick the host when placing a component (2026-12-06)

- **Decision:** When the player drops a new component in the logical view, a **host picker** asks which VM it runs on: one of the existing VMs, or a new VM.
- **Why:** The owner's choice (I-118 question 3, option c, over a silent default VM or a new VM each time): placement is explicit, so the player always knows what shares a VM.
- **Not decided yet** (proposed in I-118): what the picker looks like and how existing saves migrate. _What it preselects and changing the host from the card: settled by D036._

## D036: Host picker details, and changing the host from the card (2026-12-06)

- **Decision:**
  - The host picker **preselects the VM used last**, so putting everything on one VM stays a single click. _Superseded by D050: "Auto" is preselected._
  - **"New VM"** is the **last** option in the list.
  - **Escape cancels** the placement (no component is added).
  - A component's **card** lets the player **change its host** later, as a shortcut for moving it in the infrastructure view.
- **Why:** The owner accepted the proposal (I-118 question 3). Preselecting the last VM makes "a single VM is encouraged" (D034) the path of least resistance without hiding the choice (D035).
- **Not decided yet:** the picker's look, and what a move does to a running component (restart with brief downtime, or a live migration), which is I-118 question 4.

## D037: Moving a component to another VM is instant, for now (2026-12-06)

- **Decision:** Moving a component to another VM (from the infrastructure view or its card, D036) is **instant**: no downtime, and requests keep being served.
- **Why:** The owner's choice (I-118 question 4). Player actions taking time is a separate, later topic: the owner wants delays **later**, both for moves and for other actions such as Repair (I-119).
- **Known simplification:** in reality a move is a stop, a setup on the new host and a start (or a live migration).

## D038: VM actions in the infrastructure view (2026-12-06)

- **Decision:** In the infrastructure view the player can:
  - **Create** a VM: an empty VM appears, ready to receive components.
  - **Move** a component by dragging it onto another VM (instant, D037).
  - **Kill** a VM: everything on it goes down (shared fate). **Repair** brings the VM back with its components.
  - **Delete** a VM, only when it's **empty**: the player moves its components out first, so a database can't be deleted by accident.
  - **Rename** a VM.
- **Why:** The owner accepted the proposal (I-118 question 4): a small set that matches today's components and teaches shared fate.
- **Later:** reboot waits for action delays (I-119), and resizing for a capacity model.

## D039: First VM implementation choices (2026-12-06)

- **Decision** (the owner's answers before implementing D033 to D038):
  - **Starter world: a realistic mix of VMs.** The load balancer and each app server have a VM of their own, Redis shares a VM with one app server, and **both Postgres nodes share one VM**: a hidden trap the player can discover (killing that VM loses the whole cluster).
  - **Infrastructure view: free VM boxes.** Each VM is a box the player drags anywhere on a canvas with the same pan and zoom as the diagram. Its components are chips inside it; dragging a chip onto another VM moves the component. Wires are not shown there.
  - **Host picker: a popover at the drop point.** It lists the VMs (the last used one preselected, Enter confirms), then "New VM"; Escape cancels.
  - **Websites don't run on VMs.** A website is the traffic source (its users), not a server. The load balancer, app servers, Redis and Postgres do.
- **Why:** The owner's choices (2026-12-06). The mixed starter teaches shared fate from the first game instead of hiding VMs.
- **Settled during implementation (to review):**
  - The view toggle is a **Logical / Infrastructure** button pair in the top bar. In the infrastructure view, the palette is replaced by a **New VM** tile.
  - A component whose VM is down shows a **"db-1 down"** badge and a **Repair VM** button on its node; its card says so too, with the same button. Repairing a VM doesn't revive a component that was killed on its own (its chip says "crashed").
  - Deleting a component leaves its VM (possibly empty). VMs can't be deleted with the keyboard, only from their card.
  - Older saves get **one VM per component** (`vm-1`, `vm-2`...), laid out on a grid, so they behave as before.
  - With no VM used yet, the picker preselects the **first VM of the list** (sorted by name). The last used VM is remembered until the page reloads. A click outside the picker cancels, like Escape.
  - Clicking a VM opens a card next to it, like a component's (D018): its name (editable, hostname rules: lowercase letters, digits and "-", unique), what runs on it, Kill/Repair, and Delete (greyed out with the reason while the VM isn't empty).
  - New VMs go in the first free slot of a grid in the infrastructure view. That view shows no wires and no packets.
- **Implementation details:** `src/sim/vms.ts` (`isRunning`: the process is up and its VM is up), commands `createVm`, `renameVm`, `moveVm`, `setVmUp`, `removeVm`, `setHost`, and a `host` on `addNode`. Saves are version 4; version 3 and older are migrated.

## D040: A website sends its requests round robin to everything it is wired to (2026-12-06)

- **Decision:** A website wired to several targets (for example two load balancers) spreads its requests across them in turn, like a domain with several A records (DNS round robin). There is no failure handling: a dead target keeps receiving its share, and those requests fail there (`nodeDown`).
- **Why:** The owner's idea (I-120, option A). A second load balancer used to be ignored. Real sites do this (an ALB's DNS name returns several IPs; self-hosted: two A records). Option A was chosen over client retry (B) and TTL-sticky groups (C), which stay proposed; it's simple and makes a dead entry point visibly costly.
- **Implementation details:** a `roundRobinCursor` on each website (`systems/traffic.ts`), per request rather than per client. Saves keep version 4; a website without a cursor starts at 0 when loaded.
- **Amended (owner request, 2026-12-06):** strict alternation sent visible salvos to one target then the other (resolver groups sharing the same cursor phase). Each request now comes from a **random** user's resolver group and picks a **random** record among those cached (seeded RNG, so still deterministic). The spread stays even on average; the cursors are gone.

## D041: DNS TTL on the diagram: the wire is the record, stale traffic is a ghost path (2026-12-06)

- **Decision:** When DNS TTL is modeled, a website's wire **is its DNS record**. Deleting it removes the record at once; a faded dashed "cached" line with a countdown stays while cached clients still send to the old target, and disappears after the TTL. Users are split into resolver groups that refresh at staggered times, so a removed target's share drains linearly over the TTL, and a new wire's share ramps up the same way. Deleting the target node itself makes the cached traffic fail until the TTL expires.
- **Why:** The owner's choice (I-121, option A). It matches reality (the record is gone, the traffic isn't) and makes the lesson visible ("I deleted the record, why do I still get traffic?"). Rejected: keeping the wire in a "deleting" state (it would say the record still exists) and showing nothing.
- **Not decided yet:** where the TTL is set and its values, and when this is built. Not implemented; D040's per-request round robin stays until then. (Later settled: D044, D045; implemented with D045.)

## D042: A DNS provider outage is what makes a long TTL worth it (2026-12-06)

- **Decision:** The cost of a short TTL is a **DNS provider outage** incident: the authoritative DNS goes down, resolver groups whose cached answer is still valid keep reaching the site, and each group fails as its cache expires (D041's staggered groups). A long TTL rides out the outage; a short one makes the site disappear fast.
- **Why:** The owner's choice (I-122). It's the strongest real reason for long TTLs (the 2016 Dyn attack) and it fits the game's incidents ("it's always DNS"), while query cost and latency need systems the game doesn't have yet.
- **Not decided yet:** (trigger and fixed duration: D043) where the TTL is set and its values, and whether query cost or latency come later as extra counterweights. Not implemented.

## D043: The player triggers the DNS outage with a button, for now (2026-12-06)

- **Decision:** In the sandbox, the DNS provider outage (D042) is started by the player with a button, the same way they kill a VM or a component. It is not random.
- **Why:** The owner's choice. The game is a free sandbox (D007) with no incident system yet; a button lets the player test their TTL on purpose. Random or scheduled outages can come with the incident system.
- **The button lives in the website's card** (owner's choice): the outage hits that website's DNS only. Simple, and no new component. A shared DNS provider node (one outage hitting several websites, a second provider as the fix) stays proposed in I-122.
- **The outage lasts a fixed duration** (owner's choice), then DNS answers again on its own; the player can't end it early, like a real provider outage they don't control. Rejected: the player ending it with a Repair-like button.
- **Duration: 5 minutes** (owner's choice), counted in DNS time (D045) like the TTLs it's compared with, so it lasts 30 s at 1×. With the presets (D044), 60 s drops the site within seconds, 300 s drops users progressively until the end, 600 s and 900 s ride it out.
- **Settled during implementation (to review):** the button reads **"DNS provider outage"** under the TTL slider, with "Lasts 300 s (30 s here)"; during the outage it's disabled and the card counts down ("Back in 220 s (22 s here)"). The website node shows a **"DNS down"** badge. Requests that can't resolve fail at the website (`dnsFailure`), so it flashes red. A group whose cache expired during the outage asks again on its next request once it's over (no negative caching of the failure, no serve-stale).
- **Implementation details:** `dnsOutageRemaining` on the website, command `startDnsOutage`, `SIM_CONFIG.dns.outageSeconds`, in `systems/dns.ts`.

## D044: DNS TTL presets: 60, 300, 600 and 900 s (2026-12-06)

- **Decision:** A website's TTL is picked from four presets: **60 s, 300 s, 600 s, 900 s**. Real values, not compressed. Waiting for them is handled by speeding up simulated time, not by shortening them (owner direction; how is in I-123).
- **Why:** The owner's choice. These are the common real values for records that may move (research/dns.md), and they give the outage (D042, D043) a range to compare against.
- **Not decided yet:** the default preset, the outage duration (it should fall inside the range so some presets ride it out and some don't), and how time is accelerated (I-123).

## D045: DNS TTL timers run 10× faster than the rest of the simulation; a slider sets the TTL (2026-12-06)

- **Decision:**
  - **DNS time is compressed 10×** (I-123, option C): TTL countdowns (cache expiry, D041's drain and ramp-up) advance 10 simulated seconds per simulated second. A 900 s TTL drains in 90 s at 1× speed. Packets, health checks and everything else keep real timings. The TTL is still shown and set in real seconds (D044).
  - **The website's card has a TTL slider** whose stops are the D044 presets (60, 300, 600, 900 s).
- **Why:** The owner's choice: the player shouldn't wait 15 minutes, and speeding up only the DNS timer keeps the rest of the diagram readable at 1×. Chosen over higher global game speeds (A) and a skip-ahead button (B). The factor starts at 10× and may be tuned.
- **Default TTL: 300 s** (owner's choice, a common default).
- **Not decided yet:** whether failover timers (automatic failover, health-check-based DNS) get the same compression later (owner's suggestion, in I-123), and the outage duration (later: 5 min, D043; built).
- **Settled during implementation (to review):**
  - Users are split into **20 resolver groups**, refreshing at staggered times; each request comes from a random group and picks a random cached record (D040 as amended).
  - **No negative caching:** a group with nothing cached asks again on its next request, so a brand-new website's first wire gets traffic at once; only a change to existing records waits for the TTL.
  - A TTL change reaches each group at its next refresh (real behavior), so lowering 900 s to 60 s still takes up to 90 s to fully apply.
  - The ghost path's label reads **"cached · 270 s"**: the time left, in DNS seconds (it drops 10 per second at 1×). It can't be clicked or deleted. No marker shows a new wire ramping up.
  - A cached record pointing at a **deleted** server: those requests fail at the website (`connectionFailed`), and no ghost path is drawn (there's nothing to draw to).
- **Implementation details:** `src/sim/systems/dns.ts` (`expireDnsCaches` runs before traffic spawn, `resolveNextTarget`, `staleRecords` for the UI), `SIM_CONFIG.dns`, command `setWebsiteTtl`, `StaleEdge.tsx` in the diagram, the slider in the website's card. Saves keep version 4; websites from older saves get the default TTL and fresh caches.

## D046: Apps read from the Postgres primary by default (2026-12-06)

- **Decision:** An app server sends its Postgres reads (cache misses included) to the cluster's **primary**, like its writes. Replicas are hot standbys kept for failover; they serve no traffic. When the primary is down, reads fail too until the player promotes a replica.
- **Why:** The owner's call: sending reads to replicas needs the application to be built for a read/write split (or a proxy in front), and it's a conscious decision with its own trade-offs (replication lag, stale reads). It belongs with the different Postgres setups (I-112 #3, #11), not in the basic scenario.
- **Supersedes:** the "reads try a replica, then the primary" routing from D021/D031.

## D047: Layer 4 and layer 7 load balancers, and choice popups in the palette (2026-12-06)

- **Decision:**
  - **Two load balancer kinds.** Layer 7 is today's load balancer: it reads HTTP and routes by Host (D021). Layer 4 forwards connections without reading them, like AWS NLB or HAProxy `mode tcp`: it can't see the website, so it round-robins over every backend, and a request that lands on another website's app server fails there (unknown host).
  - **Layering** (extended by D048): a layer 4 load balancer may be wired to app servers, to layer 7 load balancers and to other layer 4 ones (DNS → L4 → L7 → apps, a common real setup). A layer 7 one forwards to app servers only. Wires that would make a loop are refused.
  - **Palette popups:** a tile with several kinds opens a popup just above it when clicked, and the chosen kind is dragged from the popup onto the diagram. The load balancer tile always has two (Layer 4, then Layer 7). The app server tile has one per website: with a single website it's dragged directly. The website tile is called **"New website"**.
- **Why:** The owner's request (2026-12-06), with the choices made in the conversation: blind spreading teaches why L7 exists; L4 in front of L4 and L7 matches real layering; dragging from the popup keeps the palette's drag gesture.
- **Settled during implementation (to review):**
  - Existing load balancers (saves, starter scenario) are layer 7.
  - Nodes show an `L4` or `L7` badge; the default label stays "Load balancer N".
  - A layer 4 load balancer health-checks its backends the same way (a TCP check: is it running).
  - The popup closes on Escape, a click outside the bar, or after a drag.
  - Simplification: the game's L4 balances each request; a real one balances each TCP connection.

## D048: Any load balancer can front any other (2026-12-06)

- **Decision:** A layer 7 load balancer can also be wired to load balancers, layer 4 or layer 7, not only to app servers. A load balancer behind a layer 7 one is a backend for **every website**: it joins the round robin next to the app servers that match the request's Host. Loops are still refused.
- **Why:** The owner's request and choices (2026-12-06): chaining is a real setup (e.g. an nginx proxying to an NLB), and keeping the routing simple (no looking through the chain for the website) is enough for now.
- **Supersedes:** D047's "a layer 7 one forwards to app servers only".

## D049: Palette hints: a "drag it" tip on click, and the popup opens on drag (2026-12-06)

- **Decision:** Clicking a tile that places something, or an entry of a choice popup, shows a small tip above it: "Drag it onto the diagram". Starting to drag a tile with several kinds (D047) opens its choice popup instead, so the player then drags the kind they want.
- **Why:** The owner's request (2026-12-06): a click that does nothing isn't clear, and dragging a multi-choice tile was not intuitive.
- **Settled during implementation (to review):** the tip lasts 2 seconds and has no arrow; the drag on a multi-choice tile is cancelled (nothing is carried) when the popup opens.

## D050: "Auto" host: the picker's first option places on a random running VM (2026-12-06)

- **Decision:** The host picker's first option is **Auto**, and it is preselected. It places the component on a random VM that is up, or on a new VM if none is up. The other VMs follow, then "New VM" last. _Since D200, it is called Random, and New sits beside it._
- **Why:** The owner's request and choices (2026-12-06): a quick default that doesn't make the player think about hosts, while still putting components on existing machines.
- **Supersedes:** D036's "preselect the VM used last". The UI no longer remembers the last used VM.
- **Implementation details:** the draw happens in the engine (`host: 'auto'` in `addNode`) with the world's seeded RNG, so it stays deterministic.

## D051: MySQL, and websites whose apps need a SQL engine and maybe Redis (2026-12-06)

- **Decision:**
  - **MySQL** is a new database. It works like Postgres (D031): nodes are linked into clusters, one source (the primary) serves the apps, replicas stand by, and the player promotes a replica by hand. MySQL's own words are used: "source" for the primary, `STOP REPLICA; RESET REPLICA ALL` for promote. Postgres and MySQL nodes can't be linked to each other.
  - **App needs.** Each website's application needs **Postgres or MySQL**, and uses **Redis** in one of three ways:
    - not at all;
    - **as a cache**, which is optional: reads try Redis first, and a miss or a missing Redis falls back to SQL;
    - **as a data store**, which is required: a share of the requests (sessions, carts, queues) has its data only in Redis, so those fail without it. The rest goes to SQL.
  - All of a website's app servers run the same app, with the same needs.
  - **Wiring:** a wire from an app server to the other SQL engine, or to Redis when the app doesn't use Redis, is refused with a message.
  - **Random for now:** a new website's needs are drawn at random: MySQL or Postgres 50/50; Redis as a cache 50%, as a data store 25%, not used 25%. Later scenarios and a story mode will script apps with given needs.
  - **Palette:** Postgres and MySQL share one **SQL** tile, with a popup (D047). Redis keeps its own tile, so future NoSQL stores (MongoDB...) aren't mixed with SQL.
- **Why:** The owner's request and choices (2026-12-06): different apps have different needs, which gives each website something to get right. The Redis modes match real use: a cache can be lost, a session store can't.
- **Settled during implementation (to review):**
  - The share of requests whose data lives in Redis, for a data store app: 30% of reads and writes (`SIM_CONFIG.redis.storeShare`).
  - A cache app skips a Redis that is down and reads from SQL. It doesn't wait for a timeout first.
  - A data store app doesn't also use Redis as a cache.
  - The starter website, and websites from older saves: a Postgres app with a Redis cache, so they behave as before.
  - An app server shows only the outputs its app uses: its SQL engine, then Redis if the app uses it. Without a website, it shows all of them.
  - A website's needs appear as its node's subtitle ("MySQL + Redis cache"), and as a sentence in its card and in its app servers' cards. The node is too narrow for the subtitle next to the domain, so it is usually cut off; hovering it shows it whole. An app server's output ports also show its app's needs.
  - MySQL looks orange (tag `MY`); the SQL tile's tag is `SQL`.
  - Cluster names are unique across both engines (cluster-1, cluster-2...).
  - The status bar alert says "queries are failing", which is true since D046.

## D052: Each website's data lives in its SQL cluster, created on first connection (2026-12-06)

- **Decision:**
  - Each website has **its own database** (named after the website) in one SQL cluster (Postgres or MySQL, D051). Replication copies it to every replica of that cluster.
  - The database is **created on first connection**, as an app's migrations would do: the first cluster that the website's app servers reach becomes its **home**.
  - Its **size grows with the website's writes**.
  - Wiring the website's app servers to another cluster later doesn't move the data: requests sent there fail with the engine's real error (Postgres: `FATAL: database "shop_xyz" does not exist`; MySQL: `ERROR 1049 (42000): Unknown database 'shop_xyz'`).
- **Why:** The owner's idea (2026-12-06): data belongs to an app and grows over time, so an app can't just be plugged into another database. It also prepares data loss, lost writes on failover and migration (I-126 to I-128). Option A of I-125 was chosen because it's how apps really behave and adds nothing to click.
- **Still open (I-125):** several websites on one cluster, growth rate and unit, what the size affects, a database present in two clusters, and whether Redis used as a data store (D051) holds data the same way.
- **Implemented (2026-12-06, with D053 to D060), settled during implementation (to review):**
  - Each SQL node stores its own copy of its databases (`databases` on the node, `src/sim/databases.ts`). Every write grows the copy on every member of the cluster, even a member that's down: with no replication lag yet, it simply catches up.
  - The database name comes from the website's domain: `shop-xyz.io` becomes `shop_xyz_io` (lowercase, digits, `_`, at most 63 characters, `db_` in front if it would start with a digit).
  - "Created" is a flag on the website. An app rewired to a cluster that holds an **old copy** (left by a split, D060) works, on that old data: the data is there, so the real engine wouldn't complain.
  - A deleted website's database stays on its cluster, listed as "deleted website".
  - The website card shows its database name, the cluster it's on and its size, or "Not created yet". An app server's card warns when its cluster lacks its website's database and shows the engine's error line.
  - The start size is drawn on a log scale, like the multipliers. Websites from older saves get the middle of the range (about 22.6 MB) and ×1 traits. The starter website has ×1 traits, so it behaves as before.

## D053: Logical databases inside a SQL server, shared by several websites (2026-12-06)

- **Decision:**
  - A SQL cluster (Postgres or MySQL) holds **logical databases**, as a real server does. They are a concept of their own in the game, not just a property of the website.
  - Each logical database belongs to one website (D052) and has its own size.
  - **Several websites can share one cluster:** each has its own logical database in it. They share the cluster's nodes, so they go down together.
- **Why:** The owner's choice (2026-12-06), answering I-125 question 2. Sharing a server is how small companies really run, and it gives a reason to split databases out later (migration, I-128). Logical databases match the real model (`CREATE DATABASE`, `\l`, `SHOW DATABASES`) and give later features one thing to act on: size, backup, restore, migrate, drop.
- **Still open (I-125):** how logical databases are shown and what the player can do with them, the growth rate and unit, what the size affects, a database present in two clusters, and Redis as a data store.

## D054: Logical databases are listed in the cluster's card (2026-12-06)

- **Decision:** the card of a SQL node (Postgres or MySQL) lists its cluster's logical databases (D053), one line each: name, owning website, size. Nothing is added on the node itself.
- **Why:** The owner's choice (2026-12-06), answering I-125 question 6 ("where"). The card is where a node's details already live (D018), and it keeps the diagram uncluttered.
- **Still open (I-125 question 6):** whether the built-in system databases are listed too, and what the player can do with a database.

## D055: The cluster card also lists the built-in system databases, greyed out (2026-12-06)

- **Decision:** the database list (D054) also shows each engine's built-in databases, greyed out and owned by no website. Postgres: `postgres`, `template0`, `template1`. MySQL: `mysql`, `information_schema`, `performance_schema`, `sys`. They exist in every cluster from the start and never grow.
- **Why:** The owner's choice (2026-12-06), from I-125 question 6. Realism: a DevOps engineer expects to see them in `\l` or `SHOW DATABASES`. Greyed out so the websites' databases stand out.
- **Settled during implementation (to review):** they show no size, just "system" in the size column.

## D056: No player actions on logical databases for now (2026-12-06)

- **Decision:** the database list (D054, D055) is read-only. Databases appear on first connection (D052) and the player can't create, drop, dump, restore or migrate them yet.
- **Why:** The owner's choice (2026-12-06), closing I-125 question 6. Actions come with the features that give them a purpose: backups and data loss (I-126), migration (I-128).

## D057: Databases start small and grow 10× faster; each app has a data-size and a write-share multiplier (2026-12-06)

- **Decision:**
  - A website's database starts **small** when it's created (D052), then grows with each write.
  - Data growth runs in **accelerated time, 10×**, like DNS timers (D045), and is shown as accelerated.
  - Each website's app gets two **random traits**, drawn when the website is created (seeded RNG, like D051's needs):
    - a **data-size multiplier**: how much data each of its writes adds;
    - a **write-share multiplier**: scales the share of writes (30% today, `writeRatio`), so some apps are read-heavy and others write-heavy. A write-heavy app also grows its database faster.
- **Why:** The owner's choice (2026-12-06), answering I-125 question 3. Real time is too slow to see growth in a session; 10× keeps it visible, as with DNS. Different apps having different data and traffic profiles gives each website its own character, as D051 does with needs.
- **Still open (I-125 question 3):** the start size, the bytes per write, and the ranges of both multipliers.

## D058: The numbers for database size and app traits (2026-12-06)

- **Decision** (completes D057):
  - **Start size:** 8 to 64 MB, times the app's data-size multiplier.
  - **Data per write:** 2 KB, times the data-size multiplier _(2 KB is an estimate of a row plus index and WAL overhead, unverified)_.
  - **Data-size multiplier:** ×0.25 to ×4, drawn on a log scale so ×1 is the middle.
  - **Write-share multiplier:** ×0.33 to ×2 on the 30% base, so 10% to 60% writes, log scale.
  - Websites from older saves get ×1 for both.
  - Example: 2,000 users with ×1 and ×1 grow about 430 MB per real hour at 10×; ×2 writes and ×4 size about 3.4 GB per hour.
- **Why:** The owner approved the proposed numbers (2026-12-06). Sizes start like a young app and visibly grow during a session; the ranges give clearly read-heavy and write-heavy apps without extremes.
- **Settled during implementation (to review):** the traits appear as a sentence in the website card's Application section: "30% of its requests are writes (balanced); each write adds about 2.00 kB of data." 20% or less is called read-heavy, 40% or more write-heavy. Sizes use binary units, like `pg_size_pretty` ("41.0 MB").

## D059: Database size is only a number for now (2026-12-06)

- **Decision:** a database's size (D057, D058) is shown in the cluster card and has no effect on the simulation yet. Effects come later, each with its own feature: disk full (I-112), backup and restore time (I-126), time to clone a new replica (I-119), migration time (I-128).
- **Why:** The owner's choice (2026-12-06), answering I-125 question 4. Data first exists and grows; its consequences are added one at a time.

## D060: Databases on cluster splits and joins (2026-12-06)

- **Decision:**
  - **Split** (unlinking nodes, D031): each side keeps a full copy of every database as it was at the split. The copies then grow apart. A website keeps its home cluster (D052); the other copy is a stale leftover, listed in that cluster's card.
  - **Join** (linking a node into a cluster, D031): the node takes the cluster's data and loses its own, as if re-cloned with `pg_basebackup`. A database that existed only on that node is gone.
- **Why:** The owner accepted the proposal (2026-12-06), answering I-125 question 5. It's what real Postgres and MySQL do: a replica holds every database, and re-cloning replaces a node's data.
- **Settled during implementation (to review):** the joining node copies the cluster's primary, or its first other member when it has none. A website's copy that its app servers don't use is marked "not in use" in the list.

## D061: Floating cards can be moved, and node cards pinned (2026-12-06)

- **Decision:** the player can drag a component's card (D018), a VM's card (D038) and the "How to play" card (D017) by their header to move them. Component and VM cards also have a pin button: a pinned card stays open when the selection changes, so several cards can be open at once. Its × closes it.
- **Details** (settled during implementation, kept by the owner on 2026-12-06): a moved card stays where it was dropped on screen instead of following its node when panning; an unmoved card still follows its node. Unpinning a card that isn't the selected one closes it. Moved positions and pins aren't saved: switching views forgets positions, and loading a world (D029) closes pinned cards. The last card clicked is drawn on top.
- **Why:** The owner asked for it (2026-12-06): cards could hide the part of the diagram the player wants to watch, and comparing two components meant clicking back and forth.

## D062: Clicking a wire shows its requests per second and a "Delete link" button (2026-12-06)

- **Decision:** clicking a wire opens a small popup next to the cursor with the requests per second sent over that wire in the last metrics window ("3 req/s") with a "Delete link" text button under it. It replaces D026's round "×"; the rest of D026 stays (Escape or clicking elsewhere hides it, Delete/Backspace still works).
- **Settled during implementation (to review):** the rate counts requests going from the wire's source to its target, so a cache miss going back from Redis to its app server isn't counted. A replication link shows only the button, since no requests travel on it. Per-wire rates aren't saved: they restart at zero after loading a world.
- **Why:** The owner asked for it (2026-12-06): to see how traffic splits across wires, and a labeled button is clearer than an "×".

## D063: Groups in the logical view are a view only, for now (2026-12-06)

- **Decision:** the player can group components in the logical view (I-129). A group is a **view abstraction**: it is kept in the save and drawn by the UI, but the simulation doesn't know about it. Members keep their own wires, VMs, state and failures; grouping changes what is drawn, not what happens.
- **Why:** The owner's choice (2026-12-06), answering I-129 point 1. It gives the abstraction without touching the engine. A group that is a real simulation object with a replica count (like an Auto Scaling group or a Kubernetes Deployment) stays for autoscaling or Kubernetes later (I-118).
- **Still open (I-129):** SQL clusters as groups (later). Decided since: D064 to D075.
- **Settled during the implementation of D063 to D075 (to review):**
  - Wiring or unwiring **one member** of an expanded group does it for every member, like the group's wire (keeps D064 true). Wiring a member to another member of the same group is refused.
  - The stack is drawn at the members' top-left corner; moving the stack, or dragging the expanded frame by its header, moves every member and keeps their layout.
  - A node joining a group (or a group merging into another) is placed under the lowest member, so the expanded frame reads as a column.
  - Grouping by selection also lets unwired nodes adopt the others' wires, like a drop (D069).
  - Feedback while dragging (D068's open point): the target gets a green outline with "Group with App 1", "Join …" or "Merge into …", or a red dashed one with the refusal reason; a member dragged outside its frame shows a red outline on the frame with "Leave …". A refused drop just moves the node.
  - A member dragged out of its frame only leaves, even when dropped onto something else; joining another group takes a second drag.
  - Over 10 members, the dots become a count like "8/12 up" (D066's open point). The front card has a ▸ chevron to expand; the frame header has a ▾ chevron at its top right, same place as the expand chevron (owner request), and double-clicking the header collapses. Double-clicking a stack expands it (on a node, double-click still kills or repairs).
  - Delete/Backspace doesn't delete a selected group; Ungroup is in its card. The card lists members with Repair (or Repair VM) for those down, but has no Kill: expand to kill one member.
  - The Group button appears in a bar at the top of the diagram while two or more items are selected; a refusal shows its reason there.
  - Default names: `<website> app`, `Layer 7 load balancer` or `Layer 4 load balancer`, `Redis`. Names are 1 to 40 characters.

## D064: Only identical components can be grouped, for now (2026-12-06)

- **Decision:** a group (D063) can only hold interchangeable members: the same component kind, the same settings (for app servers, the same website, D021) and the same wires in and out. Grouping components that differ is refused, with the reason (e.g. "app-2 isn't wired to Redis"). The group's ports then mean exactly what each member's ports mean.
- **Amended by D069:** a node with no wires at all can join and adopts the group's wires.
- **Why:** The owner's choice (2026-12-06), answering I-129 point 2: start strict. The owner plans to try something different later, such as allowing members that differ with a warning on the group (kept in I-129).

## D065: Wiring a group wires every member (2026-12-06)

- **Decision:** drawing a wire to or from a group (D063) adds that wire to each member; deleting the group's wire removes it from all of them. The group's wire is drawn once, with a "×N" label, and its popup (D062) shows the sum of the members' requests per second.
- **Why:** The owner accepted the proposal (2026-12-06), answering I-129 point 3. It keeps D064 true over time: the members stay identical, so the group's wires tell the whole story. In the simulation these are ordinary wires, one per member (D063).

## D066: A collapsed group looks like a stack of offset cards (2026-12-06)

- **Decision:** a collapsed group (D063) is drawn as its member's card with at most 2 offset copies behind it, whatever the member count, and a **×N** badge. Each member has a small health dot (green up, red down). When some members are down, one back card turns red; the front card turns red only when every member is down. Packets travel to the group node, and the failure flash (D016) plays on the stack.
- **Why:** The owner accepted the proposal (2026-12-06), answering I-129 point 4. The stack says "several replicas" at a glance without growing with the count, and the dots show partial outages.
- **Not decided yet:** how the dots read with many members (around 10 or more), for example a count like "8/12 up" instead. To settle when implementing.

## D067: A group expands in place, and its card lists the members (2026-12-06)

- **Decision:** a chevron on the stack (D066), or a double-click, expands the group in place into a dashed frame with the group's name, showing the real member nodes and each member's own wires. Collapsing folds it back into the stack. The group's card (D018) lists the members, each with its host VM and a Repair button, so common actions don't need expanding.
- **Why:** The owner accepted the proposal (2026-12-06), answering I-129 point 5. The player can always see what the abstraction hides, without leaving the logical view.

## D068: Creating a group: drag a node onto an identical one, or select and group (2026-12-06)

- **Decision:** the player creates a group in two ways:
  - **Drag and drop** (the owner's addition): dragging a node onto an identical node (D064), for example an app server onto another app server of the same website, groups them.
  - **Selection:** select several nodes (shift-drag a box or ctrl-click), then click the **Group** button that appears, or press Ctrl+G.
  - Either way, components that aren't identical are refused, with the reason (D064).
- **Why:** The owner accepted the selection proposal and added drag and drop (2026-12-06), answering I-129 point 6: dropping a thing onto the similar thing you want to group with is the most direct gesture.
- **Not decided yet:** the feedback while dragging (e.g. the target lighting up, like D025, or showing the refusal reason on hover). To settle when implementing.

## D069: An unwired node joins a group by adopting its wires (2026-12-06)

- **Decision:** dropping a node onto a group joins it. Dropping a node onto an identical node creates a group (D068). In both cases, a node of the same kind and settings that has **no wires at all** adopts the group's (or the target node's) wires and joins. A node that already has different wires is still refused, with the reason (D064), so nothing is silently rewired.
- **Why:** The owner's choice (2026-12-06), answering I-129 point 6. The most common case is a freshly placed app server dropped onto its website's group; refusing it would make the most natural gesture fail. It's like registering a new instance in a target group: it gets the same traffic and connections as its peers.

## D070: Ungrouping and leaving a group (2026-12-06)

- **Decision:** an **Ungroup** button in the group's card puts the members back on the diagram where they were, each keeping its wires. Dragging a member out of the expanded frame (D067) takes it out of the group, and it keeps its wires. When only one member is left, the group dissolves into a plain node.
- **Why:** The owner accepted the proposal (2026-12-06), answering I-129 point 6. A group is only a view (D063), so leaving it changes nothing in the simulation; a group of one means nothing.

## D071: A group has an editable name (2026-12-06)

- **Decision:** a new group gets a default name from its content, such as `shop-xyz app` (the ×N badge, D066, already shows the count). The player can edit it in the group's card, like a cluster name (D031). The name is shown on the stack and at the top of the expanded frame (D067).
- **Why:** The owner accepted the proposal (2026-12-06), answering I-129 point 7. Naming is what makes a group an abstraction the player can talk about.

## D072: Groups don't appear in the infrastructure view (2026-12-06)

- **Decision:** groups (D063) exist only in the logical view. The infrastructure view (D033) is unchanged: each member stays a chip on its own VM. Grouping components that share a VM is allowed.
- **Why:** The owner accepted the proposal (2026-12-06), answering I-129 point 8. A stack of three app servers on one VM looks redundant but dies with that VM; discovering it in the infrastructure view is the same kind of hidden trap as the shared Postgres VM (D039).

## D073: Any component kind can be grouped, under the same rules (2026-12-06)

- **Decision:** groups (D063) aren't limited to app servers: load balancers, Redis and app servers can all be grouped, as long as the members are identical (D064). Websites can't be grouped, since each one is unique. Postgres and MySQL nodes aren't grouped this way: they belong to clusters (D031, D051), whose grouping comes later as its own version.
- **Amended by D096:** Postgres, MySQL and Elasticsearch nodes can now be grouped, within one cluster.
- **Why:** The owner's choice (2026-12-06), answering an I-129 open question. D064's rule doesn't depend on the kind, and some groups are natural, such as two load balancers fronting the same app servers.

## D074: Groups don't nest, for now (2026-12-06)

- **Decision:** a group (D063) holds plain nodes only, never another group. Dropping a group onto an identical group (D064) merges them into one bigger group.
- **Why:** The owner's choice (2026-12-06), answering an I-129 open question. Nothing in the sandbox needs more than one level yet. Useful nesting (e.g. a region holding an app group and a load balancer group) would mix different members, so it belongs with the looser grouping the owner plans to try later (D064).

## D075: The save remembers whether each group is expanded (2026-12-06)

- **Decision:** groups (D063), with their members, name (D071) and whether each one is expanded or collapsed (D067), are kept in the save. After a refresh or a load, the diagram looks as the player left it.
- **Why:** The owner's choice (2026-12-06), answering the last I-129 open question. It fits the silent autosave and resume (D028), and node positions are already saved the same way.

## D076: DNS stays part of the website; the website card gets tabs, with a DNS tab (2026-12-18)

- **Decision:** DNS is not a separate component. It stays in the website: the users' side holds the recursive resolvers and their caches (D041's resolver groups), and the website's wire to its first component is the DNS record (D041). In the website's card, the details are split by **tabs at the top of the card**: an **Overview** tab (metrics, application, database, users) and a **DNS** tab (the TTL slider, D044, D045, and the DNS provider outage button, D043). The card's title, status and actions stay visible above and below the tabs.
- **Why:** The owner's choice (2026-12-18), discussing I-131. Real users never query the authoritative DNS provider: they ask their own resolver, which answers from its cache and only asks the provider on a miss. A DNS node on the diagram, between the users and the first component or beside them, would misdraw that path; the link already behaves like DNS (record + caches, ghost path while caches expire). The tabs keep DNS clearly separated in the card without a new node.
- **Rejected:** a DNS provider node beside the websites with an NS link (I-131 option B), and DNS inline on the request path (option C).
- **Settled during implementation (to review):** only the website card has tabs for now; the first tab is called "Overview" and opens by default; the tab resets to Overview when another node is selected; the DNS tab has two sections, "DNS TTL" and "DNS provider". Tabs follow the WAI-ARIA pattern (arrow keys, Home, End).
- **Implementation details:** `src/ui/panels/CardTabs.tsx` (reusable), used by `NodeDetails` in `Inspector.tsx`.

## D077: App needs move to the app server card, with whether each is met; the website card shows its profile (2026-12-18)

- **Decision:** the website card no longer shows what its application needs (D051) or where its database lives (D052). The **app server card** lists its application's **requirements**, each marked as met or not by its wires, with "required" or "optional" (a Redis cache is optional, a Redis store is required), and what it's connected to or what happens without it. The website card's Overview tab keeps the app's **profile**: read-heavy, balanced or write-heavy (D058), with an explanation (its write share, where writes and reads go, data added per write).
- **Why:** The owner's choice (2026-12-18). Needs are about the app running on a server and its wires, so the app server is where the player can act on them; the website is the users and their traffic.
- **Settled during implementation (to review):** a requirement is met when the app server is wired to that kind of node, even if the node is down right now; marks are ✓ (met), ✕ (required, not met) and – (optional, not met); the website node on the diagram still shows its needs as a subtitle ("Postgres + Redis cache"); the database's size and cluster are now only in the SQL nodes' database list (D056), and a missing database still shows as a warning in the app server card (D052).
- **Implementation details:** `appRequirements` and `appProfile` in `src/ui/presenters/nodePresenter.ts`.

## D078: Wires can be straight or curved, a display setting (2026-12-18)

- **Decision:** the player chooses how wires are drawn: **straight** lines, or **curved** like React Flow's preview while dragging a new wire (an S-shaped Bézier that leaves an output to the right and enters an input from the left). Everything on a wire follows the chosen shape: the wire, packets (at a steady speed), busy-hop lines and DNS ghost paths (D041). Replication links between SQL nodes (D031) stay straight.
- **Why:** The owner tried curved wires (I-132) and asked to keep them as an option (2026-12-18) rather than replace straight lines.
- **Settled during implementation (to review):** the setting is in a **Display ▾** menu in the top bar, between Clear and Export, as a Straight / Curved choice under "Wires"; it's a per-browser preference (like the help card being dismissed), not part of the world or its saves; **Curved is the default**.
- **Implementation details:** `src/ui/displaySettings.ts` (preference, `ops-tycoon:curved-wires`), `src/ui/diagram/wireCurve.ts`, `src/ui/panels/DisplayMenu.tsx`.

## D079: Replication packets: one per write, from the primary to each replica (2026-12-18)

- **Decision:** each write a SQL primary serves sends one **replication packet** along the dashed replication line to every running replica of its cluster: a WAL record for Postgres, a binlog event for MySQL. Reads send none, so a read-heavy app's lines stay quiet and a write-heavy one's are busy. The packets are the replication line's purple and aren't counted as served or failed. A replica that is down gets nothing, and packets on their way to it are dropped. Clicking a replication line shows the stream rate in the engine's words: `WAL 6/s` or `binlog 6/s` (like D062). Async replication only: nothing comes back to the primary and nothing waits.
- **Why:** The owner's choice (2026-12-18), option A of I-133. It matches reality: the change stream flows primary → replica record by record as commits happen (Postgres walsender, MySQL binlog dump thread), and only changes are logged (research/postgres.md, research/mysql.md). Lag and catch-up (B) and acknowledgements for sync or semi-sync replication (C) stay proposed.
- **Settled during implementation (to review):** the packets live in the engine (deterministic, saved with the world, so lag can build on them later); they take one hop time (0.45 s), like a request; a promoted replica streams to the former primary once it rejoins as a replica; "replication" is added to the status bar's color legend.
- **Implementation details:** `src/sim/systems/replication.ts` (`streamWrite`, `advanceReplication`), `state.replicationPackets`, `state.replicationRates` (by replica id), `replicationPoint` in `src/ui/diagram/geometry.ts`.

## D080: Replication packets are capped so the dots stay apart (2026-12-18)

- **Decision:** a replication line (D079) carries at most one packet per quarter of its length: a new packet leaves only once the previous one on that line has gone 25% of the way. A write streamed in between rides with the previous packet, which then stands for several writes (D008's sampling). The line's `WAL n/s` / `binlog n/s` rate still counts every write.
- **Why:** The owner's request (2026-12-18): with one packet per write, a busy line became a solid purple bar instead of separate dots.
- **Settled during implementation (to review):** the gap is 25% of the line (`SIM_CONFIG.replication.minPacketSpacing`), so at most 4 dots on a line, about 9 packets per second at the 0.45 s hop time; quiet lines (fewer writes than that) still show one packet per write.

## D081: Engine colors for replication; Postgres is blue; stream labels say "Replication" (2026-12-18)

- **Decision:** Postgres's color changes from violet to **PostgreSQL's logo blue, `#336791`** (its tag, border and ports). Replication lines (D031) and their packets (D079) take their engine's color: **blue for Postgres, orange for MySQL** (MySQL's existing accent). A replication line's popup reads **`Replication WAL n/s`** for Postgres and **`Replication Binlog n/s`** for MySQL.
- **Why:** The owner's choice (2026-12-18): each engine recognizable by its own color, and labels that say what the stream is.
- **Settled during implementation (to review):** the dashed rubber band while dragging a new replication link also takes the engine color; a selected replication line turns the focus color like a wire; the status bar's "replication" legend entry (D079) is removed, since the color now depends on the engine; the bottom bar's SQL tile stays violet. Known trade-off: MySQL's orange is close to the write packets' orange, and `#336791` is dark against the dark background.

## D082: Redis is its logo red (2026-12-18)

- **Decision:** Redis's color (its tag, border and ports) changes from a soft red to **Redis's logo red, `#FF4438`**, the red of the current (2024) Redis brand.
- **Why:** The owner's choice (2026-12-18), like Postgres's logo blue (D081): each component in its real brand color.
- **Settled during implementation (to review):** Redis's official brand page (brand.redis.io) couldn't be read, so the value comes from third-party brand palettes that agree on `#FF4438` for the current logo _(unverified against the official guidelines)_. The older logo's red, from Redis's April 2023 guidelines, is `#DC382C`. Known trade-off: it's close to the failure red (`#ef4444`) used for failed requests and pulses.

## D083: Elasticsearch is a search need of some apps, beside their SQL database (2026-12-18)

- **Decision:** search is a new app need, like Redis (D051): some websites' apps need Elasticsearch, drawn at random. A share of their reads become **searches** sent to Elasticsearch. Their writes still go to SQL, then the app **indexes** them into Elasticsearch too (a dual write). Elasticsearch is a search engine beside the database, not the source of truth.
- **Why:** The owner approved topic 1 of I-135 (2026-12-18). It's how Elasticsearch is used in real life (research/elasticsearch.md, "How applications use it"), and it gives apps a third kind of dependency next to SQL and Redis.
- **Not decided yet:** the odds of a new app needing search, the share of reads that are searches, whether a down Elasticsearch fails only searches or also the writes the app indexes, and topics 2 to 6 of I-135 (nodes and clusters, master election, shards and indices, node loss, packets). Not built yet.

## D084: Elasticsearch clusters: diamond link, default roles, master badge (2026-12-18)

- **Decision:** an Elasticsearch node joins a cluster by dragging the diamond onto another Elasticsearch node, the same gesture as SQL clusters (D031). Every node has Elasticsearch's **default roles**: master-eligible and data (it holds shards). The **elected master** shows a "master" badge. The cluster is drawn as **dashed lines from the master to every other node**, showing who leads; shard replication packets can ride them later. Dedicated master-only or data-only nodes come later.
- **Why:** The owner approved topic 2 of I-135 (2026-12-18). Default roles are what a node gets without `node.roles` and how small clusters run (research/elasticsearch.md); reusing the diamond keeps one gesture for every cluster. Real nodes are all connected to each other; lines from the master keep the diagram readable.
- **Not decided yet:** topics 3 to 6 of I-135. Not built yet.

## D085: Elasticsearch master election follows the real rules (2026-12-18)

- **Decision:** the elected master (D084) is chosen automatically, as in Elasticsearch 7+:
  - **Voting configuration:** the master-eligible nodes that vote, always an odd number; with an even number of nodes one is left out and shown as "not voting". When a node leaves, the configuration shrinks, but never below 3 (`cluster.auto_shrink_voting_configuration`).
  - **Election:** when the master is gone, the remaining nodes elect a new one only if they hold more than half of the voting configuration. The election takes well under a second.
  - **Detection depends on how the node died:** killing a node's process closes its connections, so the others notice at once; killing its VM leaves them waiting on timeouts: dead after 3 failed checks of 10 s, about 30 s, in real simulation time.
  - **No master** (not enough votes): indexing is rejected (`cluster.no_master_block = write`), searches still answer from the last known state. No split brain.
  - The 2-node trap follows from the rules: with 2 nodes only one votes, and losing it leaves no master; 3 nodes survive one loss, not two.
- **Why:** The owner approved topic 3 of I-135 (2026-12-18). These are the real rules and defaults (research/elasticsearch.md, "Cluster formation and master election" and "Fault detection"); the automatic election is the contrast with the SQL clusters' manual failover (D031).
- **Not decided yet:** which node is left out of an even voting configuration, and which node wins an election (the real choice is effectively random among the voters); topics 4 to 6 of I-135. Not built yet.

## D086: Elasticsearch indices and shards (2026-12-18)

- **Decision:**
  - A website that needs search (D083) has **2 or 3 indices**, names drawn at random from common ones (`products`, `orders`, `users`, `articles`, `reviews`, `comments`, `listings`) and prefixed with the website's name (`pixelcart-products`). Each search or indexed write targets one of them at random. An index is created on first use, like the SQL databases (D052).
  - Each index has **1 primary shard and 1 replica** (the real defaults). Replicas can be changed per index in the cluster card; primary shards stay at 1 for now (fixed at creation in reality; changing it means a reindex, later).
  - **Placement by the master, as real:** a replica never sits on the node holding its primary; copies are balanced across nodes, and a new node gets some copies moved onto it (rebalancing).
  - **Shown in the details, not on the diagram** (owner's input): a node's card lists the shard copies it holds (`pixelcart-products P` / `R`); replicas that can't be placed are listed as **unassigned** in the cluster card.
  - **Health per index** (green, yellow, red); the cluster's is the worst, shown on the master node and in the card.
  - Each indexed write grows the index, in data time like the SQL databases (D057).
- **Why:** The owner approved topic 4 of I-135 (2026-12-18), adding that a website has several indices and that shards stay out of the standard view. Defaults and placement rules are Elasticsearch's (research/elasticsearch.md, "Shards, allocation and health").
- **Not decided yet:** how health is drawn on the master node, the per-write size growth, topics 5 and 6 of I-135. Not built yet.

## D087: Elasticsearch node loss and recovery follow the real steps (2026-12-18)

- **Decision:**
  - When the master removes a dead node (D085 timing), every primary it held is replaced at once by promoting an in-sync replica elsewhere; those indices turn **yellow**.
  - Missing replicas wait **1 minute** (`index.unassigned.node_left.delayed_timeout`). A node back within the minute keeps its copies, which only catch up on missed writes.
  - After the minute, the master rebuilds each missing replica on another node by copying the **whole shard**, taking longer for bigger indices (D086); shown as **initializing**, then green. With no node able to take it, it stays **unassigned** (yellow).
  - An index whose primary is lost with no in-sync replica left is **red**: its searches and indexed writes fail. A returning node's copy becomes primary again; a deleted node's data is gone and the index starts again empty.
  - A dead master: election first (D085), then the same steps under the new master.
- **Why:** The owner approved topic 5 of I-135 (2026-12-18). These are Elasticsearch's real steps and defaults (research/elasticsearch.md, "Shards, allocation and health" and "Data replication").
- **Not decided yet:** the copy speed for a rebuild, a reindex from the database to refill an emptied index (later), topic 6 of I-135. Not built yet.

## D088: Elasticsearch packets (2026-12-18)

- **Decision:**
  - Apps are wired to Elasticsearch nodes like to SQL and spread requests round robin over them; the receiving node is the coordinating node.
  - Hops inside the cluster are drawn as straight node-to-node packets, like the SQL replication packets (D079), with no wire needed between each pair; a hop is skipped when the receiving node already holds the right copy.
  - **Indexing:** app → receiving node → the index's primary → all its in-sync replicas in parallel; the app's request is answered only once every replica has it (synchronous, unlike D079).
  - **Search:** app → receiving node → one copy of the index (1 shard, no merge), preferring the receiving node's own copy, otherwise the least busy one (a stand-in for adaptive replica selection).
  - Rebuilding a replica (D087) shows as a stream of packets from the primary to the new copy.
  - Packets are capped like the replication packets (D080).
- **Why:** The owner approved topic 6 of I-135 (2026-12-18). It's Elasticsearch's real request path (research/elasticsearch.md, "Data replication"), kept readable.
- **Not decided yet:** Elasticsearch's color (its logo has several), packet colors for searches. Not built yet.

## D089: Elasticsearch, details settled during implementation (2026-12-18, to review)

- **Built:** D083 to D088 (`src/sim/search.ts`, `src/sim/systems/searchCluster.ts`, `src/sim/components/elasticsearch.ts`, the node's card).
- **Settled during implementation (to review):**
  - **Color:** Elastic's yellow `#FEC514` (from the Elasticsearch logo), tag `ES`; cluster lines and messages in that yellow, acknowledgements drawn smaller. Its port has its own color, though the real API is JSON over HTTP (port 9200), so it reads apart from the load balancers' HTTP.
  - **Odds:** 50% of new apps need search; 30% of a search app's reads are searches. Picked for gameplay.
  - **A write fails without Elasticsearch:** with no Elasticsearch wired, or when indexing fails, the user's write fails even though SQL stored it (the app awaits its dual write). The real outcome depends on the app; a later option could queue it.
  - **Index start size:** the website's database start size, split between its indices; then each indexed write adds what a SQL write adds (D057).
  - **Recovery speed:** 40 MB/s (`indices.recovery.max_bytes_per_sec`), in real time, not data time: a young index copies in a second, a grown one takes longer.
  - **Election:** the new master is drawn at random among the running voters; it happens in the tick after the loss is noticed (well under a second). A master steps down as soon as fewer than half of its voters run.
  - **Voting configuration:** the rule follows Elasticsearch's reconfigurator (master first, then current voters, then new members, then departed voters only to keep 3) _(from memory of the source code, unverified)_; with an even number of members, the newest one is left out.
  - **A new node** bootstraps as a single-node cluster (named `search-1`, `search-2`...). **Linking** a node into another cluster makes it leave its own (its copies there are lost to it, as a real node's data must be wiped to join another cluster); **unlinking** makes it a new empty cluster. Like SQL, an app server uses one Elasticsearch cluster.
  - **Allocation:** the least loaded running node without a copy of the index; changing replicas applies at once (no 1-minute wait). **Rebalancing** moves one copy at a time, replicas first, when two nodes differ by 2 copies or more.
  - **Detection:** a VM death is noticed after a flat 30 s.
  - **Routing:** the app skips Elasticsearch nodes that don't run (like the official clients' dead-node handling), round robin over the others; a search prefers the receiving node's copy, otherwise the node serving the fewest requests.
  - **Failure reasons:** `noMaster` (no elected master, or a node outside the cluster) and `shardUnavailable` (no copy can serve: red, or an index that can't be created without a master).
  - The card shows the cluster (health, master, voters, this node's role), the shards on the node and the cluster's indices with a replicas selector (0 to 3), now − and + buttons (D092).
- **Why:** The owner asked to implement D083 to D088 (2026-12-18); these points weren't settled by them.

## D090: Elasticsearch cluster lines join every pair of nodes (2026-12-18)

- **Decision:** an Elasticsearch cluster is drawn with a dashed line between **every pair of its nodes**, not from the master to each node (replaces that part of D084). The master still shows its badge. The line's popup reads "Cluster transport (port 9300)".
- **Why:** The owner's request (2026-12-18): Elasticsearch nodes are all connected to each other (each node opens transport connections to every other one), so a star around the master misrepresents it. It also matches the messages inside the cluster (D088), which go straight between any two nodes.
- **Settled during implementation (to review):** deleting a line detaches one of its ends from the cluster: the end that isn't the master, or the newer of two other nodes.

## D091: The starter world covers every component (2026-12-18)

- **Decision:** Reset loads three websites, stacked top to bottom: the prototype's (L7 load balancer, 3 app servers, a Postgres primary and replica, Redis as a cache); a MySQL app (L4 load balancer, 2 app servers, a MySQL source and replica); a search app (L4 load balancer, 3 app servers, Postgres, a 3-node Elasticsearch cluster). Tests keep the first one alone as `basicScenario`.
- **Why:** The owner's request (2026-12-18): they reset to check that everything still works, so the starter should exercise every component.
- **Settled during implementation (to review):** the search app also gets a single Postgres node, since every app needs SQL (D051) and its writes go there first (D083); the new nodes each run on their own VM (unlike the basic world's shared db-1 trap); average app traits; 2,000 users each. A test checks the world runs 40 s without a failed request.

## D092: An index's replicas are set with − and + buttons (2026-12-18)

- **Decision:** in the cluster's index list, each index shows its number of replicas between a **−** button on the left and a **+** button on the right (0 to 3), instead of a dropdown. Both are disabled while the cluster has no master; − at 0 and + at 3 are disabled too.
- **Why:** The owner's request (2026-12-18).

## D093: One Database tile for every data store (2026-12-18)

- **Decision:** the bottom bar has a single **Database** tile instead of the SQL, Redis and Elasticsearch tiles. Clicking it opens its choices, Postgres, MySQL, Redis and Elasticsearch, each dragged from there like the SQL tile's engines before (extends D051's SQL tile).
- **Why:** The owner's request (2026-12-18): fewer tiles on the bar.
- **Settled during implementation (to review):** the tile's tag is `DB`, keeping the SQL tile's violet; the choices keep their own tags and colors, in that order.

## D094: Elasticsearch cluster health on every node (2026-12-18)

- **Decision:** every Elasticsearch node shows its cluster's health as a small dot at the top right, next to the cluster name, colored by the health: green, yellow (amber) or red, with no text (the name shows on hover). It replaces the health badge that only the master had (D089); the master keeps its "master" badge.
- **Why:** The owner's request (2026-12-18): health belongs to the whole cluster, so it should be visible on every node.
- **Settled during implementation (to review):** a dead or detached node still shows the health of the cluster it belongs to (the one named next to it); the tag shows even before any index exists (green).

## D095: Repair takes 5 s, shown by a large Repair button that fills up (2026-12-18)

- **Decision:** a broken node, or a node whose VM is down, shows a **large Repair button centered on top of it** (and a down VM box shows one over the box), instead of the small button in its footer (D018). Clicking it starts a repair that takes **5 seconds of real time**: the game speed and pause don't change it. The button **fills from left to right like a progress bar**, labeled with a countdown (`Repairing 4s`), in a neutral slate (the wire color), and the node comes back when it's full. Then the outline of the repaired node (or VM box) flashes green for about a second and fades back. A repair **can't be cancelled**. Every way to repair goes through the same 5 s repair: the node's button, the Repair and Repair VM buttons in the component, VM and group cards, and double-clicking a broken node. Killing stays instant.
- **Why:** The owner's request (2026-12-18): the button was too small, and an instant repair made breakdowns cost nothing. Out of four styles shown (fill bar, outline tracing around the button, ring timer, the node's outline tracing), the owner chose the fill bar. A first green fill read like success too early: out of four fill colors (slate, soft blue, white, amber) and four end effects (button outline turns green, node outline flashes green, a green ripple, a "Repaired" check), the owner chose slate and the node outline flash. This settles part of I-119 for repairs only; moves and promotions stay instant.
- **Settled during implementation (to review):** a repair in progress is a UI timer, not world state: it isn't saved, and loading a world (save, Reset, Clear) drops it. A broken component on a down VM first shows Repair (its own process), then Repair VM.

## D096: Postgres, MySQL and Elasticsearch nodes group within their cluster (2026-12-18)

- **Decision:** the group mechanism (D063 to D075) extends to Postgres, MySQL and Elasticsearch nodes (amends D073):
  - **Creation is the same gesture as other kinds** (D068): drag a node onto another, or select and group. The members must be nodes of **one cluster**; a node of another cluster is refused ("link it first"). A group may hold **part of a cluster**.
  - **Wires go to every member, new nodes too:** wiring the group wires every member (D065). A node **linked into the cluster from the group** (its diamond, D031, D084) joins the group and adopts its wires, so the group's wires keep meaning "the whole group".
  - **Look, as proposed in I-129:** the front card is the primary (SQL) or the elected master (Elasticsearch); the badge reads `1 primary + 2 replicas` (MySQL: `source`) or `3 nodes`; cluster lines and the replication or shard packets between two members are hidden while collapsed; Promote stays in the group's card. The stack is red when its primary or master is down.
- **Why:** The owner's request (2026-12-18), choosing among proposals: drag and drop like app servers, with partial clusters allowed; every member wired, including nodes linked in later; I-129's look.
- **Settled during implementation (to review):**
  - A group's default name is its cluster's name (`main`, `search-1`); renaming the group doesn't rename the cluster.
  - A node linked from the group that has **different wires** joins the cluster but stays beside the group (like D069, nothing is silently rewired). A node that leaves the cluster (unlink, or linked into another one) leaves its group.
  - A collapsed stack has the diamond: dragging it links a node into the group's cluster. A collapsed group can't be the node that joins ("Expand the group to link one of its nodes").
  - Lines from a member to a node outside the stack are drawn from the stack, once per outside node; deleting such a line detaches the **outside** node, never a hidden member (for Elasticsearch, even when that node is the master, unlike D090).
  - An Elasticsearch stack shows its cluster's health dot (D094) in its header.
  - The card's title reads `Postgres nodes` (etc.), its status adds the cluster and the roles, and each member shows its role (`primary`, `replica`, `master`).

## D097: Cluster groups are laid out so their cluster lines show (2026-12-18)

- **Decision:** when a Postgres, MySQL or Elasticsearch group (D096) forms or gains a member, its members are rearranged instead of being stacked in a column (D063's placement), so the lines between them can be seen when expanded:
  - **Elasticsearch:** on a ring, the master on top: a triangle with 3 nodes, a square with 4, a pentagon with 5 (two nodes sit side by side). Its nodes are all connected to each other (D090).
  - **Postgres and MySQL:** the primary on the left and its replicas fanned out on an arc on its right, like the star of replication lines (D031).
  - A bug fix with it: Elasticsearch hops between two members of one collapsed stack are no longer drawn (they showed as a dot in the middle of the stack).
- **Why:** The owner's request (2026-12-18): expanded clusters were a column, which hid the links between members; they asked for a circle for Elasticsearch and something similar for SQL.
- **Settled during implementation (to review):**
  - The layout runs when the group forms (drop or Ctrl+G) and when a node joins (drop or link from the group's diamond), not on every expand, so the player's own moves stay. An existing group keeps its layout until it changes (ungroup and regroup to lay it out).
  - The group keeps its top-left corner; cards are 40 px apart at least, the ring growing in 10 px steps until none overlap.
  - SQL replicas go on the right so app wires keep coming in from the left; a replica's app wires then pass behind the primary's card. A group without its primary is laid out as a ring.

## D098: Capacity comes from the VM's CPU (2026-12-19)

- **Decision:** a component's capacity is limited by the **VM it runs on**: each VM has a CPU capacity, and every component on it draws from the same CPU, so components sharing a VM (D034) compete for it. The first version models **CPU only**; RAM, disk and connection limits come later, each as its own topic. VM sizes, per-request costs and what happens when the CPU is full are still to decide (I-136, questions 2 to 8).
- **Why:** The owner's choice (2026-12-19) between the VM limiting its components (option A) and a fixed capacity per component (option B), in the capacity and load topic (I-136), the first step towards a game with pressure. It matches reality and turns placement on VMs into a performance decision, not only shared fate. The owner also wants a ceiling per component later, on top of the VM's limit (I-139).

## D099: A full component queues requests, then they time out (2026-12-19)

- **Decision:** when a component has no CPU left (D098), requests are not refused at once: they **wait in a queue**, so latency grows, and a request that waits past its **timeout** fails. Each kind of component overloads in **its own real way**, for example an app server whose workers are all busy makes the load balancer answer 502 or 504, Postgres slows down, a busy Redis slows down every client at once, and Elasticsearch rejects with HTTP 429 when its queue is full. The exact timeouts, queue sizes and error names come from `docs/research/` before they're modeled.
- **Why:** The owner's choice (2026-12-19) in I-136, question 2, between queues with timeouts and a hard cap that fails the excess at once. It's how real systems behave, and it gives a visible "getting slow" phase before things break, which is the warning the player reacts to. The per-component ceiling for later (I-139) fits on top of it.

## D100: A request's CPU cost depends on its type and the component (2026-12-19)

- **Decision:** each component charges the CPU (D098) that **each type of request** really costs it, in real orders of magnitude: a load balancer hop is nearly free, a Redis command costs microseconds, a Postgres or MySQL write costs more than a read, an Elasticsearch search costs more than a simple read, and an app server's own code is usually the biggest cost. A request that visits a component twice costs it twice (a cache miss makes the app server ask Redis, then SQL). The numbers come from `docs/research/` before they're modeled.
- **Why:** The owner's choice (2026-12-19) in I-136, question 3, between a cost per request type per component and one flat cost per component. With per-type costs, each app's read/write profile (D057) and search use decide where the load lands, and a cache or a change of architecture visibly moves it.

## D101: Reported latency is real; the packet animation is a slowed-down view (2026-12-19)

- **Decision:** two clocks. Packets keep crossing a hop in 0.45 s (a slowed-down view of the network). The **latency the game reports** is the real one, in milliseconds: time waiting in queues (D099), plus CPU time (D100), plus about 1 ms of network per hop _(to verify)_, without the animation's travel time. When a component is overloaded, its queue wait grows into real seconds of game time, so requests visibly pile up in front of it and the reported latency rises with them.
- **Why:** The owner's choice (2026-12-19) in I-136, question 4, between two clocks and packets moving at real network speed (which would make them cross wires instantly and lose what the animation shows, I-005). The animation keeps showing where requests go and where they get stuck, and the numbers stay believable to an engineer.

## D102: Load details live in a usage tab; the diagram shows only what's wrong (2026-12-19)

- **Decision:** to keep the diagram readable, load is **not shown on every node all the time**:
  - **Details in the card:** a component's card gets a dedicated tab for its resource usage: CPU (D098), memory once memory is modeled, and other resources later.
  - **Websites:** the website's card gets a tab with its throughput (req/s) and latency (p50, p95, D101), with a graph over the last minute (mockup 3C).
  - **VMs:** in the infrastructure view each VM box shows one total CPU bar (mockup 1E), with RAM beside it once memory is modeled; the VM's card breaks the usage down per component (mockup 1D).
  - **The diagram shows a clue only when something is wrong**, so the player notices and opens the details. What that clue looks like is still to decide (I-136, question 5).
  - Requests waiting in front of a full node: decided later.
- **Why:** The owner's choice (2026-12-19) after seeing mockups of the load displays (I-136, question 5): showing every bar and number on every node would clutter the diagram. The detail stays one click away, and the main view only signals problems.

## D103: A VM box shows CPU and memory on one line, and turns amber then red when full (2026-12-19)

- **Decision:** in the infrastructure view, the top of each VM box shows **one line split in two percentage bars: CPU and memory** (this replaces the single total bar of D102 for VM boxes). When the VM's CPU runs out, the **box turns amber, then red**: it's the clue that points to the cause when the components on it are starved (D102's "clue only when something is wrong"). The per-component breakdown stays in the VM's card (D102).
- **Why:** The owner's choice (2026-12-19) in I-136, question 5, after the starvation mockup: the infrastructure view part is approved first. The "CPU starved" mark on components in the logical view and the wanted/got display in the usage tab stay proposed.
- **Settled during implementation (to review):** amber from 80% CPU, red when the components on it want more CPU than the VM has (they're starved). Memory has no model yet (D098 is CPU only), so its bar has nothing to show until memory is decided.

## D104: Memory is modeled in the first version, next to CPU (2026-12-19)

- **Decision:** the first version of capacity models a VM's **memory** as well as its CPU (amends D098, which started with CPU only). Every component on a VM uses some of its memory. What fills it and what happens when it runs out are still to decide (I-136).
- **Why:** The owner's choice (2026-12-19) after D103 put a memory bar on every VM box: the bar must show something real. Running out of memory plays differently from CPU (the OOM killer kills a process instead of everything slowing down), which adds a real failure mode.

## D105: VMs come in cloud-like sizes (2026-12-19)

- **Decision:** a VM has a size from a list of real general-purpose sizes: **1 vCPU / 2 GB, 2 vCPU / 4 GB, 4 vCPU / 8 GB, 8 vCPU / 16 GB**. The player picks it per VM in the VM's card, free in the sandbox (money later). A new VM is **2 vCPU / 4 GB**. _(Changed by D164: a new VM is 1 vCPU / 2 GB, 4 / 8 and 8 / 16 are Azure's compute optimized family, 2 / 4 is gone, and the other sizes are unlocked in the tech tree.)_
- **Why:** The owner's choice (2026-12-19) among a cloud-like list, one fixed size, and free sliders. It's how cloud providers sell VMs, and it gives scaling up a meaning next to scaling out (I-136, question 7).
- **Settled during implementation (to review):** size ids `1c-2g` to `8c-16g`; resizing is instant; old saves' VMs get 2 vCPU / 4 GB. The VM card shows a Size picker and a Usage section: CPU as "1.5 / 1 vCPU: starved", memory as "1.3 / 2 GB", a bar of each split by component (shares of what they want when starved), and a list with each component's CPU % and memory, Linux last.

## D106: Memory use comes from real footprints, shared by runtime family (2026-12-19)

- **Decision:** in the first version each component takes a **fixed amount of memory**, the one its real usual configuration takes, for example Elasticsearch's JVM heap auto-sized to half the VM's RAM, Postgres's `shared_buffers` plus its processes. Footprints belong to a **runtime family**, so components of the same family share a profile: a Java app added later will use the same JVM profile as Elasticsearch (a heap plus what the JVM needs outside it). Putting components with big footprints on one VM can overflow it, as in real life. Memory that grows with load (connections, requests in flight, Redis data) comes later. The numbers come from `docs/research/`.
- **Why:** The owner's choice (2026-12-19) between real fixed footprints and memory growing with load now (which needs the queue model and Redis data first), with the owner's addition that footprints are tied to a language family so future components reuse them.
- **Settled during implementation (to review):** three families for now: `jvm` (Elasticsearch: heap 50% of RAM up to 31 GB, plus 256 MB off-heap; a Java app would use 25%, the JVM's default), `native` (a fixed part plus a cache sized from the RAM: Postgres 25% + 100 MB, MySQL as `innodb_dedicated_server` + 100 MB, Redis 100 MB, a load balancer 50 MB; **the database caches are replaced by their 128 MB defaults in D117**) and `app` (today's apps: a 512 MB stand-in until they get a language, I-134). Linux takes 256 MB on every running VM. Numbers in research/resource-usage.md, most unverified.

## D107: A VM out of memory runs the OOM killer (2026-12-19)

- **Decision:** a VM's memory can **never go past 100%**. When the components on a VM need more memory than it has, the kernel's **OOM killer** kills the process using the most memory: that component crashes and needs a repair, which frees its memory for the others. It happens whenever the total would pass the RAM: placing or moving a component onto the VM, shrinking the VM, or repairing a component or the VM (a repaired component can push the VM over again, and the biggest one is killed, which may be another).
- **Why:** The owner's choice (2026-12-19) between the OOM killer, swap that slows everything down, and showing it only. It's what happens on a cloud VM without swap (research/resource-usage.md), and with self-sizing servers (D106) it turns "two databases on one small VM" into a real crash.
- **Settled during implementation (to review):** the victim is the running component with the biggest footprint, the newest one on a tie. It's marked "OOM killed" instead of "down" on its node (logical view), its chip and its cards, until it's repaired. The killer runs after every command and at the start of every tick.

## D108: Components open their card from the infrastructure view (2026-12-19)

- **Decision:** in the infrastructure view, clicking a component's chip inside a VM box opens **the same component card as in the logical view** (D018), next to the chip. Selecting a VM box closes it, and the other way around.
- **Why:** The owner's request (2026-12-19): from the infrastructure view the player should reach a component's details without switching views.
- **Settled during implementation (to review):** the card opens beside the VM box, level with the chip, and follows it when the component moves to another VM; the selected chip gets a blue outline. Component cards pinned in one view stay separate from those pinned in the other. Clicking the empty background closes it. A chip is still dragged to move its component (D037).

## D109: A component takes time to start, set per software (2026-12-19)

- **Decision:** a component isn't ready the moment it exists: it **starts**, and doesn't answer until it's done (requests to it fail like to a server that isn't listening yet). The start time is set **per software**, from its real behavior, with the runtime family (D106) giving the default for software that has nothing specific: a load balancer and Redis about 1 s, Postgres and MySQL about 5 s, Elasticsearch **15 s at most** (it really takes 20 to 40 s, capped for the game), today's apps a stand-in until they get a language (I-134). A Java app added later would default to the JVM's slow start. The numbers come from `docs/research/resource-usage.md`.
- **Why:** The owner's request (2026-12-19), choosing per software over per family only, and capping Elasticsearch at 15 s because 30 s felt slow.

## D110: Starts and repairs run on game time (2026-12-19)

- **Decision:** a start (D109) runs on **game time**: it pauses with the game and goes faster at 2× and 4×. Repairs (D095) move to game time too: still 5 s at 1×, but sped up by the game speed and paused with the game (amends D095, which ran them on real time).
- **Why:** The owner's choice (2026-12-19): starts are part of the simulation, and repairs should follow the game speed like everything else.

## D111: New and OOM-killed components start with a progress button (2026-12-19)

- **Decision:**
  - A **new component starts** before it's ready: it shows the same large fill-bar button as a repair (D095), with the text **"Starting"** and a countdown, and it can't be clicked.
  - After the **OOM killer** (D107) kills a component, it **restarts on its own**, like a service manager restarting a crashed process: the same button with the text **"Restarting"**, taking its start time (D109). The player doesn't repair it. If it still doesn't fit once started, the OOM killer kills the biggest one again, so it can restart over and over, like a real crash loop.
- **Why:** The owner's request (2026-12-19).
- **Settled during implementation (to review):**
  - Today's apps start in **5 s** (the stand-in of D109).
  - A **repaired** component and everything on a **VM that comes back** start too, with "Starting": a process launched again boots like a new one. Moving a component stays instant (D037).
  - The starter world and loaded saves don't start: they load running.
  - A starting node has a dashed slate outline instead of red (nothing to repair), its card reads "Starting" or "Restarting", and its chip in the infrastructure view reads "starting" or "restarting". It flashes green, like a repair, when the start is done.
  - A starting component uses no CPU, and the OOM killer checks right when a start ends, so a component that doesn't fit never answers. (Its memory during the start: see D113.)

## D112: The Elasticsearch card has a Node tab and a Cluster tab (2026-12-19)

- **Decision:** an Elasticsearch node's card splits its details into two tabs, like a website's (D076):
  - **Node** (open first): the node you clicked: its traffic, its VM, its place in the cluster (master, voter, waiting to join) and the shard copies it holds.
  - **Cluster**: the whole cluster: name and health, the master and the vote count, how to join or leave, and the indices with their replica steppers.
- **Why:** The owner's request (2026-12-19): the cluster's details and the clicked node's details are two different things.

## D113: A component's memory rises while it starts, and it can be OOM killed partway (2026-12-19)

- **Decision:** while a component starts (D109), its memory **rises from nothing to its full footprint** (D106). It counts against the VM's RAM as it grows, so a component that doesn't fit is **killed by the OOM killer during its start**, before it ever answers. The OOM killer still kills the biggest process at that moment (D107), so a starting component can push out a bigger one that was running.
- **Why:** The owner's request (2026-12-19).
- **Settled during implementation (to review):** the memory rises **linearly** over the start time, for every software. In reality a JVM can claim its heap early in its start, and a database fills its cache only as it's used.

## D114: After an OOM kill, the component shows "OOM killed" for 2 s, then restarts (2026-12-19)

- **Decision:** a component the OOM killer kills shows as **OOM killed** (red, with the "OOM killed" badge, no Repair button) for **2 s of game time**, then restarts on its own with "Restarting" (D111). Its memory is freed meanwhile.
- **Why:** The owner's request (2026-12-19): the player should see the kill before the restart. Real service managers also wait before restarting (systemd's `RestartSec`; Kubernetes backs off longer each time, CrashLoopBackOff).

## D115: A start uses CPU, per software, and is slower on a full VM (2026-12-19)

- **Decision:** while a component starts (D109), it uses CPU, set per software from how the real one starts (research/resource-usage.md): a **JVM** (Elasticsearch, later Java apps) about **1.5 cores**, **Postgres and MySQL about 0.2**, **Redis, load balancers and today's apps about 0.1 or less**. A start needs that CPU to progress: on a VM whose CPU is full it gets only its fair share, so it **starts slower**, and its CPU counts in the VM's usage like any component's. So a crash-looping Elasticsearch on a shared VM also eats its neighbors' CPU. Later: crash recovery makes a database's start after a crash longer and heavier, and a JVM stays slower for a few seconds after it answers (warm-up).
- **Why:** The owner's question (2026-12-19), whether a start should spike the CPU and whether it depends on the software, then approval of I-141 as proposed.

## D116: Restart and Reboot VM replace the 5 s repair (2026-12-19)

- **Decision:** what the game called a repair is a restart, as in real life:
  - A crashed component's **Repair** button becomes **Restart**: it starts at once and only takes its start time (D109, D115), with the "Starting" progress button. Double-click and the cards do the same.
  - A down VM's **Repair VM** becomes **Reboot VM**: the VM **boots for 10 s** of game time ("Booting"), then everything on it starts.
  - **The 5 s repair is gone** (amends D095, D110). The cost of a breakdown is now the start time: heavy software (Elasticsearch, 15 s) costs more than light software (a load balancer, 1 s). The green flash stays, when the start (or the boot) is done.
  - Real breakdowns (a dead disk, corrupted data, a bad config) will get their own longer fixes later, with incidents (I-137).
- **Why:** The owner's question (2026-12-19): a 5 s repair followed by a start were two waits for one action, while a repair in the game is only a restart after a crash. Approval of I-142 as proposed.

## D117: Postgres and MySQL use their real default memory (2026-12-19)

- **Decision:** Postgres's `shared_buffers` and MySQL's InnoDB buffer pool are at their **real defaults, 128 MB**, plus their processes (about 230 MB each), the same on any VM. This replaces D106's "to review" sizing (Postgres 25% of the RAM, MySQL as `innodb_dedicated_server`), which are tuning choices for a database alone on its server, not defaults. Elasticsearch keeps its auto-sized heap, half the RAM, its real default. A memory setting in each database's and Elasticsearch's card comes later (I-143).
- **Why:** The owner's report (2026-12-19): upgrading a VM with MySQL and Elasticsearch on it made both grow and crash-loop, since both sized themselves as if alone and never fit together at any size. Approval of I-143 as proposed.

## D118: Resizing a running VM stops it, then it boots with its new size (2026-12-19)

- **Decision:** resizing a running VM works like a cloud resize: the VM **stops** (everything on it goes down at once), **boots** with its new size (10 s, D116), then **everything on it starts** (D109). Resizing a **booting** VM starts its 10 s boot over (owner's request, 2026-12-19). A down VM just changes size. The VM card says so under the size picker. For now the stop is a hard stop: requests in flight on it fail. Stopping apps gracefully is proposed in I-144.
- **Why:** The owner's direction (2026-12-19): "When resizing a node it should stop first then start, then all the app start". Real clouds need the VM stopped to change its type.

## D119: A JVM's memory grows with its requests, and its heap is garbage collected (2026-12-19)

- **Decision:** a JVM component (Elasticsearch today, Java apps later) tracks two numbers, as in reality:
  - **Resident memory**, what Linux sees (the VM's memory bar, the OOM killer): it rises during the start to a **baseline of about a quarter of the heap**, plus off-heap. Once running, every request **allocates** heap (about 2 MB for a search, 1 MB for an indexing write, 0.1 MB to coordinate), which makes more of the heap resident, up to the full heap. It never goes down while the process runs. So an idle node stays near its baseline, a busy one reaches its full heap within minutes, and a VM can run out of memory **minutes after** a node started (a delayed OOM).
  - **Heap used**, what the JVM sees: it climbs with allocations, and when it reaches **about 70%** of the heap a **garbage collection** drops it back to the live data: a sawtooth. The engine tracks it now; it shows once component cards get graphs (D102).
  - Later, with memory settings (I-143): pre-touching or locking the heap makes it all resident at start; a heap too small for its data makes GC run constantly, then fail with the JVM's own `OutOfMemoryError`.
- **Why:** The owner's request (2026-12-19): memory rising at start, then growing with requests up to the max, and garbage collection visible later in the memory graph. Approval of I-145 as proposed. The split between resident memory and heap used is how a real JVM behaves: garbage collection frees heap for the JVM, not memory for Linux.

## D120: VM graphs live in a Usage tab of the VM card (2026-12-19)

- **Decision:** the VM card splits into two tabs: **Overview** (state, size, what runs on it, Kill or Reboot, Delete) and **Usage**. The Usage tab shows, for CPU and for memory, the current bar with its value and, right under it, a **graph of its recent history**, then the per-component breakdown. The graphs come first on the VM card; component cards and the website's throughput and latency graph (D102) will reuse the same layout.
- **Graphs:** each shows the **last 2 minutes of game time**, one point per second (the metrics window), as **one total line** in absolute units (cores, MB) with the VM's limit dashed. The limit follows the VM's size over time, so a resize shows as a step in it (owner's request, 2026-12-19), and the scale's top is the highest limit or value in the window; the breakdown below says who uses what now. The VM's memory graph shows what Linux sees (resident memory, D119); Elasticsearch's heap used and its garbage-collection sawtooth go in its own card when component cards get graphs (replaced by D124: only resident memory is drawn).
- **Why:** The owner's choice (2026-12-19) between graphs next to the existing usage and a separate Metrics tab: one place answers "what is this VM doing", the value now and how it got there, as a Grafana panel shows both. It extends D102's usage tab instead of adding another place. The window, the single line and the place of the GC sawtooth are the owner's picks among the options shown.

## D121: The VM size is text with a Change size button that opens size cards (2026-12-19)

- **Decision:** in the VM card's Overview tab, the size shows as text ("2 vCPU · 4 GB") with a **Change size** button instead of a select. The button opens a grid of cards, one per size (vCPUs and memory), the current one marked; clicking another card resizes at once (a running or booting VM reboots, D118) and closes the grid, and Cancel closes it without a change.
- **Why:** The owner's pick (2026-12-19) among three proposals (I-146): size cards, a list with a fit check, or pick then confirm. The owner chose to try the quickest, one-click cards.

## D122: A booting VM uses CPU and memory for its OS (2026-12-19)

- **Decision:** while a VM boots (D116), its operating system uses **1 vCPU** (capped at the VM's vCPUs) and its memory rises from nothing to the OS's 256 MB with the boot's progress, like a component's start (D113). The VM's bars, its Usage tab ("Linux" row) and its graphs (D120) show it, as the cloud's own metrics would. Nothing else changes: components still start once the boot ends, so the boot's usage can't starve or OOM kill anything.
- **Why:** The owner's choice (2026-12-19, I-147): a boot uses the machine (kernel, systemd, cloud-init), and showing it makes a resize or reboot visible in the graphs instead of a gap. The 1 vCPU figure is a game choice _(unverified)_.

## D123: A resize first stops the VM for 1 s (2026-12-19)

- **Decision:** resizing a running VM (D118) goes through a **Stopping** phase of 1 s of game time before it boots: its components go down at once (still a hard stop for requests in flight, I-144), the VM shows "Stopping" with its OS still in memory, then it boots (10 s, D116) with its new size and everything on it starts. Resizing during the stop only changes the size; resizing a booting VM still starts its boot over. **Kill** stays instant, like pulling the plug or a host failure. Killing a stopping VM leaves it down.
- **Why:** The owner's request (2026-12-19): a stop takes time on a real cloud, and a resize should show it. The owner chose to keep Kill instant. Graceful levels (draining requests during the stop) stay in I-144.

## D124: Components get a Usage tab with their CPU and memory graphs (2026-12-19)

- **Decision:** every component card (not websites, which don't run on a VM) gets a **Usage** tab, like the VM card (D120): its CPU (cores) and memory (MB) now, and a graph of each over the last 2 minutes of game time, one point per second. The other cards' content moves to an **Overview** tab; Elasticsearch's card gets Usage as a third tab after Node and Cluster (D112). The graphs have **no limit line**: each is scaled to its own peak in the window. A gap is a time the component wasn't running or starting.
- **One notion of memory:** a component's memory is **what Linux sees**, its resident memory, the same number the VM's memory and the OOM killer add up (D107). For Elasticsearch it climbs to its max heap and stays there (D119). The JVM's heap used and its garbage-collection sawtooth stay in the engine but are not drawn, which replaces D120's plan to show them in Elasticsearch's card.
- **Why:** The owner's choices (2026-12-19): a Usage tab on components like the VM's; no limit line; and "only 1 notion of memory", picking what Linux sees over making the JVM give memory back after each GC (unrealistic for Elasticsearch, whose heap is sized up front).

## D125: A headless balance report runs reference infrastructures across user counts (2026-12-19)

- **Decision:** `npm run balance` runs the game's engine without the UI, with a fixed seed, on **reference infrastructures** (for now the basic world and the starter world) at several multiples of their websites' users. For each run it reports requests per second, served, failed and availability, and per VM its CPU (what its components want, so past 100% when starved) and memory, average and peak, with the component using the most CPU. It prints Markdown, so a run can be pasted or saved and compared with the next. Target ranges and flags come once the owner sets the targets (I-148, point 1); more reference infrastructures can be added as the game grows.
- **Why:** The owner's go-ahead (2026-12-19) to build the balance report proposed in I-148, after research on balancing practice: fixed test scenarios checked after every change to the tuning values, as in Zubek's test cities, with simulated sweeps instead of one snapshot.

## D126: Balance targets follow a scaling ladder of stages, each ending at a chosen bottleneck (2026-12-19)

- **Decision:** the game is balanced along a **scaling ladder**, the path of a growing web service. Each stage is a reference infrastructure in the balance report (D125), with the bottleneck that should end it and the users where it ends:
  1. website → 1 app → 1 database: ends when the **app's CPU** is full; resizing the app VM buys time, then the player moves to stage 2.
  2. website → load balancer → several apps → 1 database: ends when the **database** is full.
  3. adds a Redis cache and read replicas: ends when the **primary's writes** are full; later stages (sharding, queues...) come later.
     The user counts where each stage ends, which value is changed to produce them, and how saturation and a database bottleneck show are decided next, one at a time (I-149).
- **Why:** The owner's idea (2026-12-19): the most basic setup should work until some number of users, then force multiple apps behind a load balancer, which works until a next number. The owner approved the ladder as the frame for the targets (I-148, point 1).
- **In the report:** stages 1 and 2 are scenarios of their own (`scenarios/ladder.ts`: plain average apps, 2 vCPU VMs, 1,000 baseline users) and replace the basic world in the report; the starter stays. Each run prints a **projected ceiling**: the users at which the first VM's CPU would be full, extrapolated linearly from the run. First reading: stage 1 ends at about 20,000 users at app-1, and stage 2 at about 60,000 at its apps, not at the database, which confirms the database bottleneck is missing (I-149).

## D127: A game starts at 500 users, and ladder stage 1 ends around 2,000 (2026-12-19)

- **Decision:** a new website starts with **500 users**, and ladder stage 1 (D126: website, one app on 2 vCPU, one database) ends around **2,000 users**, at the app's CPU; resizing that app VM to 8 vCPU stretches it to about 8,000. The balance report checks stage 1 against this target, within ±25%. The value changed to produce it is decided next; the new website default moves to 500 together with that change, so the game isn't left even more idle in between. Stage 2's numbers stay proposed (I-149).
- **Why:** The owner's choice (2026-12-19) of the proposed anchors: the player hits the first wall after growing four times, with room to buy time by scaling up.

## D128: App and SQL requests cost 10 times their real CPU, and new websites start at 500 users (2026-12-19)

- **Decision:** the balance lever for stage 1 (D127) is the **CPU per request**: an app server's own code costs **100 ms** per request (real order of magnitude: 10 ms), and Postgres and MySQL requests cost **10 times** their real CPU too: a read 2 ms, a write 10 ms, a replica applying one change 1 ms. Load balancers, Redis and Elasticsearch keep their real costs. Requests per user stay at 0.01 per second, so traffic and the number of packets don't change. A new website now starts with **500 users**. D100's per-type costs stay, scaled: their ratios still decide where load lands.
- **Why:** The owner's choice (2026-12-19) among more requests per user, one packet standing for several requests, or more CPU per request: "It's a game so it's ok if the request consume more CPU than IRL", and the same for Postgres. It keeps the packet count, and so browser performance, unchanged. `docs/research/resource-usage.md` keeps the real values, and the game's ×10 is noted there.

## D129: Ladder stage 2 ends at the database around 10,000 users; SQL costs 50 times its real CPU (2026-12-19)

- **Decision:** ladder stage 2 (D126) ends when its **database's CPU** is full, around **10,000 users**: its 3 app servers hold about 6,000, so the player adds app servers, and around 10,000 the single database is what stops them. To get there, Postgres and MySQL requests cost **50 times** their real CPU (was 10 times, D128): a read 10 ms, a write 50 ms, a replica applying one change 5 ms. The app stays at 10 times (100 ms). The balance report checks the database's own projected ceiling for stage 2, within ±25%, whatever fills first with 3 apps.
- **Why:** The owner's choice (2026-12-19) of the proposed stage 2 anchor. Measured before the change: the database used 0.084 cores at 2,000 users, so it would only fill around 48,000; about five times heavier queries bring it near 10,000.

## D130: Each component holds its requests in a queue and shares the VM's CPU fairly (2026-12-19)

- **Decision:** every running component keeps a **waiting line** of the requests it has to process. A request waits its turn, then takes its CPU time (D100) before it moves on, at most **1 core** at a time (one request runs on one thread). The VM's vCPUs are shared between the components that have work, **in proportion to what each wants**, like Linux's fair scheduler (research/linux-cpu.md). Latency comes out of the waiting and the work, not from a formula. A component that isn't running loses its line: the requests in it fail.
- **Why:** The owner's choice (2026-12-19) in I-136, question 8, between a real queue per component and I-062's utilization formula. The engine already moves requests one by one, and D099 and D101 ask for requests that really pile up in front of a full component.

## D131: A request has 30 s at each component, and a component still processes the ones that timed out (2026-12-19)

- **Decision:** a request gets **30 s** at each component it reaches (waiting plus processing). Past it, it **fails there**, at that component (`timeout`); the components it went through before don't keep track of it. The component doesn't know the user left: the request **stays in its line and is still processed** when its turn comes, and its answer is thrown away. So a long overload wastes CPU on requests nobody waits for, the line keeps growing, and almost nothing is served in time until the load drops or capacity is added. Elasticsearch also rejects at once with 429 (`rejected`) when its search line holds 1,000 requests or its write line 10,000 (its real queue sizes, research/elasticsearch.md).
- **Why:** The owner's choices (2026-12-19). One timeout for all instead of real per-layer defaults (nginx's 60 s, a browser's 5 minutes, none for Postgres), so an overload shows in reasonable game time with or without a load balancer. Per component, in the owner's words: the request "has 30s to be processed by each" and fails "only on postgres" when Postgres is the slow one. Processing timed-out requests anyway is what real servers do, and without it "the postgres is never fully overloaded and still process some requests in time so it's less realistic".

## D132: A request that timed out before it started costs a tenth of its CPU (2026-12-19)

- **Decision:** amends D131. A request that times out while still waiting, before the component started on it, costs only **a tenth of its CPU** (`queues.abandonedCostShare`, a game value) when its turn comes: the component sees the closed connection and drops it. One that was already being processed when it timed out finishes at full cost. So an overloaded component keeps serving about its capacity, each served request about 30 s late, and the rest time out; some traffic still gets through.
- **Why:** The owner asked whether real traffic collapses completely ("IRL is that how it would happen? Or will some requests still go throught?") and proposed that a timed-out request "is processed but don't take as much time, because the connection is closed". Real servers range from full cost (plain defaults, Postgres's `client_connection_check_interval` off) to dropping abandoned requests before starting them (HAProxy's `option abortonclose`, apps that check the connection first); the owner picked the cheap drop (research/load-balancer.md, research/postgres.md).

## D133: A component's waiting line has a size limit; past it, new requests are refused at once (2026-12-19)

- **Decision:** each component's line (D130) holds at most a set number of requests, the timed-out ones still in it included; a request arriving at a full line fails at once there (`refused`: a 502 or 503 from the load balancer in front, `too many clients` at Postgres). Game values: an **app server 100** (its workers plus a small backlog), **Postgres and MySQL 100** (`max_connections`' default), **Redis 10,000**, a **load balancer 10,000**; Elasticsearch keeps its thread pool queues (D131). An overloaded component then serves its capacity with a wait of a few seconds and refuses the excess fast; the 30 s timeout (D131, D132) still fails requests at a component that is slow but under its limit.
- **Why:** The owner asked how it looks in real life, whether some requests still get through. They do in most real setups, because real lines are short: the kernel's listen backlog and an app's fixed workers, Postgres's `max_connections` and the app's connection pool; total collapse comes from lines much longer than the timeout. The owner chose to limit lines (2026-12-19). The values are game values: a real backlog is 511 (nginx) to 4,096 (Linux's `somaxconn`), and `max_connections` counts connections, not queries.

## D134: A component's waiting line shows as a gauge at its input, flashing red when it refuses (2026-12-19)

- **Decision:** a component whose line (D130) is **at least half full** shows a **thin vertical gauge** just left of its box, at its inputs, filled by how full its line is against its limit (D133; Elasticsearch: the fuller of its two thread pool queues). The fill is **orange from 50%, red from 90%**; below 50% nothing shows. A request refused at a full line (`refused`, or Elasticsearch's 429) makes a **red ring flash** on the gauge. No count on the diagram: the exact numbers belong in the card (D102).
- **Why:** The owner asked that "the packets waiting should be represented in the UI so the player can understand what is happening", asked for several display options (pile on the wire, badge, gauge, pile and badge), first picked the pile, built and shown, then switched to the line gauge (2026-12-19), shown "only when it's almost full (80%) orange the red at 90%", then from 50% ("the bar should start displaying at 50%"). It shows how close a component is to refusing, which the pile couldn't. It answers I-136 question 5's "requests waiting in front of a full node", left for later then.

- **Changed by D166:** hovering a collapsed group's gauge shows only how many members' lines are at least half full, not the fullest one's count.

## D135: A website's requests arrive at random moments, around a rate that drifts in slow waves (2026-12-19)

- **Decision:** a website's users no longer send exactly `users × 0.01` requests a second, evenly spaced. Requests **arrive at random moments**, like independent users (a Poisson process: 20 req/s gives roughly 15 to 25 in a given second), around a rate that **drifts up and down by up to about 15% in slow waves** over one to a few minutes, different per website. The average stays `users × 0.01`. A daily curve and spikes stay for later (I-014).
- **Why:** The owner noticed that "the amount of request never fluctuate with the same number of users" and asked for fluctuation (2026-12-19), and picked random arrivals plus waves over random arrivals alone or a daily curve. Independent users make arrivals random in reality; the waves make a component near its limit sometimes tip over and recover.

## D136: An app server counts the requests it handles as served, while it still forwards its queries (2026-12-19)

- **Decision:** a request counts as **served by its app server** when its answer comes back through that app on its way to the user (once per request, after a search app's indexing too). The app keeps counting what it forwards to Redis, SQL or Elasticsearch, and the component that answered keeps counting its own served. A load balancer only forwards, and counts nothing as served. An app server's node, card and group card **don't show its forwards** (the owner: "remove the forwarded for the app server"): only served and failed; the engine still counts them, for the wires' rates.
- **Why:** The owner asked why an app server showed everything forwarded and nothing served, and decided "it should be served, because we assume the app does something to the request, a LB only forward it" (2026-12-19). In reality the app answers the user's HTTP request, and its database calls are sub-queries.

## D137: No status bar; the frame rate sits in the top bar (2026-12-19)

- **Decision:** the bar at the bottom of the screen is **removed with everything in it**: served and failed per second, availability, the alert for a SQL cluster without a primary, and the packet color legend. The **frame rate** counter moves to the right end of the top bar.
- **Why:** The owner, focusing on the UI: "Remove the bar at the bottom and everything in it. Only move the fps to be displayed in the top bar" (2026-12-19). It replaces the status bar alerts of D031 and D046.

## D138: The two views are big tabs above the canvas (2026-12-19)

- **Decision:** the Logical / Infrastructure switch (D033) leaves the top bar's buttons and becomes **two large tabs with an icon each, just above the canvas**, set apart from the settings. The selected tab joins the canvas, like a folder tab. The top bar keeps the game speed, Reset, Clear, the menus and the frame rate.
- **Why:** The owner: the two views are "very important view and critical part of the game, they should be more visible thant the standard top bar setting thing" (2026-12-19), and picked the big tabs (I-151 A) over a centered switch, a floating pill and a left rail.

## D139: Game speed at the bottom right; the top bar has one Settings menu (2026-12-19)

- **Decision:** the game speed buttons (Pause, 1×, 2×, 4×) leave the top bar and go to the **bottom right corner**, on the palette's level. The top bar keeps only the title, a single **Settings ▾** dropdown and the frame rate (D137). Settings lists Display, Export the world and Import a world, each opening its page inside the dropdown with a back link, then Reset to the starter world and Clear to an empty world.
- **Why:** The owner: "The pause 1x 2x 4x should be in the bottom bar, far right corner" and "In the top bar things should be consolidated under a single "setting" that drop down to everything" (2026-12-19).
- **Amended (2026-12-19):** the owner: "settings should go to the right" and "The bottom bar should take all the screen, and the component button should not overlap with it". Settings sits at the right end of the top bar, after the frame rate. The speed sits in a **fixed bottom bar the full width of the screen**, under the diagram, at its right end; the component tiles keep floating over the bottom of the diagram (D015), "No keep the component adding button floating like they were. Only the the time selector should be in the fixed bar".
- **Settled during implementation (to review):** the menu's labels and its pages-with-back layout.

## D140: A reload comes back to the view that was open (2026-12-19)

- **Decision:** the open view, Logical or Infrastructure (D033, D138), is remembered per browser, like the display settings (D078), and a reload opens it again. The first visit opens Logical.
- **Why:** The owner: "When the page reload it should go back to where we were, if we are in the infrastructure tab it should go back there" (2026-12-19).

## D141: Each view keeps where the player left its pan and zoom (2026-12-19)

- **Decision:** the Logical and Infrastructure views each remember their pan and zoom, per browser, saved each time the player stops moving. A reload, or switching tabs, comes back to that position. A view with nothing kept (first visit) fits the whole diagram, as before.
- **Why:** The owner: "Is it possible to keep the view position? if we moved it isn't saved and we are back to the center" (2026-12-19).
- **Extended (owner, 2026-12-22):** the Tech tab keeps its pan and zoom too ("On reload keep the zoom level, on the tech tab it was reseting"). With nothing kept, it opens centered at full size; its Center button goes back there.

## D142: A website's latency: p50 and p95 of its served requests, in its Overview and a Usage tab (2026-12-19)

- **Decision:** the game measures latency as D101 sets it: each request adds up the time it waits in each component's line and its CPU time there, plus 1 ms of network per hop _(to verify)_, without the animation's travel time. An Elasticsearch write that waits for its replicas adds their round trip and their indexing.
  - **Only served requests count:** a failed request shows in the failed rate, not in the latency, so fast refusals and 30 s timeouts don't skew it.
  - **p50 and p95 over the last 10 s,** sliding, recomputed each second: a new 500-user website sends about 5 req/s, too few for a percentile over 1 s.
  - **Overview:** the website's card shows a Latency row, "114 ms · p95 154 ms", beside Served and Failed.
  - **Usage tab:** the website's card gets a Usage tab (D102) with two graphs over the last **2 minutes**, like the other cards (D120, D124) rather than D102's one minute: latency (p50 and p95 lines), and its requests served and failed per second, wherever they failed.
- **Why:** The owner asked for latency, "a graph in the website. Also in the overview a stat" (2026-12-19), and picked each recommended option: served requests only, a 10 s sliding window, a Usage tab with p50 and p95 and the throughput over 2 minutes, and p50 and p95 in the Overview.

## D143: A website's card shows its requests per second, not served or forwarded (2026-12-19)

- **Decision:** in a website's card, the traffic rows are **Requests** (what its users send per second), Failed and Latency (D142). It no longer shows Served or Forwarded: a website doesn't serve requests, and what it sends is its requests, not a forward.
- **Why:** The owner: "The website should only display req/s, not forwarded or served" (2026-12-19). Its Served row always read 0/s, since a response reaching the website counts in its latency and throughput (D142), not as served there.

## D144: Hovering a usage graph reads its values (2026-12-19)

- **Decision:** in every usage graph (a VM's, D120; a component's, D124; a website's, D142), moving the cursor over the graph picks the nearest sample: a guide line marks it, a dot sits on each line, and a small label shows how long ago it was ("now", "42 s ago") and each line's value with its color ("p50 116 ms", "CPU 1.4 vCPU", a VM's "limit 2 vCPU"). A gap reads "down" for a VM or component, "–" for a website with nothing served. Leaving the graph hides it.
- **Why:** The owner: "In all the usage graph, can we make that when the cursor move to the line it show the value of the graph we point at" (2026-12-19).
- **Settled during implementation (to review):** the readout's look (guide line, dots, label above the graph) and its wording.

## D145: Load balancers and app servers graph their full request time and their requests (2026-12-19)

- **Decision:** a load balancer's and an app server's Usage tab show, above CPU and memory, the same latency and requests graphs as a website (D142). Their latency is the **full request time**, like HAProxy's `Tt` or nginx's `$request_time`: from a request's arrival to its response coming back through them, so it includes everything behind them (an app server's database and search, a load balancer's apps). p50 and p95 cover the requests served in the last 10 s. Their requests graph shows the responses that came back through them and the requests that failed at them, per second.
- **Why:** The owner asked: "Can we add latency and req/s graph also to LB and app server" (2026-12-19). Then they picked the full request time over the time spent inside the component only. It's what real load balancer and web server logs report, so a slow database shows in the app's latency.

## D146: Usage graphs show 2, 10 or 30 minutes (2026-12-19)

- **Decision:** every Usage tab (VM, component, website) starts with a selector, **2 min / 10 min / 30 min**, that sets the range of all its graphs. It's **one choice for every card**, remembered per browser like the display settings (D078); a first visit shows 2 min. The game keeps 30 minutes of history, one point per second, still not saved. At 10 and 30 minutes several seconds share a pixel: each pixel shows **their peak**, so a short spike stays visible. A second down within a pixel leaves a gap. The hover readout (D144) reads those peaks, and says "25 min ago" past two minutes.
- **Why:** The owner asked: "In all the usage tab, add a selector between 2min, 10min and 30min" (2026-12-19). Then they picked one choice for all cards over one per card, and the peak over the average for long ranges.
- **Settled during implementation (to review):** the selector's place (top right of the tab) and its look.

## D147: The usage graphs' history survives a reload, kept coarser past 2 minutes (2026-12-19)

- **Decision:** the graphs keep **one point per second for the last 2 minutes, then one point per 5 s**, the peak of those seconds (a second down leaves a gap), up to 30 minutes: 456 points per graph instead of 1,800. The 30-minute graph looks the same (a pixel covers 7.5 s); the 10-minute one shows 5 s steps. The history is **stored beside the autosave**, in its own browser entry, written at the same moments, and comes back on a reload when it matches the autosave's time (a history from another moment is ignored). It isn't part of the save file: named saves, exports and imports start their graphs empty. It's stored **by column, values rounded to 3 significant digits, without compression**: about 100 kB for the starter world's 30 minutes, an estimated 0.3 to 0.5 MB for a world of 50 graphs, well within the ~5 MB a site gets.
- **Why:** The owner asked: "Can you keep all the graph history on reload? How much does that impact the game memory footprint? Maybe 30min is too much?" (2026-12-19). Measured on the starter world's 30 minutes: 3.1 MB as plain JSON with every second, 793 kB with 5 s points past 2 minutes, 103 kB by column and rounded, and 10 to 14 kB compressed on top. The owner approved the coarser history ("ok"). Then they picked columns without compression over adding a compression library or the browser's asynchronous compression, which can't finish while the page closes. Memory is about 4 times smaller too.

## D148: Health checks wait in the backend's line, so an overloaded app falls out (2026-12-19)

- **Decision:** a load balancer's health check meets a busy backend the way a real one does.
  - **Layer 7** sends `GET /health` as a **real request in the backend's waiting line**, behind the users' requests, costing it a little CPU (1 ms, 10 times real like the app, _unverified_). It fails if it isn't answered within **1 s** (HAProxy's check timeout is about the interval; the game checks every 1 s), or at once if the line is full. After 3 failures in a row (D014) the backend is out; 2 successes bring it back.
  - **Layer 4** checks by TCP connect, which the kernel accepts even while the app is busy: it fails only when the backend's line is full and refuses.
  - A stopped backend fails at once, as before. With no healthy backend left, the load balancer answers 503, as before.
  - So an app whose line holds more than about 1 s of work leaves the pool; its load moves to the others, which may fill and fall in turn: a **cascading failure**. Once a line drains, its app passes its checks and comes back.
- **Why:** The owner picked I-150's "health checks wait too" (2026-12-19). Then they chose the real request in line over a threshold rule, the 1 s timeout over ALB's 5 s, and a different check per layer over the same check for both.
- **Not decided yet:** whether the game's numbers (interval, timeout, fall and rise) become settings of the load balancer.

## D149: A component's Usage tab graphs its waiting line and its oldest wait (2026-12-19)

- **Decision:** every component's Usage tab gets two graphs after its latency graphs (D145), over the picked range (D146): **requests waiting**, with the line's limit dashed (D133), and the **oldest wait**, with the 30 s timeout dashed (D131). Elasticsearch shows its search and write queues as a share of their own limits (1,000 and 10,000), with "full" dashed at 100%. The graphs keep their history like the others (D147).
- **Why:** The owner asked for I-150's "show the wait" as a graph, then picked both graphs over the count alone or the oldest wait alone (2026-12-19).
- **Settled during implementation (to review):** their place (after latency, before CPU and memory) and that the limits are part of each graph's scale.

## D150: No network time between two components on the same VM (2026-12-20)

- **Decision:** a hop between two components on the **same VM** adds **no network time** to a request's latency (D101): they talk over loopback, tens of microseconds. A hop between two VMs, or to and from a website, keeps **1 ms**. An Elasticsearch write waiting for its replicas adds the slowest replica's round trip, none for a replica on the primary's VM.
- **Why:** The owner asked: "Does latency depend on the VM too? If same VM it should have no network latency?" (2026-12-20). Then they picked "0 / keep 1 ms" over the measured values (0.01 ms on one VM, 0.3 ms within an availability zone, research/network-latency.md): a bigger gap, easier to see. The 1 ms between VMs is closer to a hop between two availability zones than within one.
- **Not decided yet:** availability zones and regions (I-153), which would give a hop between zones or regions its own time.

## D151: A hop between VMs takes 10 ms (2026-12-20)

- **Decision:** a hop between two VMs, or to and from a website, adds **10 ms** of network time (was 1 ms, D150). A hop within a VM stays free. A stage 2 read (6 hops) now spends about 60 ms in the network next to about 110 ms of CPU, so putting components together saves visible latency, traded against sharing the VM's CPU.
- **Why:** The owner asked whether the real timings have a gameplay impact; at 1 ms the network was 2 to 5% of a request's latency, invisible next to CPU costs scaled 10 to 50 times real (D128, D129). They picked scaling the network too: "even if it's not realistic it still has limited impact 10ms is not much?" (2026-12-20). A real hop within an availability zone is about 0.3 ms one way (research/network-latency.md).
- **Not decided yet:** the hop times of zones and regions (I-153), and faster links as an upgrade (I-154).

## D152: A component under CPU pressure shows what it got against what it wanted (2026-12-20)

- **Decision:** each component now records the CPU it **got** (what it used) beside what it **wanted** (D130).
  - **Usage tab graph (option A):** its CPU graph draws what it got as a solid line, what it wanted dashed, and the gap hatched, with its VM's vCPUs dashed and room above them for what it wanted (see below). Its number reads "got 1.0 · wanted 2.8 vCPU" when they differ.
  - **Notice (option C):** in the Overview and the Usage tab, an amber "**CPU pressure**: gets 1.0 of the 2.8 vCPU it wants. app-1 is full, shared with App 2.", with an **Open app-1** button that switches to the infrastructure view and opens that VM's card.
  - The logical view shows nothing new (the owner's earlier rejection stands).
- **Why:** The owner picked A + C from four mockups (2026-12-20). On the word, they first liked "throttled", then picked "CPU pressure" (Linux PSI's term, `/proc/pressure/cpu`) once told that "throttled" means a cgroup CPU limit (`cpu.max`, `nr_throttled`), which stays for capped components later (I-139, containers), where the fix differs.
- **Settled during implementation (to review):**
  - Under pressure means: its VM's CPU is at least 95% in use and it either got over 10% less than it wanted (`resources.pressureMissingShare`) or has requests waiting in its line, like PSI's "runnable but waiting for a CPU". Then the text reads "gets 1.0 vCPU while 19 requests wait".
  - The notice stays 5 s after the last second under pressure, since an app's demand comes in bursts and a load balancer taking it out stops them.
  - The CPU number in the infrastructure view's VM card is unchanged (still what its components wanted). Its CPU graph draws the same way as a component's (owner request, 2026-12-20): what it gave, at most its vCPUs, solid, and what its components wanted past that hatched.
  - The CPU graph's scale leaves room above the VM's size for what it wanted, up to 3 times the VM (cut past that). Scaled to the VM alone, an app using its whole VM drew got and wanted as one flat line along the top (owner report, 2026-12-20).

## D153: An app's and the OS's memory wobble by up to 5% (2026-12-20)

- **Decision:** an app server's memory and each VM's OS memory wander smoothly around their footprint, by up to **±5%**, drifting to a new point every 5 s (`resources.memory.noiseShare`, `noisePeriodSeconds`). It's real memory: it counts in the VM's total and toward the OOM killer (D107). Databases, Redis, load balancers and the JVM's heap (D119) don't wobble.
- **Why:** The owner asked for "a small noise in the memory of app, and OS too, something like +/- 5%, we will add the dynamic system later but for now only that" (2026-12-20): a flat 512 MB looked dead. Memory that follows the work stays proposed (I-155).
- **Settled during implementation (to review):** the wobble is deterministic, a hash of the component and the time (`sim/noise.ts`), so it draws nothing from the simulation's random numbers and a seeded world keeps its traffic.

## D154: Hovering a waiting gauge shows its count; the line is called "Requests waiting" (2026-12-20)

- **Decision:** hovering a component's waiting gauge on the diagram (D134) shows a small tooltip with the line's count against its limit: `Requests waiting: 87 / 100`. This amends D134's "no count on the diagram": the count shows only on hover. In the component's card, the line's row and graph are labeled **Requests waiting** instead of "Waiting" (Overview and Usage tabs).
- **Why:** The owner asked (2026-12-20) that the gauge have "a small tooltip that either say Waiting requests, have the number/max or something like that", and that the graph say "Requests Waiting instead of just Waiting to make it clear for the users". Out of four tooltip designs (one line; count and oldest wait; count and refusals; a number drawn beside the gauge), the owner chose the one line.
- **Settled during implementation (to review):** the label is written in sentence case like the card's other labels ("Oldest wait"). Elasticsearch's tooltip names the fuller of its two queues, the one the gauge is filled by: `Search queue: 870 / 1,000` or `Write queue: …`. A collapsed group's gauge shows its fullest member's line (D066). The tooltip sits centered above the gauge, counts the pointer within 4 screen pixels of it, follows the count live, and hides while a mouse button is held (dragging or panning). After the owner's test (it jumped in width between 99 and 100), it takes the game's card colors (panel background, border and text) instead of an inverted light box, its digits are all one width, and the count is padded to the limit's width, so the box keeps one size. At the owner's request, the text changes at most once per second of real time while the same gauge is hovered; a newly hovered gauge shows its count at once.

## D155: Moving a component takes time: stop, install, start by default, with two faster moves to unlock (2026-12-20)

- **Decision:** a move (D036) is no longer instant (amends D037). There are three levels; the first is the default, the other two are **upgrades** unlocked later (the tech tree, GAME_DESIGN, isn't designed yet):

  1. **Default, stop first:** the old copy **stops** (1 s, like D123), the component **installs** on the new VM, then **starts** there with its start time (D109). It's down for all three: long downtime.
  2. **Upgrade 1, install first:** it installs on the new VM while the old copy **keeps serving**, then the old copy stops and the new one starts. Down only for the stop and the start.
  3. **Upgrade 2, start first:** it installs and **starts** on the new VM while the old copy serves, then the wires follow the new copy and the old one stops: little or no downtime.

  Before the upgrades, a player who wants no downtime does it by hand: create a new component, wire it, then delete the old one. The upgrades make the move a shortcut for the same thing, keeping the same component.

  **Display:** the node in the logical view stays **one node**, with the **centered fill-bar button** of repairs and starts (D095, D111) reading **"Moving"** and a countdown (while the old copy serves, it serves under the button). In the infrastructure view, the new VM shows a **dashed ghost** of the component, "installing", with its progress. When it starts on the new VM, the ghost becomes the component and the button reads "Starting".

- **Install time:** **5 s for every component**, on game time like starts (D110).
- **While installing:** the ghost uses **no CPU and no memory** on its new VM: a real install is mostly downloading and unpacking, disk and network, which the game doesn't model. A VM too small for it shows only at the start, through the OOM killer (D107), as for any start.
- **Why:** The owner asked (2026-12-20) that a move not be instant ("we should first stop the app then move it, it take 5s, then it take time to start on the new node"), and whether that time should be a setup/install time on the new VM. Shown two orders, the owner first chose install first as more realistic, then made the move a progression: "the default will be that you stop on the first then install and start having long downtime", install first as the first upgrade, and starting on the new VM before stopping the old one, the wires following it, as the second ("as game progress the move option become a shortcut"). Out of three displays (the node marked as moving with a ghost on the new VM; a ghost node in the logical view too; the infrastructure view only), the owner chose the first, keeping the existing centered button with "Moving". The owner chose 5 s for every install, and no CPU or memory while installing.
- **Settled during implementation (to review):**
  - The diagram button read "Moving" through the stop and the install (6 s), then "Starting"; replaced by one bar over the whole sequence (D157). The VM chips read "stopping" on the old VM, then "installing" (dashed, faded) and "starting" on the new one.
  - While it stops, the component uses nothing on its old VM: its memory is freed at once.
  - A **crashed** component moves at once (nothing to stop, nothing installed until it's repaired, and then it only starts). A component whose **old VM is down** skips the stop and installs on the new VM.
  - A second move is refused while it stops; once it installs or starts on the new VM, a move starts over from that VM.
  - **A VM going down during a move:** like any start, it ends the move where the component is. Killed during the stop, it stays on its old VM, down, and starts there when the VM comes back; killed during the install or start, it stays on the new VM and starts there when the VM comes back, without installing again. If the new VM is deleted during the stop, the component installs and starts on its old VM.
  - Killing the component during a move cancels it the same way.
  - A database moved while a replica was promoted comes back a replica (D031): every start that ends now checks for another primary, which also covers repairs.
  - The "Move" level is the default one only: the upgrades wait for the tech tree (built in D163).
- **Still open:** cancelling a move, and a database's data (I-128). How the upgrades are unlocked: D163.

## D156: A new component installs for 5 s before it starts (2026-12-20)

- **Decision:** a component dropped on the diagram goes **Installing** (5 s, D155) and then **Starting** (D111) before it serves, on the same centered button. Like a move's install, it uses no CPU or memory while installing. Restarts (a repair, the OOM killer, a VM coming back) don't reinstall: the software is already there.
- **Why:** The owner's choice (2026-12-20): every new copy of a software goes through the same install, whether it's new or moved.

## D157: One start button fills over the whole sequence, its text naming the phase (2026-12-20)

- **Decision:** in the logical view, a component's centered button (D095, D111) shows **one bar over its whole sequence**: a move's stop, its install and its start (D155), or a new component's install and start (D156). Its text **names the phase it's in**, "Stopping", then "Installing", then "Starting", and its countdown is the time left **until it answers**, the whole rest of the sequence. This replaces D155's "Moving" text, and the card's status reads the same word.
- **Why:** The owner's request (2026-12-20): "a single badge with all time added but the text change, so it goes x second as stopping, y second as moving/installing, z seconds as starting but the badge progress is the total time x+y+z".
- **Settled during implementation (to review):** the countdown is the whole time left, not the phase's own; the middle phase reads "Installing" (the owner offered "moving/installing"). A start slowed by a full VM (D115) makes the countdown run slower, as before.

## D158: The infrastructure view names each app's website on its entry (2026-12-20)

- **Decision:** in the infrastructure view, a component's entry on its VM shows the same muted subtitle as its node in the logical view: an app server's **website** (`metroleaf.app`), a database's or Elasticsearch node's **cluster**.
- **Why:** The owner's request (2026-12-20): with several apps on the VMs, nothing told which website each one served; "add the small app name like in the logical view, in the same color that is not very visible".
- **Settled during implementation (to review):** clusters show too, as in the logical view. The subtitle is the first to shorten (with an ellipsis) when an entry is narrow, so the component's name stays readable.

## D159: The Usage tab is called Metrics (2026-12-20)

- **Decision:** the cards' **Usage** tab (components D124, VMs D120, websites D142) is renamed **Metrics** everywhere. Earlier entries that say "Usage tab" mean this tab.
- **Why:** The owner's request (2026-12-20): "Rename usage tab to metrics everywhere".

## D160: A VM's button fills over its stop and boot together (2026-12-20)

- **Decision:** like a component's start (D157), a resized VM's centered button (D123) shows **one bar over its stop and its boot**, its text naming the phase, "Stopping" then "Booting", and its countdown running to when the VM is up. A reboot without a stop fills over its boot alone.
- **Why:** The owner's request (2026-12-20): "Same thing the VM has stopping+booting, should be combined".
- **Settled during implementation (to review):** the VM's bar ends when the VM is up; its components then show their own start on their nodes (D111), as before.

## D161: Two layers of upgrades: a global tech tree for ops, per-app upgrades from the developers (2026-12-20)

- **Decision:** upgrades come in two layers. The **global tech tree** holds what the ops team can do: new components, tools, procedures and automations, which apply to the whole game once unlocked. **Per-app upgrades** hold what an app's code does: the player asks the developers, they ship a new version, and it changes that app only. Example of the line: draining a backend out of the load balancer before a stop is global, an app that finishes its requests on SIGTERM is per app (I-144).
- **Why:** The owner's direction (2026-12-20): "a global tech tree the player unlock global upgrade, like new capabilities or new components" and "a progress system/upgrades for each app, linked to the notion of requesting things from developers". They approved the LLM's rule for the split, "global = what ops can do, per app = what the code does", because it follows the real line between infrastructure and application code.
- **Not decided yet:** the tree's tab and layout, what pays for each layer, how a developer upgrade arrives, and the first upgrades (I-156).

## D162: The tech tree is a free radial tree, one path to each upgrade (2026-12-20)

- **Decision:** the global tech tree (D161) is a **free tree**: themes grow from one root, and a theme splits into sub-branches (for example VMs → sizes, VMs → auto reboot). The tree is **radial**: the root sits at the center, each theme takes a **wedge** of the circle sized by how many upgrades it holds, each depth is a ring further out, a parent sits **centered on its children's angles**, and links curve outward. The player drags to move around it at full size. There are **no eras** and no strict category rows. Each upgrade has **exactly one parent**, so there's only one path to it: no links across themes.
- **Why:** The owner's direction (2026-12-20). They rejected the LLM's layouts grouped by category and era ("We don't have to have a strict separation per category"), asked for "a free tree with multiple branch going out per theme", then for something "more grid like, aligned but not everything grouped" with "only 1 path to an upgrade", and preferred left to right over radial. Seeing a strict grid, they asked to drop it again: "I like things that were not all at the same level like in the previous left to right exemple". Shown left and right, four directions and radial drawn that way, they chose radial ("let's go with radial").
- **Not decided yet:** the themes and upgrades themselves, whether far branches are hidden until reached, and what pays for an upgrade (I-156).

## D163: The tech tab: free instant unlocks in the sandbox, the planned tree, and the two faster moves built (2026-12-20)

_(The Move entries became Rollout I to III: D189.)_

- **Decision:** a third tab, **Tech**, next to Logical and Infrastructure, draws the global tech tree (D161) radially (D162).
  - **Unlocking:** while the game is a sandbox (D007), an upgrade is unlocked by a click, **free and instant**. _(It now costs tech points: D176.)_
  - **Content:** the whole tree from the mockup. What the game already has (VMs, the default move, load balancer, several load balancers, Redis, search and its index replicas, databases and read replicas, status, metrics, latency) is **unlocked from the start**. The designed upgrades, **Install first** and **Start first** (D155), can be unlocked, each after its parent. Everything else is shown as **planned**: in its place in the tree, not clickable.
  - **The faster moves are built:** once unlocked, a move uses the best way unlocked. **Install first** installs on the new VM while the component keeps serving, then stops it and starts it there (down for the stop and the start). **Start first** also starts the new copy on the new VM while the old one serves, then the wires follow the new copy and the old one stops: no downtime.
  - **The center:** an unlabeled dot the themes grow from, with no card. It was first labeled "Garage", an era name; the owner asked to remove it with the eras and chose no label (2026-12-20).
  - **Far branches:** a per-browser option in the tab, **Show only what's next** (off by default), hides what's further than one step from what's unlocked and ~~shows "+N" for each hidden branch~~ (removed by D178), so the owner can try both and decide later.
- **Why:** The owner's answers (2026-12-20) to "Implement in game": free and instant unlocks for now, the mockup tree with planned entries, both move upgrades built, and "make this an option so I can choose later what feels better" for hiding far branches.
- **Settled during implementation (to review):**
  - The move picks the best way unlocked on its own; there's no per-move choice.
  - A component still starting moves the default way: nothing serves yet. A crashed one, or one whose VM is down, still moves at once.
  - While it keeps serving, its node shows the usual centered button, one bar over the whole move (D157): "Installing", then "Stopping" and "Starting" (install first), or "Installing" then "Starting" (start first). It stays running, with a "moving to vm-x" badge; its entry on the old VM reads "→ vm-x" and the new VM shows a dashed ghost entry ("installing", then "starting").
  - Start first: the new copy's start CPU and its rising memory count on the new VM (and slow starts there like any start, D115); the VM card lists it as "(moving in)". At the switch, its waiting line goes with it, and the old copy's CPU and memory are freed at once (no drain yet, I-144).
  - A kill, or its old VM going down, cancels the move: it stays where it was. The new VM going down pauses the install or start; the new VM deleted cancels it. If the OOM killer picks the new copy, the move fails and the old copy keeps serving.
  - Unlocks are saved with the world (saves from before have none), and Reset or Clear start with none.
  - Look: rings at 280, 440, 590 and 730 px from the root; a theme gets at least 2.2 leaves' worth of the circle so small themes don't overlap; one color per theme; unlocked boxes filled, available ones with a solid border and "Free to unlock", locked and planned ones dashed. Drag to move, scroll or +/- to zoom (35% to 200%), Center to go back. Clicking an entry opens its card at the top right, with Unlock when it can be.
  - The tab remembered across reloads (D140) is now stored by name; older memory still opens the infrastructure view.
- **Renamed (owner, 2026-12-20):** the tech entries are named **Move I** (stop first, the default), **Move II** (install first) and **Move III** (start first); the root VM entry is **Virtual Machine I**, in line with Virtual Machine II to VI (D164). The descriptions still say how each move works.
- **Removed from the tree (owner, 2026-12-22):** Auto replace, Autoscaling, Zones, Regions, Faster links, Placement groups, Several LBs, Sentinel and Index replicas. The Network theme had nothing left, so it's gone too. Only the tree entries go: several load balancers behind one domain (D040) and choosing an index's replicas keep working in the game, with nothing to unlock. The owner gave no reason, so the ideas behind the others stay in IDEAS.md (I-153, I-154).
- **Card next to its entry (owner, 2026-12-22):** an entry's card opens **next to its box**, not at the top right: just right of it, following pan and zoom at a constant size, on the left when it doesn't fit, as for components (D018). Settled during implementation (to review): near the bottom of the view it grows upward, so its button stays in view.

## D164: The VM branch unlocks Azure's three size families; a new VM starts at the smallest size (2026-12-20)

- **Decision:** the tech tree's VM theme (D162) unlocks VM sizes, matching Azure's families exactly ([research/vm-sizes.md](research/vm-sizes.md)):
  - **Virtual Machine** (unlocked from the start): **1 vCPU / 2 GB**, a small VM like Azure's burstable B1ms.
  - **Virtual Machine II to VI**, general purpose (Dsv5, 4 GB per vCPU): 2 / 8, 4 / 16, 8 / 32, 16 / 64, 32 / 128.
  - From **VM II**, one ring further out (on VM III's ring), **Memory optimized I to IV** (Esv5, 8 GB per vCPU): 2 / 16, 4 / 32, 8 / 64, 16 / 128.
  - From **VM II**, one ring further out (on VM III's ring), **Compute optimized I to IV** (Fsv2, 2 GB per vCPU): 4 / 8, 8 / 16, 16 / 32, 32 / 64. Three of D105's sizes are this family; its 2 vCPU / 4 GB is gone.
  - Each entry unlocks one size and needs the one before it in its line.
  - **Every VM starts at the smallest size**: new VMs and the VMs of the starter world (Reset). The first thing a player unlocks and does is upgrading a VM to tier II.
  - The size picker shows **every size**, grouped by family; sizes not unlocked are **greyed and locked**, with "Unlock in the Tech tab". A VM keeps a size it already has, unlocked or not.
- **Why:** The owner laid out the branch (2026-12-20): "Virtual Machine => Virtual Machine II (2Cpu) => … => Virtual Machine V (16 CPU)", a Memory Optimised line and a Compute optimized line from VM II, and asked whether it matched Azure. Seeing it built, they moved both lines' first tier to VM II's ring: "it doesn't make sense to unlock them otherwise because VM III is better" (first built branching from Virtual Machine, then from VM II on the same ring, D165). Seeing that, they asked to move both first tiers to the next ring instead (2026-12-20): Memory optimized I and Compute optimized I now sit on VM III's ring, still after VM II. Then they asked (2026-12-20) that the first compute optimized be 4 vCPU / 8 GB and the first memory optimized 4 / 32, beside VM III on its ring and requiring VM III, so each line starts where it's a real choice next to VM III. Last, compute optimized requires **VM II** instead (2026-12-20): "That way every upgrade has an interest otherwise if you already have VM III it doesn't have any interest to unlock compute optimized (as long as we don't have the cost mecanic)". Then memory optimized went back to 2 vCPU / 16 GB, also requiring VM II (2026-12-20). So from VM II the player picks between VM III (4 / 16), memory optimized I (2 / 16, the same memory on 2 vCPU) and compute optimized I (4 / 8, VM III's vCPUs with half its memory). The owner found it good and added VM VI (32 / 128) and Compute optimized IV (32 / 64) (2026-12-20). Their memory numbers (2 / 8 to 16 / 64) were Azure's general purpose ratio, and the game's sizes were Azure's compute optimized ratio. They chose "Match Azure exactly", 1 vCPU / 2 GB for the first VM, locked sizes shown in the picker, and for a new VM: "Can they be the smallest size? So the first thing the player will unlock and do is the vm upgrade to tier 2".
- **Settled during implementation (to review):**
  - New size ids follow the old pattern (`2c-8g`, `16c-128g`…); the old ids keep their sizes. A VM of an old save with no size gets 1 vCPU / 2 GB; one with the removed 2 vCPU / 4 GB gets VM II, 2 vCPU / 8 GB.
  - Tech ids `vm2`…`vm6`, `vmMemory1`…`vmMemory4`, `vmCompute1`…`vmCompute4`; the tree draws memory optimized on one side of the general line and compute optimized on the other, with two more rings (870 and 1010 px) for the deepest entries. Overlaps are settled by D165's force layout.
  - Each entry's card shows only its size ("4 vCPU, 32 GB"): the owner writes the descriptions themself (2026-12-20).
  - The starter world on 1 vCPU VMs still serves all three websites with no failure at its starting traffic, but its apps run near 90% to 120% of a vCPU (balance report). The balance ladder's targets (D127, D129) assumed 2 vCPU VMs and now read **OFF**, to retune together with prices.
  - Tests that weren't about sizes run on 2 vCPU / 8 GB VMs (VM II), with every size unlocked (`testSimulation` in `src/sim/testing.ts`); they were written for 2 vCPU / 4 GB, and only the JVM heap tests needed new numbers.

## D165: The tech tree has a ring per entry and settles with a fixed force layout (2026-12-20)

- **Decision:** two changes to the tech tree's layout (D162):
  - **A ring per entry (its tier)**, not its depth in the tree. An entry is one ring further out than its parent by default, but it may sit **on its parent's ring**, linked sideways along it. Memory optimized I and Compute optimized I depend on **VM II** again (as the owner first laid out the branch). They first sat beside it on its ring, then on the next ring, then memory optimized moved beside VM III; now both are one ring past VM II again (D164). No entry sits on its parent's ring today, but the option stays.
  - **A settled force layout:** the radial layout is the starting point, then a small force simulation runs a fixed number of steps: boxes push each other apart, each entry is pulled back to its ring and toward its place in its theme's wedge. There's no randomness, and it runs once when the tree is drawn, never animated, so the same tree always looks the same and nothing moves on screen. Adding an entry can nudge its neighbors.
- **Why:** The owner asked (2026-12-20): "Are we forced to switch the parent branch? We should be able to depend on a research from the same ring", noticed overlaps, and asked for a layout "using gravity or something but … deterministic that stay the same and doesn't move". Between tiers with a force layout, a mockup of both, and hand-placed positions, they chose "Tiers + force layout".
- **Settled during implementation (to review):**
  - An entry beside its parent starts a box and 70 px away from it along the ring (on the side of its order among its siblings), and keeps that room, so the short arc linking them shows. Its branch counts one more leaf, so the theme's wedge widens for it.
  - The layout runs 300 steps of pulls (back to the ring, back toward the wedge angle) and pushes (overlapping boxes, 16 px apart), then 60 steps of pushes only. It takes about 10 ms, once per set of visible entries; unlocking an entry doesn't move anything.
  - The rings stay at 280, 440, 590, 730, 870 and 1010 px, then 140 px apart; an entry ends within a few pixels of its ring.

## D166: A component under CPU pressure shows a got-and-wanted bar under its box in the logical view (2026-12-20)

- **Decision:** in the logical view, a component under CPU pressure (D152's definition, held 5 s) shows a **thin bar under its box**, as wide as the box: the solid part is the share of the CPU it wants that it gets, the rest is **hatched**, like its CPU graph (D152). The bar is **amber**, and **red** once it gets less than half of what it wants. Nothing shows while it gets what it wants (D102). The bar follows the live numbers, its fill changing **at most every 200 ms** so it doesn't flicker (the owner first tried 500 ms, then chose 200 ms), and **hovering it** shows only its CPU, `CPU pressure: gets 1.0 of 2.8 vCPU`, its text changing at most once a second like the waiting gauge's (D154). This reverses the owner's earlier choice of no CPU warning in the logical view (I-136, question 5; D152).
- **Why:** The owner asked (2026-12-20) for "a way to make the cpu starvation for the components visible in the logical view, some icon or some way of representing the contention". Out of five mockups (a percent dot, the got-and-wanted bar, a hatched outline, a full VM tag, slow packets), they chose the bar, option B. Seeing it built, they asked that it refresh in real time ("It feel slow, it should be in real time"), for a hover text "with the same 1s max refresh rate for the text as the waiting requests", and that the text say only the CPU, not the full VM or the waiting requests.
- **Settled during implementation (to review):**
  - Live numbers: the last full metrics second blended with the part of the current one already run (a sliding 1 s view), worked out every frame. Whether it's under pressure still follows D152 (checked once per game second, held 5 s), but the bar only shows while it's starving right now, getting more than 10% less than it wants (D152's threshold): a component under pressure only because requests wait, or within the 5 s hold, shows none (owner: "Don't display the bar when it's not starving"). Once it shows, it stays at least 2 s, at its last fill, so it doesn't blink (owner: "keep the bar for at least 2s, to avoid it flickering"). The 200 ms and 2 s count real time, not game time. A held bar follows its box and goes at once when that box isn't drawn any more (grouped, collapsed or expanded), so it never lingers at an old place.
  - The tooltip hangs under the bar, clear of the box.
  - It sits 4 px under the box, 4 px tall, from the end of the box's 4 px colored left strip to its right edge (the owner chose this out of three offsets: after the strip, aligned with the text, or text-aligned on the left only); the solid part is amber (`#f59e0b`) or red, the rest hatched in the same color over the gauge track. A collapsed group's stack (D066) shows its most starved member.
  - It's drawn on the traffic canvas with the waiting gauges (D134).
- **Collapsed groups (owner, 2026-12-20):** a collapsed group's stack (D066) draws its worst member: the most starved member's bar, and the fullest member's waiting gauge (D134). Hovering either shows **only a count**, not that member's numbers: `CPU pressure: 2 of 4 starving`, and `Waiting lines: 2 of 4 at least half full` (members whose own gauge would show). The owner picked the count over an average or naming the member, for both bars, with the count alone as the text. The waiting tooltip's wording was settled during implementation (to review).

## D167: Auto reboot: once unlocked, a dead VM reboots on its own after 5 s (2026-12-22)

- **Decision:** the tech tree's **Auto reboot** entry (D162), after Virtual Machine I, can be unlocked. From then on, any VM that dies stays **down for 5 s** of game time, the time to notice it's dead, then **boots on its own** (10 s, D116) and everything on it starts. The down VM shows the countdown, and the player can still reboot it at once.
- **Why:** The owner asked (2026-12-22) to "implement the VM auto reboot mechanic linked to the tech tree auto reboot", and chose 5 s over 2 s (the pause after an OOM kill, D114) and an instant reboot. Real clouds do it too, minutes instead of seconds ([research/vm-recovery.md](research/vm-recovery.md)).
- **Settled during implementation (to review):**
  - It applies to every VM: there's no per-VM switch. A VM the player kills comes back too, since **Kill** is today's only way for a VM to die and stands for a host failure (D123). So with it unlocked, a VM can't be kept down.
  - A VM already down when it's unlocked waits 5 s from then. A VM killed again while booting waits again.
  - The centered button on the VM, and on its components in the logical view, reads "Auto reboot 4s" and reboots at once when clicked. The VM's and the component's cards say "reboots on its own in 4s".
  - A component killed on its own stays down, as with a manual reboot.

## D168: A debug button unlearns a tech (2026-12-22)

- **Decision:** the card of an unlocked upgrade in the Tech tab has an **Unlearn (debug)** button that takes it back.
- **Why:** The owner asked (2026-12-22): "for the purpose of debug add a button to unlearn a tech". It's a testing aid, not a game mechanic.
- **Settled during implementation (to review):**
  - It also takes back every upgrade after it, since an upgrade needs its parent (D162).
  - What the world already has stays: a VM keeps its size, a move under way finishes. A dead VM waiting for its auto reboot (D167) stays down.
  - What's unlocked from the start has no button.
  - The button shows only on the development server (`npm run dev`), not in a production build.

## D169: The business gives the ops team a budget, and tech points are its engineering time (2026-12-22)

- **Changed by D171 (2026-12-27):** the budget is dropped, users earn the player money again. Tech points as engineering time, fewer of them when firefighting, and no soft lock stay.
- **Decision:** the player doesn't earn money. **The business does**, and gives the ops team a **budget**, which covers only that team's own costs, not the developers'. **Tech points**, the price of the global upgrades (D161), stand for the team's **engineering time**:
  - **Over budget**, the team earns fewer tech points, or none: layoffs.
  - **Not reliable enough**, it earns fewer, or none: the team is firefighting.
  - **The player can never be stuck** (no soft lock): the load is dynamic, and users who aren't happy leave until the infrastructure is manageable again.
- **Why:** The owner's idea (2026-12-22): a budget fits the ops side better than running a company, since the product earns the money, not the ops team, and an ops person doesn't handle company-wide money. This replaces "you earn money from served requests" in D002.
- **Alternatives:** earned money with debt or a game over (I-158).
- **Not decided yet:** fewer points or none, the amounts, how the budget is set and reviewed, what counts as reliable, how the team grows, how users grow and leave (I-158, I-159), and how developer time is paid for (I-160). Nothing is built.

## D170: No game over, but losses that hurt (2026-12-22)

- **Changed by D206 (2026-12-28):** running out of money ends the game. The other losses stay.
- **Decision:** the main game never ends on a failure. The risk is losing what the player built:
  - Users leave much faster than they come back.
  - ~~The team shrinks, so tech points come slower (D169).~~ _(No team: D175.)_
  - A website that fails for too long is taken away from the player for good.
  - Data lost without a backup stays lost.
  - The tech tree is always kept.
- **Why:** The owner's choice (I-011), after asking whether a game with no way to lose is less fun. Being stuck is ruled out (D169), but there must be something to lose. A game over would end a long run and make trying risky designs feel dangerous.
- **Alternatives:** being fired after several bad reviews; both, as separate modes (kept in I-011 for later).
- **To watch when tuning:** the load falling makes recovery easier, so losses must be felt at once and take a while to win back.
- **Not decided yet:** the amounts, how long is "too long", and how a player gets new websites. Nothing is built.

## D171: Users earn the player money, which pays for the servers (2026-12-27)

- **Decision:** the budget of D169 is dropped. **Users make money, and the player pays for the servers** with it, as in D002. The economy must encourage the player to **grow the apps, have more users and stay reliable**.
- **Why:** The owner, after seeing the budget drawn out (I-161): a budget "doesn't really reward the player like earning money would".
- **Kept from D169 and D170:** tech points are engineering time, fewer when firefighting; no soft lock, unhappy users leave; no game over, but losses that hurt.
- **Not decided yet:** how much users pay, how reliability changes it, what else money buys, what happens at zero (I-162), and what replaces "over budget means layoffs". _(Settled and built with D179, except what else money buys.)_

## D172: Served requests pay, reliability multiplies it, growth has milestones, and the first purchase is a bigger server (2026-12-27)

- **Decision:** how money works (D171):
  - **Each served request earns money**, a failed one earns nothing.
  - **Availability multiplies a website's income**, by the nines, like SLA tiers, and a reliable website gains users faster.
  - **Milestones:** a website pays a one-time bonus when it first reaches a number of users.
  - **Money buys growth:** the **first purchase is a bigger server**; new websites to host come later.
- **Why:** The owner approved I-162's proposal (2026-12-27) and set the first purchase: "first purchase should be a bigger server".
- **Not decided yet:** the numbers (I-162's are examples), what happens at zero, hiring engineers, and whether a bigger server has a price of its own on top of its running cost. Bigger sizes also need their tech unlocked (D164), so the first tech points must come early (I-163). _(Built with D179: servers have no price of their own, only a running cost.)_

## D173: Packets move at half the speed: 0.9 s per hop (2026-12-27)

- **Decision:** a packet crosses a hop in **0.9 s** instead of 0.45 s (D101), and so do replication and Elasticsearch packets and the dots on busy lines. The network time in the reported latency doesn't change: it's a separate clock (D101).
- **Why:** The owner asked: "reduce packet speed by 2" (2026-12-27).
- **Side effect:** requests stay in flight twice as long, so about twice as many packets are on the wires at the same traffic, and a change takes twice as long to travel through the diagram.

## D174: Tech points come from incidents, less each time, and from user milestones (2026-12-27)

- **Decision:** two sources of tech points:
  - **Solving incidents:** each kind of incident pays less every time it happens, down to nothing. Automating a kind pays its remaining points at once; after that its automated fix pays nothing. New components bring new kinds. A failure the player causes with Kill pays nothing.
  - **User milestones** (D172) pay tech points as well as money.
- **Why:** The owner's idea of points for solving incidents, without making failures an income or lower failure rates a loss (I-163). Milestones make growth the way to both resources, as in Cities: Skylines II ([research/game-progression.md](research/game-progression.md)).
- **Open:** ~~a steady trickle from hired engineers~~ (settled by D175), the amounts, and the incidents themselves: failures must first happen on their own. Milestones are built (D176); incident points are not.

## D175: The player is the only ops, and tech points rise slowly on their own (2026-12-27)

- **Decision:** there is **no hiring and no team**: the player is the only ops. **Tech points also increase slowly on their own**, as a third source next to incidents and user milestones (D174).
- **Why:** The owner's choice, over engineers on call who would fix incidents by themselves (I-164). The slow rise keeps points coming once incidents and milestones have paid out, so no soft lock (D169).
- **Follows from it:** the team shrinking (D170) and layoffs (D169) no longer apply. The rise is the player's own engineering time, so D169's rule stays: slower while websites aren't reliable enough.
- **Built** with D176, whose amounts are first values.

## D176: Tech points are built: a slow rise, user milestones and a price per upgrade (2026-12-27)

- **Decision:** tech points come into the sandbox now, before money: the slow rise (D175), the points of user milestones (D174) and a **price on every upgrade**, which replaces D163's free unlocks. Points for incidents wait until failures happen on their own.
- **Why:** The owner asked (2026-12-27): "Can we first implement tech point? Now".
- **Settled during implementation (to review)**, all in `SIM_CONFIG.tech`:
  - **Slow rise:** 1 point a minute of game time _(plus each website's share since D177)_. **Half** while any wired website served less than 99% of its requests over the last 60 s. A website with no wire yet doesn't count.
  - **Milestones, per website:** 750 users +3, 2,000 +5, 5,000 +10, 10,000 +20, 20,000 +40. The website must serve them reliably for 60 s without a break, so moving the users slider alone pays nothing. Users a world starts with don't pay.
  - **Prices** _(raised by D178)_**:** Virtual Machine II 3, III 8, IV 15, V 30, VI 60; Memory optimized and Compute optimized I 8, II 15, III 30, IV 60; Auto reboot 5; Move II 8, Move III 20.
  - **Where it shows:** the balance on the Tech tab from every view; balance and rate in the Tech tab's toolbar; the price under an upgrade's name, in color once affordable; the next milestone under the users slider of a website's card.
  - A new world starts at 0 points. An older save keeps its upgrades and starts at 0, its websites past the milestones they are already at.
  - Unlearn (D168) gives the points back.

## D177: Each website adds to the tech point rate by its size (2026-12-27)

- **Decision:** on top of the player's own 1 point a minute, each website adds points for as long as it serves its users reliably, in steps at the user milestones:

  | Website serves | Adds per minute |
  | -------------- | --------------- |
  | under 750      | 0               |
  | 750            | 0.25            |
  | 2,000          | 0.5             |
  | 5,000          | 1               |
  | 10,000         | 2               |
  | 20,000         | 4               |

  - **The share follows the current users:** a website that loses users adds less (D170). The points already paid by a milestone stay.
  - **A failing website only loses its own share.** The player's own rate still halves while anything is failing (D169).

- **Why:** The owner wants the base rate to grow later in the game, and asked whether by the number of websites or their size. Both: counting websites alone rewards many tiny ones, and counting only the biggest gives no reason to open a second. From 5,000 users up, one big website earns as much as two half its size, so the player picks the challenge.
- **Follows from it:** tech points are less the player's free time than the **experience of running bigger systems**. Later upgrades must cost more: the whole tree costs about 375 points today _(about 2,000 since D178)_, and three websites at 20,000 users earn 13 a minute.
- **Settled during implementation (to review):**
  - A website's share starts once it has **reached** the milestone (60 s of reliable service, D176), so moving the users slider up doesn't pay at once.
  - Its card shows what it earns, and what the next milestone would bring.

## D178: Higher upgrade prices, and no "+N" on the tech tree (2026-12-27)

- **Decision:** upgrades cost more, rebalanced for the rates of D177. The "+N" that counted the hidden upgrades behind a box (D163) is removed; "Show only what's next" stays.
- **Why:** The owner's request. At the old prices, websites that earn by their size would have bought the whole tree quickly.
- **Settled during implementation (to review)**, in `SIM_CONFIG.tech`:
  - Virtual Machine II 5, III 20, IV 60, V 150, VI 400. Memory optimized and Compute optimized I 20, II 60, III 150, IV 400, as the general sizes on the same rings. Auto reboot 15. Move II 25, Move III 80.
  - Each size costs about 3 times the one before, while the rate grows from 1 to about 13 a minute, so the last upgrades take the longest even for a big business. The whole tree costs about 2,000 points (375 before).

## D179: Money is built: servers cost only while they exist, and debt stops them (2026-12-27)

- **Decision:** money (D171, D172) comes into the sandbox, with the owner's two answers:
  - **Servers have a running cost only**, nothing upfront, like a pay-as-you-go cloud. The "first purchase" of D172 is therefore a bigger running cost.
  - **At zero, debt, then VMs shut down.** Below $0 the player can't add a server or make one bigger. They can still shrink, delete, restart and repair. At a debt limit, the cloud provider stops the most expensive VMs one by one until the income covers the bill.
  - **Never stuck** (D169): one VM of the smallest size is always allowed _(until the game is over, D206)_.
- **Why:** The owner's choices (2026-12-27), over a purchase price on top of the running cost, and over debt without shutdowns or a balance that stops at zero.
- **To watch:** a shutdown cuts income, so a bad stretch can spiral. The owner was told and chose it.
- **Settled during implementation (to review)**, numbers in `SIM_CONFIG.money`:
  - **Currency:** dollars, shown whole. The owner found the first amounts too small and had them all multiplied by 10 (2026-12-27); the ones here are the new ones. A new world starts with $1,000, and so does a save from before money.
  - **Income:** about $40 a minute per 1,000 users, paid per served request, times the availability of the website's last 2 minutes: ×0.5 under 99%, ×1 from 99%, ×1.25 from 99.9%, ×1.5 from 99.99%. _(Changed by D207: $45, over 5 minutes, no ×1.5.)_
  - **Milestone bonuses**, with the tech points of D176: 750 users $150, 2,000 $400, 5,000 $1,000, 10,000 $2,000, 20,000 $4,000 (about 5 minutes of that income).
  - **Server cost:** $10 a minute per vCPU, ×1.3 for memory optimized and ×0.9 for compute optimized, as Azure's prices compare ([research/vm-sizes.md](research/vm-sizes.md)). A VM that is down still costs, as in a real cloud. One the provider stopped doesn't.
  - **Debt limit:** $1,000. The debt stops growing there. The provider warns 10 s ahead, stops one VM, and waits 10 s before the next. Among VMs of the same price it takes an empty one first, then the newest. ~~The last VM of the smallest size is never stopped.~~ _(It is, and the game ends: D206.)_
  - **A VM stopped for debt** starts again only when the player starts it, once back at $0 or above. Auto reboot leaves it alone.
  - **Where it shows:** balance and rate in the top bar in every view, with a red notice in debt; a VM's cost in its card, on each size and on New VM; a website's income and the reason for its rate in its card.
- **Not built:** users who grow and leave on their own. Until then the users slider sets the income, so money can be made just by moving it on an infrastructure that holds.

## D180: A Billing tab: server costs over time, and income per website (2026-12-27)

- **Decision:** a fourth tab, **Billing**, like a cloud provider's cost center. A click on the money in the top bar opens it too.
  - **Server costs:** a graph over time and a table, grouped by **resource type** or by **resource** (each VM).
  - **Website income:** its own graph and table, broken down **per website**. It is **not linked to the VMs**: no website is charged for the servers it uses.
- **Why:** The owner asked for "a cloud provider cost center with graph of cost over time, ability to group per resource type or per resources" and "a breakdown per website", and chose a tab over a panel on top of the game. Splitting shared servers between websites was proposed and turned down.
- **Settled during implementation (to review):**
  - A VM's type is what it runs: load balancers, app servers, Postgres, MySQL, Redis, Elasticsearch, or empty VMs. One running several components counts for each in equal parts.
  - Three totals on top for the chosen period: income, servers and profit, each with its rate now. Profit is for the whole game, never per website.
  - The same 2, 10 and 30 minute ranges as the other graphs (D146), shared with them. Stacked lines with a light fill, in dollars a minute, one point per 5, 15 or 60 s: the top line is the total. (The first version had bars; the owner asked for lines, 2026-12-27.)
  - The tables show each row's current cost (or income) a minute and its share of the current total; the amounts over the period are only in the totals on top (owner feedback, 2026-12-27).
  - Milestone bonuses count in the totals on top only: not in the graph, where they would dwarf the rest, nor in the table (owner feedback, 2026-12-27).
  - By resource, the graph shows the 7 most expensive servers (all of them up to 8) and the others together; the table lists every one. Deleted servers and websites stay for as long as the period covers them.
  - The graphs have their own colors: the components' accents are too close to each other to stack, above all for color-blind players.
  - The history covers the last 30 minutes of game time. It survives a reload, but isn't in saved or exported worlds, like the other graphs (D147).

## D181: The balance report checks the economy against money targets (2026-12-27)

- **Decision:** `npm run balance` (D125) also compares income with server costs. Every run prints its income, cost, profit and break-even users, and an economy table checks three reference setups against targets, as the share of the income kept once the servers are paid:
  - **Well filled** (ladder stages 1 and 2): about **60%**.
  - **Well filled with no single point of failure:** about **30%**.
  - **Overloaded:** about **0%**.
  - A test fails when a change moves a setup out of range. The value to tune then is the **income per served request**; server prices keep Azure's ratios.
- **Why:** The owner asked how to ensure the balance of costs and income, and approved the proposal and its targets (I-165).
- **Settled during implementation (to review):**
  - Well filled is 80% of the users a setup can hold. The safe setup counts 80% of what it holds with one of its three apps down. Overloaded is 130%.
  - Allowed distance: 10 points of income when well filled, 25 when overloaded, where the result swings more.
  - The safe setup is two load balancers on the smallest VM, three apps, and Postgres with a replica.
  - The ladder's VMs name their size, 2 vCPU and 8 GB: they had followed the default down to 1 vCPU (D164), which put stage 1 off its target (D127).
  - Income is counted at the average traffic, and the ceiling against the requests really served, so the random traffic (D133) barely moves the result: 2 points at most across 8 seeds when well filled.
- **Since D207:** 54% and 61% kept when well filled, 30% for the safe setup, 14%, 19% and -3% when overloaded.
- **First reading:** 57% and 64% kept when well filled, 34% for the safe setup, 3%, 9% and -16% when overloaded. All within range, so no price or income changed.

## D182: Users come and go on their own (2026-12-27)

- **Decision:** a website's users change by themselves, from its requests of the last 20 s:
  - **At least 99% served:** it gains **5%** users a minute.
  - **Below:** it loses users in proportion to its failures: **25%** a minute when every request fails, 2.5% when 10% do.
  - **Loyal core:** it never loses users below **500**, a new website's start (D127), so the player is never stuck (D169).
- **Why:** The owner asked for the website users' fluctuation and approved the proposed rule and numbers (I-166), after a trial in the engine: an overloaded website settles at what its infrastructure holds instead of collapsing, and a 2-minute outage takes about 10 minutes to recover from. Losing 50% a minute was tried and felt too harsh.
- **Settled during implementation (to review):**
  - The website's card says how many users come or go a minute, and why they leave, in amber.
  - The users slider stays for now and sets the current number, which then changes on its own. Fewer than 500 can be set: failing doesn't lower them, and nothing pulls them up but growth.
  - Growth stops at 20,000 users, the slider's maximum. A website without any request neither gains nor loses users.
  - The balance report (D125, D181) and most tests keep the users fixed: they measure a steady load.
- **First reading:** the starter world, untouched, grows for about 9 minutes, fills up, then loses roughly $35 a minute until the player adds capacity.
- **Not decided yet:** whether slow answers also drive users away. The users slider became a debug tool (D183).

## D183: A graph of a website's users, and the users slider is a debug tool (2026-12-27)

- **Decision:** a website's **Metrics** tab has a graph of its **users over time**. The users slider stays, but only for **debug**: users come and go on their own (D182).
- **Why:** The owner's answer to what D182 left open: "Keep for debug, add a chart with the number of use evolution".
- **Settled during implementation (to review):**
  - The graph comes first in the tab, before latency and requests, over the same 2, 10 or 30 minutes (D146), with the users now and how many come or go.
  - It survives a reload like the other graphs (D147).
  - The slider is at the end of the card's Users section, dashed and labeled "Set users (debug)". Like the Unlearn button (D168), it shows only on the development server, not in a production build.

## D184: The Billing tab ends with a graph of the cash (2026-12-27)

- **Decision:** at the bottom of the Billing tab (D180), a **Cash** card draws the player's money over time.
- **Why:** The owner asked (2026-12-27): "Add a graph of the cash in billing at the bottom".
- **Settled during implementation (to review):**
  - One line over the same 2, 10 or 30 minutes as the other graphs, with the balance now in the card's header, red in debt.
  - Zero is always on the scale, so the line's height is the real amount; in debt, the scale goes below it.
  - Unlike the income graph, it includes the milestone bonuses: they show as steps.
  - It survives a reload with the rest of the billing history.

## D185: Developers release, the player deploys (2026-12-27)

- **Decision:** a first version of releases, for app servers only (I-168):
  - Each website's developers **release** a new version of its app about every **4 minutes**, on their own for now.
  - **Deploying** it on each app server is the player's job, with a button on the server. The server stops (1 s) and starts (5 s), and answers nothing meanwhile. A new app server comes with the latest version.
  - **Users follow the releases**, in place of D182's 5% a minute for a healthy website: **+6%** up to date, **+3%** one release behind, **0** two behind, **-3%** three or more behind, never below the loyal core. The oldest version its app servers run is the one that counts.
  - **Mixed versions kept too long are penalized:** some requests fail.
  - The app server's details show its version as a small semver.
- **Why:** The owner wants upgrades before services (I-167): deploying is the player's job, a website that releases gets more users and one that doesn't gets fewer, and leaving some servers behind must cost something. They asked for another word than "upgrade", which is for changes.
- **Settled during implementation (to review):**
  - **Words:** developers _release_, the player _deploys_: the button read "Deploy v1.3.0", then "Update" (D186).
  - **Penalty:** after **60 s** of mixed versions, a request fails 10% of the time that two requests would land on different versions: about 5% with two versions half and half, 4.4% with one server in three. That also stops the growth and halves the income. The idea is real (a page from one version calls a server on another); the numbers are picked for gameplay.
  - Only running app servers wired to the website count, for its version and for the mix.
  - Every release is a new minor version, from `v1.0.0` _(most are fixes since D199)_. The time between two varies by up to 25%, different per website.
  - A server that is down, starting or moving can't be deployed to. The new version is fetched before the stop, so there's no install time.
  - A group's card shows each member's version and its own button: no "update all" yet.
  - The website's card has a Latest release section: how many servers run it, and a warning while versions are mixed.
- **To settle:** a trial (I-168) showed that deploying one server at a time doesn't pay more than all at once, and that deploying earns less money than never deploying over 20 minutes. _(Settled by D189.)_
- **Not decided yet:** backward compatibility as an upgrade against mixed versions (owner idea), bad releases and rollback, load balancer and database versions.

## D186: "Update", from the diagram (2026-12-27)

- **Decision:** the action that puts the latest release on an app server is called **Update** in the game, not Deploy, and it can be done **from the logical view**, without opening the server's details.
- **Why:** The owner's request after trying D185.
- **Settled during implementation (to review):**
  - A small **Update** button at the bottom right of an app server that is behind; its tooltip names the version. It replaces the `↑ v1.3.0` badge. The card's button reads "Update to v1.3.0".
  - A collapsed stack has one button too, with how many servers are left ("Update (2)"): **each click updates one server**, so the others keep serving.
  - The engine's code still says release and deploy (`deployRelease`).

## D187: Stop is an action, Kill is a debug tool (2026-12-27)

- **Decision:**
  - A **Stop** button, part of the game, stops a component on purpose. **Start** brings it back.
  - **Kill** becomes a **debug** button, like the users slider (D183): only on the development server.
  - **Double-clicking a node no longer kills** or restarts it. Double-clicking a stack still expands it (D067).
  - A debug button on a website makes its next **release** available at once (D185).
- **Why:** The owner's requests (2026-12-27).
- **Settled during implementation (to review):**
  - The same goes for **VMs**: Stop is in the game, Kill is debug.
  - Something stopped is **grey, not red**, says "stopped" and has a Start button. Requests sent to it fail as they do when it's down.
  - Stop is immediate and drops the requests in progress, as a kill does (graceful since D189, once unlocked).
  - **Auto reboot** (D167) leaves a stopped VM down.
  - A stopped VM still cost money, as long as it exists (D179): changed by D188.
  - Publishing a release by hand restarts the wait for the next one.

## D188: A stopped VM costs nothing (2026-12-27)

- **Decision:** a VM the player stopped (D187) is **free** until they start it again. A crashed one still costs (D179).
- **Why:** The owner's choice (2026-12-27), against keeping it paid. It's how a cloud works when a VM is stopped and released (Azure's "deallocated"): the compute charge ends, though its disks are still billed _(unverified)_.
- **Settled during implementation (to review):**
  - Starting a stopped VM is **allowed in debt**, so stopping the wrong one is never a trap. It doesn't make room for a new VM in debt.
  - At the debt limit, the provider doesn't stop a VM that is already stopped: it costs nothing.
  - The Billing tab lists it at $0, marked "stopped".
- **To watch:** spare servers kept stopped and started when needed cost nothing. A VM takes 10 s to boot, plus its components' starts, so they don't replace a running spare in a failure.

## D189: Rollout I to III: one tech line for updates, moves and stops (2026-12-27)

- **Decision:** the three Move entries (D155, D163) become **Rollout I to III**, which apply to everything the player takes down on purpose: an update (D185), a move, a Stop, a VM's stop or resize (D187, D118).

  | Level                            | Update                                                         | Move                                                    | Stop, VM stop or resize      |
  | -------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------- | ---------------------------- |
  | **I**, from the start            | stops at once, then starts                                     | stops, installs, starts                                 | stops at once                |
  | **II, graceful stop**, 10 points | leaves the load balancer, finishes its requests, then restarts | installs first, then the same graceful stop, and starts | leaves, finishes, then stops |
  | **III, start first**, 80 points  | the new version starts beside the old one, then takes over     | the new copy starts on the new VM, then takes over      | as in II                     |

- **Why:** The owner asked (2026-12-27) for updates with less downtime as an upgrade ("remove it from the LB first then wait for pending requests then stop"), saw it was close to the move upgrades, and suggested one common line. "Maintenance" was refused since an update isn't maintenance, "Operations" was judged too broad; Rollout is Kubernetes' word for both shipping a version and restarting one. This settles draining (I-144): an early unlock, not always on.
- **Pending requests** get at most 30 s, Kubernetes' default grace period; what's left then fails. Crashes and kills are never graceful.
- **Settled during implementation (to review):**
  - While it drains, a node reads "Draining", with no countdown: it lasts as long as its requests. The load balancer's card shows it as "out".
  - It's back in the load balancer as soon as it answers, without waiting for two good health checks.
  - **What nothing can route around still fails:** a lone server's users while it restarts, users wired to a server without a load balancer, apps querying a database that stops. Apps do skip a draining Redis cache or Elasticsearch node.
  - A VM's components drain together and still serve each other, so an app can finish with a database on the same VM.
  - Rollout III falls back to II for an update when the VM doesn't have the memory for both versions, so buying it never blocks updates.
  - A Stop asked during an update or a move replaces it.
  - Saves that had Move II or III get Rollout II or III.
  - The planned **Drain** entry under Load balancer is removed from the tree: Rollout II does it.
- **Measured** (2 seeds, 20 minutes, 3 app servers behind a load balancer, from 2,000 users and $1,000):

  | Updates                          | Users at the end | Money at the end |
  | -------------------------------- | ---------------- | ---------------- |
  | Never                            | 2,093            | about $2,500     |
  | Rollout I, one server at a time  | about 4,630      | about $1,930     |
  | Rollout I, all at once           | about 4,730      | about $2,100     |
  | Rollout II, one server at a time | about 5,370      | about $4,210     |
  | Rollout II, all at once          | about 4,780      | about $2,110     |
  | Rollout III, one at a time       | about 5,810      | about $4,700     |
  | Rollout III, all at once         | about 5,900      | about $4,790     |

  Updating now pays from Rollout II, if done one server at a time, which settles D185's open point. Before it, never updating still earns more money.

## D190: Action buttons in the infrastructure view (2026-12-27)

- **Decision:** the infrastructure view has action buttons too, like the logical view (D186), without opening a card. The debug button that publishes a release (D187) is also on the website's node, not only in its card.
- **Why:** The owner's request (2026-12-27), who couldn't find the debug button.
- **Settled during implementation (to review):**
  - On a component's chip: **Update** when it's behind, **Restart** when it crashed, **Start** when it was stopped.
  - On a VM's box: **Stop**, shown only when pointing at the box. Start and Reboot were already there, over a VM that is down.
  - The debug button reads "Release", dashed, on the development server only.

## D191: Progress bars on components in the infrastructure view (2026-12-27)

- **Decision:** in the infrastructure view, a component that is draining, stopping, installing or starting shows the same filling bar and countdown as in the logical view (D095, D157), small, on its row, in place of a word.
- **Why:** The owner's request (2026-12-27), after pressing D190's buttons.
- **Settled during implementation (to review):** during a move that keeps the old copy serving, the bar is on the new VM's ghost row; the old row says where it goes ("→ app-2"). While the old copy then drains and stops, the bar is on the old row and the ghost stays, reading "installed".

## D192: A setting for the debug actions (2026-12-27)

- **Decision:** the Settings menu has **Debug actions**, On or Off. Off hides all of them: Kill, Release, Set users and Unlearn.
- **Why:** The owner's request (2026-12-27).
- **Settled during implementation (to review):** on by default, kept per browser like the other display settings (D078), and not part of a save. Production builds still have no debug actions, nor the setting.

## D193: Groups are unlocked in the tech tree (2026-12-27)

- **Decision:** grouping in the logical view (D063 to D075, D096) needs a new upgrade, **Groups**. It costs **5 tech points** and starts its own branch from the center, so it's within reach from the start.
- **Why:** The owner's request and choices (2026-12-27). Its own branch leaves room for later upgrades that act on many components at once; 5 points, like Virtual Machine II, makes it an early pick, as grouping adds comfort and not capacity.
- **Settled during implementation (to review):**
  - Until it's unlocked, dropping a component on an identical one, or the Group button (Ctrl+G), is refused with "Unlock Groups in the Tech tab first". Components that can't be grouped anyway still say why.
  - Groups a save already has keep working: expand, rename, wire, leave, ungroup. Only forming one, joining one or merging two needs the upgrade.
  - A node linked into a cluster from a group's diamond still joins that group (D096), as the group's wires must keep meaning "the whole group".

## D194: + and − on a group of app servers (2026-12-27)

- **Decision:** a group of app servers has a **+** and a **−** button, step 1 of I-170.
  - **+** asks for the VM with the host picker (D035) and adds an app server with the group's website and wires. It runs **the version the group runs**, not the latest.
  - **−** removes one member, named in the button's tooltip: one that's down first, then one sharing its VM with another member, then the newest. From Rollout II it finishes its requests first (D189). Its VM stays, and stays billed.
  - **A group shrunk with − keeps its last member** and stays a group, so it can grow again. This amends D070, which still holds for a member dragged out or deleted.
- **Why:** The owner's request (2026-12-27): adding or removing a replica should be easy. The owner approved the details as proposed. Adding capacity isn't a release: a newer version would quietly start failing mixed requests (D185). App servers only at first (every kind since D196), as a new database replica has data to copy and a primary can't simply be removed.
- **Settled during implementation (to review):**
  - The buttons sit around the count, "− ×3 +": on the stack _(moved by D195)_, on the expanded frame, and in the group's card.
  - Load balancers send a new replica nothing until it has started, like a real target group's "initial" state, so adding one fails no requests. An app server added and wired by hand still gets requests before the checks take it out.
  - The version the group runs is the one most members run, and the newer one on a tie.
  - A new member goes under the others, or above or beside them when something else is there.
  - Adding needs the Groups upgrade (D193), removing doesn't. A replica still installing counts as down, so − right after + takes the new one back.

## D195: A bigger card for a collapsed group (2026-12-27)

- **Decision:** a collapsed group's stack (D066) is bigger than a component's card, so its content fits. Under the name, a line shows the members' summed requests per second, with the Update button (D186) at its right; under it, the health dots on the left and the − and + buttons (D194) at the bottom right, around the count in words ("3 replicas"), without a border. The ×N badge no longer sits on the corner.
- **Why:** The owner's request (2026-12-27): see all the info.
- **Settled during implementation (to review):** 240 × 92 px instead of 176 × 64. Groups of other kinds have the same card _(with the buttons too since D196)_.

## D196: + and − on every group (2026-12-27)

- **Decision:** every group has the "− 3 replicas +" control (D194, D195), without a border: load balancers, Redis, Postgres, MySQL and Elasticsearch too. This amends D194, which kept it to app servers.
- **Why:** The owner's request (2026-12-27).
- **Settled during implementation (to review):**
  - **Postgres, MySQL:** + adds a replica that copies the primary, as linking does (D031), so the primary must be running. The copy is instant, as with linking. − never removes the primary: promote another one first.
  - **Elasticsearch:** + adds a node that joins the cluster once it runs. − never removes the elected master, nor a node holding the only copy of an index.
  - **Load balancers:** a new one enters the websites' DNS records once it answers. From Rollout II (D189), a removed one leaves the records first and keeps serving until the last cached record expires (D041), so its removal takes up to the TTL and fails nothing. Without Rollout II it goes at once, and users with the old record fail until then. The same goes for app servers wired straight to a website.
  - **Redis:** apps only use the first Redis they're wired to, so the others are spares that serve nothing for now. − keeps the one in use.
  - The count keeps its roles where a cluster has them (`1 primary + 2 replicas`, `3 nodes`). A cluster group shows up to 4 health dots, then "5/5 up", to leave room for it.

## D197: A deleted wire stays dashed until its last response is back (2026-12-28)

- **Decision:** deleting a wire stops new requests at once, but requests already sent over it finish, and their responses come back the same way. Until the last one is back, the wire stays as a faded dashed line, like a deleted DNS record's (D041).
- **Why:** The owner's request (2026-12-28): responses were travelling where there was no line any more.
- **Settled during implementation (to review):**
  - Requests that were on the wire itself when it was deleted now finish too. They used to vanish, counted neither as served nor as failed.
  - The line has no label (the owner removed "finishing", 2026-12-28). It can't be clicked or deleted; wiring the two again makes it a normal wire.
  - A website's wire keeps its "cached" countdown first, then stays without a label for the last responses.
  - Deleting a component still removes its lines at once.

## D198: Continuous deployment, updates that deploy themselves (2026-12-28)

- **Decision:** a tech upgrade, **Continuous deployment** (25 points, after Rollout II), lets a website update its app servers on its own when its developers release (I-171).
  - **One server at a time**, the way the Rollout level says (D189). The next one starts once the last one answers again.
  - **A switch per website**, off by default, on its card. The Update button stays.
  - **It pauses** while one of its app servers is in trouble, and the card says which one and why.
  - The card **warns** when an update still loses requests: a single app server, without Rollout III.
  - **App servers only:** databases stay manual.
  - **Its name** is written in full, not "CD" (the owner's choice, 2026-12-28).
- **Why:** The owner's idea (2026-12-28). Clicking Update every few minutes for each website gets repetitive as the player grows, so automating it is a reward. Rollout II comes first because hard stops would lose requests at every release.
- **Settled during implementation (to review):**
  - Trouble means down, out of memory, or failing a load balancer's health checks. One the player stopped is skipped instead, and updated once started again.
  - The server with the oldest version goes first. Only app servers wired to the website count, as for its version (D185).
  - The warning also shows when an app server has no load balancer in front, since its users fail while it restarts.
  - Taking the upgrade back (debug, D168) stops the updates; the switch is remembered.
- **Measured** (one seed, 2 vCPU VMs): about 10 s per server on Rollout II, 5 s on Rollout III. From about 7 servers on Rollout II, versions stay mixed past the 60 s grace (D185), so a few requests fail near the end.

## D199: Most releases are fixes (2026-12-28)

- **Decision:** most of a website's releases are fixes, a new patch version (`v1.2.0` → `v1.2.1`); only some bring features, a new minor version (`v1.3.0`). This amends D185, where every release was a minor version.
- **Why:** The owner's request (2026-12-28).
- **Settled during implementation (to review):** 1 release in 5 on average brings features, different per website. Only the version number changes: a fix counts like any release for the users' growth. Versions shown in an existing save change with it.

## D200: Random and New in the VM picker (2026-12-28)

- **Decision:** in the picker that asks which VM a component runs on (D035), "Auto" is now called **Random**, and "New VM" becomes **New**, "A new VM", which then asks for the VM's size. Both are buttons with an icon at the top; the VMs are listed below them. This amends D036 ("New VM" last) and D050 (the name).
- **Why:** The owner's request (2026-12-28): they must not read as VMs named "auto" or "new". The owner picked the two buttons among four looks.
- **Settled during implementation (to review):**
  - The size step shows the same cards as resizing a VM (D121), with costs, locked sizes greyed. A click on a size creates the VM and places the component. Back or Escape returns to the picker.
  - Random still creates a VM of the smallest size when none is running; its button then says "A new VM".
  - Arrow keys move between the buttons, the VMs and the sizes. In debt, the reason New is refused shows under the buttons.
  - The same picker opens for a group's + (D194). The infrastructure view's New VM tile is unchanged: it creates the smallest size at once.

## D201: A new VM is provisioned, then boots (2026-12-28)

- **Decision:** a VM the player creates is no longer up at once. It is **provisioned for 5 s**, then **boots for 10 s** like a rebooted one (D116); only then do its components install (D156) and start.
- **Why:** The owner's requests (2026-12-28). A real cloud allocates the machine and its disk before it boots, so a new VM takes longer than a reboot, and adding capacity has to be planned a little ahead.
- **Settled during implementation (to review):**
  - One bar over the whole wait (D157): a component on a new VM reads "Provisioning", "Booting", "Installing", then "Starting", its countdown running to when it answers. The VM shows its own bar in the infrastructure view.
  - While provisioned, a VM can be resized without starting over, but not stopped or killed: it doesn't exist yet. It uses no CPU or memory.
  - A VM costs its price from its creation. Real clouds only bill once it boots or runs; the difference is under $1 for the smallest size.
  - A new VM isn't shown in red in the infrastructure view: nothing failed. The same now goes for a VM rebooting for a resize; one rebooting after a crash stays red until it's up.
  - Random (D050, D200) still prefers running VMs. When none runs, it uses one that is on its way up rather than creating another.
  - A new game's VMs, and those of an existing save, are already up.

## D202: A Promote button on the replica, and a promotion that takes 2 s (2026-12-28)

- **Decision:** when a SQL cluster has no running primary, its running replicas show a **Promote** button on the diagram, without opening their card. Promoting is **faster than bringing the primary back**.
- **Why:** The owner's request (2026-12-28). A failover is something to do quickly, and being faster than a repair is what makes a replica worth paying for.
- **Settled during implementation (to review):**
  - A promotion takes **2 s** ("Promoting"), where it was instant (D031). Restarting a dead primary takes 5 s, rebooting its VM 15 s in all. The replica serves reads meanwhile; writes fail until it's done.
  - MySQL works the same way. Both views have the button, and a collapsed cluster has one that promotes its first running replica.
  - With a healthy primary, Promote stays in the card only: a switchover, where the old primary takes writes until the replica takes over.
  - One promotion at a time per cluster. A replica that dies meanwhile isn't promoted.
  - Nothing is lost yet: in reality, an async replica misses the last writes (I-127).

## D203: Software updates, and crashes for those who skip them (2026-12-28)

- **Decision:** databases, Redis, Elasticsearch and load balancers get updates too (I-173).
  - Each software has a new version about every **10 minutes**, for all its servers at once.
  - An update brings **bug fixes only**: no speed bonus.
  - A component left behind **crashes, more often the further behind it is**: never one version behind, about every **10 minutes** two behind, about every **5** from three. It stays down until the player restarts it.
- **Why:** The owner asked for updates on the other components, less often than the apps' (D185), and chose crashes as the cost of skipping them. App updates bring growth, software updates bring safety. Real minor releases only bring fixes too (research/postgres.md).
- **Settled during implementation (to review):**
  - Releases of a software only come out while the player runs it. The time between two varies by up to 25%.
  - The Update button and the stop and start are the apps' (D186, D189). Rollout III starts a new load balancer beside the old one, but not a database, Redis or Elasticsearch: two processes can't share the same data. Those finish their requests, then restart.
  - On a stack, the SQL primary and the Elasticsearch master are updated last, as the real software asks. Nothing enforces the order elsewhere.
  - Versions look real: Postgres v17.x, MySQL v8.4.x, Redis v7.4.x, Elasticsearch v8.15.x, load balancer v3.0.x (HAProxy's).
  - The card has a Version section that says what an old version risks. A new component or replica comes with the latest version. A crashed one restarts on its old version, then can be updated.
  - A debug button in the card publishes the next version.
- **Not decided yet:** security breaches, automatic updates for these, a penalty for the wrong order, major versions.

## D204: VMs fail on their own (2026-12-28)

- **Decision:** every running VM can fail at random (I-174).
  - **About once an hour** of game time per VM, whatever its size or load, so a bigger fleet sees failures more often.
  - Everything on it stops, as with Kill. It stays down until the player reboots it, or Auto reboot does (D167). Nothing on its disk is lost.
  - Failures begin **the first time the player runs 3 VMs**, and stay on from then. A beginner's only server is safe.
  - **No limit on how many are down at once** (the owner's choice, over one at a time): each VM fails on its own, so a primary and its replica can be lost together.
  - The VM shows **"failed"** instead of "down", so the player knows they didn't cause it.
- **Why:** the owner approved the proposal (2026-12-28). A player who kept everything updated and well sized never had a surprise, so replicas, Promote and Auto reboot had little to protect against. At about 20 s down each time, a VM is up 99.4% of the time, close to what clouds promise for a single one ([research/vm-recovery.md](research/vm-recovery.md)).
- **Settled during implementation (to review):**
  - A failed VM still costs money while it's down: the player hasn't stopped it (D188).
  - A world saved before this starts counting at its first moment with 3 running VMs. Clearing the world starts over.
  - The balance report runs without failures, so its targets stay stable.
- **Not decided yet:** tech points for repairing one (D174), dead hosts that take longer to come back, whole zones failing.

## D205: The game opens on a centered main menu, over a live game (2026-12-28)

- **Decision:** the first screen is a main menu (I-175).
  - **Layout:** the title and the buttons are **centered**, over the actual game running dimmed behind them.
  - **Entries:** Continue (the last game played), New game, Load game.
  - **Each game has its own save.** New game asks for a name and creates a separate game with its own automatic save; Load game lists them all. This amends D028, where all worlds shared one autosave.
  - **A new game starts with one small website:** 500 users, its app server and its database already wired, together on one VM of the smallest size.
  - **Behind the menu**, the real engine runs a late-game world and the view alternates between the **whole logical view and the whole infrastructure view**, drifting slowly, with failures and repairs happening by themselves. No close-ups for now.
- **Why:** the owner's idea, after Factorio's menu: players see what the game looks like in the mid and late game. They picked the centered layout over a left column and a menu drawn as a diagram, and two views over four scripted scenes, which can be added later.
- **Settled during implementation (to review):**
  - A **Settings** entry opens the Display page, with a new option to turn the game behind the menu off. Load game and Continue only show once there is a game.
  - **Reloading the page** goes straight back to the game this tab was playing (D028, D140). The menu shows on a new visit, or from Settings → Main menu, which saves first.
  - The world played before this change is listed as a game, named after its first website, and stays stored where it was.
  - Deleting a game asks for a second click. Names can't be changed yet.
  - The graphs' history (D147) is kept only for the last game played, since it is large and the browser's storage is small.
  - Opening another game forgets the pan, zoom and tab of the previous one. Each new game draws its own website name.
  - The world behind the menu is the starter's three websites on 4 vCPU VMs, every database with a replica elsewhere, everything unlocked. Every 12 s a VM goes down or a website releases a version; a scripted player promotes replicas and restarts what's down, and Auto reboot and Continuous deployment do the rest. The view changes every 18 s.
  - It stands still for players who ask their system for less motion.
  - Reset and Clear still load the three-website world and the empty one, inside the current game.

## D206: Out of money with every VM stopped, the game is over (2026-12-28)

- **Decision:** at the debt limit (−$1,000) with all VMs stopped, the game is over. An overlay says so, with a joke and a button back to the main menu. This changes D170 (no game over) and D179.
- **The jokes**, one at random each time, chosen by the owner from a longer list:
  - "The cloud provider is going to repossess your house."
  - "The postmortem is blameless, but we all know it was you."
  - "Your children will have to work for the cloud provider to pay off your debt."
  - "Root cause analysis: you."
- **Why:** the owner: "When you are at -1000$ and all VM are stopped it's game over."
- **Settled during implementation (to review):**
  - The provider now **stops the last VM too**, even of the smallest size, 10 s after the one before, when the income doesn't cover its cost. D179 spared it, so the game could never have ended. A last VM that pays for itself is never stopped, so climbing out stays possible.
  - The notice in the top bar warns that it's the last VM.
  - A VM that is down but not stopped, such as a crashed one, still counts as running, so the game isn't over yet. With no VM left at all, it is.
  - The game stands still behind the overlay. It stays in Load game and opens on the overlay again; deleting it is up to the player.

## D207: Availability counts the last 5 minutes, and the ×1.5 income is gone (2026-12-28)

- **Decision:** a website's availability, which multiplies its income (D172, D179), is measured over its **last 5 minutes** instead of 2, and the **×1.5 tier is removed**. What's left: ×0.5 under 99%, ×1 from 99%, ×1.25 from 99.9%.
- **Why:** the owner found the multiplier too harsh.
- **Side effect:** a short failure weighs less in 5 minutes than in 2, but it also counts for 5 minutes. At steady traffic, a full outage of up to 3 s keeps the site at 99%, against 1.2 s before.
- **Settled during implementation (to review):**
  - Income per request goes up, from $40 to **$45 a minute per 1,000 users**. Without the ×1.5, ladder stage 1 kept about 48% of its income, under D181's 50% minimum, and D181 names this value as the one to tune. A website at 99.99% earns 6% less than before, one from 99.9% to 99.99% 12.5% more, and so does any other.
  - Request and latency histories keep one point a second for 5 minutes instead of 2, so failures are counted exactly.

## D208: A VM box's bars change every 5 seconds, to the highest value (2026-12-28)

- **Decision:** in the infrastructure view, the CPU and memory bars of a VM box (D103) refresh less often and show the **highest** value since the last refresh.
- **Why:** the owner: they "change too frequently. Can we limit the refresh and keep the highest".
- **Settled during implementation (to review):**
  - Every **5 s** of game time, all boxes together. The box's amber and red follow the bars, so they can come up to 5 s late, but a short spike stays visible.
  - The bars stay live while a VM boots or stops, and until its first 5 s at a new size are over.
  - The VM's card stays live: it's where the exact numbers and the graphs are.

## D209: The game is hosted on GitHub Pages, deployed by hand (2026-12-28)

- **Decision:** the game is served as static files by **GitHub Pages** (I-083). A deploy only happens when the owner starts it from the repo's Actions tab. The checks (`npm run check`) must pass first.
- **Why:** the owner asked for GitHub Pages, and picked manual deploys. The game needs no backend, and pushes to `main` stay separate from what players get.
- **Alternatives:** deploying on every push to `main`.
- **Side effect:** saves are kept per address, so games played on localhost don't show up on the hosted version. Exporting a save to a file moves it (D028).

## D210: The game is licensed under AGPL-3.0 (2026-12-28)

- **Decision:** the project is licensed under the **GNU Affero General Public License, version 3**. The text is in `LICENSE`.
- **Why:** anyone can play, read, modify and share the game, but whoever distributes or hosts a modified version must share its source under the same license. The owner keeps the copyright, so other terms stay possible for future versions.
- **Alternatives:** MIT (allows closed forks), no license (all rights reserved), PolyForm Noncommercial (not open source).
- **Side effect:** versions already released under AGPL stay available under it. Relicensing code from outside contributors needs their agreement, so a contributor license agreement is worth settling before merging significant contributions.
- **Settled during implementation (to review):** marked as version 3 only (`AGPL-3.0-only`), not "or any later version".

## D211: "How to play" is split into pages (2026-12-28)

- **Decision:** the "How to play" card (D017) shows one page at a time, with **Previous** and **Next** buttons. Related things are grouped on a page, and the core principles come first, so a new player understands how the game works.
- **Why:** the owner found the single list too long.
- **Settled during implementation (to review):**
  - Six pages, in this order: How the game works, Build, Money and upgrades, When something fails, Replicas and groups, Updates.
  - The card keeps the height of its longest page, so the buttons don't move. A page count ("1 / 6") sits between them.
  - A reload starts again at the first page.

## D212: On a phone, the views open fitted to the screen (2026-12-28)

- **Decision:** on a phone, the Logical and Infrastructure diagrams and the tech tree open zoomed out to show everything, instead of too close.
- **Why:** the owner found the game too zoomed in by default on mobile, and asked that it at least try to fit the screen.
- **Settled during implementation (to review):**
  - A phone is a screen at most 640 px wide or 500 px high. Bigger screens don't change.
  - The page itself was wider than the screen (590 px on a 375 px phone), so the top bar and the tabs are more compact there, without tab icons when upright. On its side, the palette tiles are shorter.
  - A small diagram isn't magnified past full size.
  - Pan and zoom are still kept (D141), but turning the phone fits the view again.
  - The tech tree's Center button shows the whole tree on a phone.
- **Not covered:** the rest of mobile support (I-176, I-177).
