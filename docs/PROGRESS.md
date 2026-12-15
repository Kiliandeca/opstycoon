# Progress

A snapshot of where the project stands and what's planned next. Keep "Current state" and "Next steps" short and current. Notable milestones go in the log at the bottom.

## Current state

- **First playable iteration** (D014): a free sandbox at the repo root (`npm run dev`).
  - Components: Website (random domain name, users that generate requests, D019, DNS records cached by resolver groups with a TTL slider, a ghost path for deleted records, and a DNS provider outage button, D040 to D045), Load balancer (layer 7 with Host routing, or layer 4; either can front other LBs, D047, D048), App server (one per website, D021), Redis, Postgres and MySQL (clusters by replication links, manual promote, D031, D051; apps read and write on the primary, replicas are standbys, D046). Each website's app needs Postgres or MySQL, and Redis as a cache, a data store or not at all, drawn at random (D051).
  - Behaviors: LB health checks (detection delay), manual Postgres failover (Promote), Redis cache hits and misses.
  - VMs (D033 to D039): every component but a website runs on a VM, and killing a VM takes down everything on it. A logical view (build and wire, host picker on drop) and an infrastructure view (VM boxes, drag components between them, create/rename/kill/repair/delete VMs).
  - Groups (D063 to D075): identical app servers, load balancers or Redis nodes grouped into a stack (drag one onto another, or select and Group/Ctrl+G); a wire to the stack goes to every member; expand in place, ungroup, rename.
  - Player actions: drag components from the bottom tile bar (D015), wire them (invalid wires refused), move, delete, kill or repair nodes (Repair button on broken nodes, D018), inspect a node in a popup card (D018) that can be moved and pinned (D061), see a wire's req/s when clicking it (D062), set each website's users, game speed (pause/1×/2×/4×), reset or clear the world.
- Quality: TypeScript strict, ESLint (with architecture rules), Prettier, 149 Vitest tests. `npm run check` passes and the production build works.
- Stack and engine decisions: D010 to D013. Code structure: `docs/ARCHITECTURE.md`.
- Everything not in a design doc is still a proposal in `docs/IDEAS.md`.
- Research notes on the real software (Postgres, Redis, load balancers, DNS) are in `docs/research/` (D030).

## To review (interface choices made during implementation)

These weren't explicitly decided by the owner. Keep or change them:

1. ~~Inspector panel on the right~~ → decided by the owner: a popup card just right of the clicked node, and a Repair button inside broken nodes (D018).
2. **Double-click** a node to kill or repair it (quick shortcut).
3. ~~Palette on the left~~ → decided by the owner: floating tiles at the bottom, drag and drop (D015).
4. **Delete/Backspace** removes the selected node or wire.
5. A **Clear** button empties the world, and **Reset** reloads the starter topology.
6. The **status bar** shows served/failed per second, availability %, and an alert per Postgres cluster without a primary.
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

## Next steps

1. The owner plays the first iteration and reviews the list above.
2. Decide what the next MVP step contains (for example Elasticsearch, capacity and latency, or incidents). One topic at a time.
3. The owner tries the VM version (D033 to D039) and reviews the "settled during implementation" list in D039. Still open in I-118: VM events, sizes and capacity, Kubernetes.
4. Data per website is implemented (D052 to D060); the owner reviews the "settled during implementation" notes in D052, D055, D058 and D060. Redis as a data store is still open in I-125; data loss, lost writes and migration are proposals (I-126 to I-128)., then implement. Data loss, lost writes and migration follow (I-126 to I-128).
5. Groups in the logical view (I-129): a group is a view only (D063) and holds identical members only (D064); wiring a group wires every member (D065); a collapsed group is a stack of offset cards (D066) that expands in place (D067), created by dragging onto an identical node or selecting and grouping (D068); an unwired node joins by adopting the group's wires (D069); Ungroup and dragging out (D070); an editable name (D071); not shown in the infrastructure view (D072); any kind but websites and SQL nodes (D073); no nesting (D074); expanded state saved (D075). **Implemented**; the owner reviews the "settled during implementation" list in D063. SQL clusters as groups come later (I-129).
6. Keep reviewing `IDEAS.md` as needed.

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
