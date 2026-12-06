# Renderer comparison (throwaway prototype)

Two renderers for the same scenario, so the owner can choose (D009). **Not production code.** The tooling choices here (npm, Vite, plain Canvas2D) are for the prototype only and aren't project decisions.

## Run

```bash
cd prototypes/renderer-comparison
npm install
npm run dev
```

Then open the printed URL. The home page links to both versions.

## The two versions

| | A. React Flow + overlay | B. Custom 2D canvas |
|---|---|---|
| Nodes and edges | React Flow (DOM nodes, SVG edges) | Drawn on one `<canvas>` |
| Packets | A transparent canvas on top of React Flow | Same canvas |
| Editing (drag, wire, zoom, pan) | Built into React Flow | Hand-written (~150 lines) |
| Node content | React components (easy to add any UI inside) | Text drawn by hand. Hidden when zoomed far out |
| UI panel | React (shared) | React (shared) |

Both use the same mini-simulation in `src/shared/sim.ts`.

## The shared mini-simulation (not the real engine)

- Packets are a **visual sample** of traffic (D008). Blue = read, orange = write, a green ring = served, a red ✖ = failed.
- **LB health checks** run every 1s. A backend is marked unhealthy after 3 failed checks. When you kill a server, you see packets keep going to it and fail for about 3s, then the LB stops sending to it (dashed border).
- **Postgres failover:** when the primary dies, writes fail during a 5s election timeout, then the replica is promoted. A revived old primary rejoins as a replica.
- **Redis:** reads go to the cache first. 80% are hits; on a miss, the packet goes back to the app server and then to Postgres.

## What to try

1. Click **Kill a server** and watch the health-check detection delay.
2. Click **Kill DB primary** and watch the failed writes and the promotion countdown.
3. **Add** components and wire them. Only valid connections are allowed.
4. Stress: set **App servers** to 200 and **Rebuild**, then push **Packet rate** to 400/s. Compare FPS, zooming and panning.
5. Compare how it *feels*: dragging, zooming, readability, and how the nodes look.
