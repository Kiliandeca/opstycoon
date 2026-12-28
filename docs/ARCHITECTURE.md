# Technical Architecture

Approved choices and the structure of the code as implemented. Proposals are in [IDEAS.md](IDEAS.md).

## Stack

| Concern      | Choice                                                    | Decision                                   |
| ------------ | --------------------------------------------------------- | ------------------------------------------ |
| Platform     | Browser game                                              | [D001](DECISIONS.md)                       |
| Language     | TypeScript (strict)                                       | [D001](DECISIONS.md), [D011](DECISIONS.md) |
| UI           | React 18                                                  | [D001](DECISIONS.md)                       |
| Diagram      | React Flow (`@xyflow/react`) + a canvas layer for packets | [D010](DECISIONS.md)                       |
| Engine ↔ UI | `useSyncExternalStore`, no state library                  | [D013](DECISIONS.md)                       |
| Tooling      | Vite, Vitest, ESLint, Prettier, npm                       | [D011](DECISIONS.md)                       |
| Hosting      | GitHub Pages, static files only, deployed by hand         | [D209](DECISIONS.md)                       |
| Styling      | CSS Modules + design tokens in `src/ui/theme.css`         | (implementation choice)                    |

## Layout

```
src/
├── main.tsx                  # Entry point
├── sim/                      # Simulation engine: pure TS, deterministic, no React (D012)
│   ├── index.ts              # Public API: the UI imports from here only
│   ├── simulation.ts         # Simulation class: state owner, fixed ticks, commands, subscriptions
│   ├── tick.ts               # One fixed step: runs the systems in a fixed order
│   ├── commands.ts           # Every player action as a Command
│   ├── topology.ts           # Nodes and wires: create, connect, remove, wiring rules
│   ├── selectors.ts          # Read-only derived values (cluster status, availability...)
│   ├── config.ts             # Tunable constants (health check timings, hop time...)
│   ├── clusters.ts           # Postgres clusters and their derived replication lines (D031)
│   ├── databases.ts          # Logical databases per website, app traits, data growth (D052 to D060)
│   ├── vms.ts                # VMs: create, kill/repair, move components, isRunning (D033 to D039)
│   ├── groups.ts             # Groups of the logical view: rules, group-aware wiring (D063 to D075)
│   ├── groupMembership.ts    # Group lookups shared with topology (no import cycle)
│   ├── names.ts              # Random website domain names (D019)
│   ├── save.ts               # Save format: versioned JSON of the whole world (D028)
│   ├── historySave.ts        # The graphs' history, stored beside the autosave (D147)
│   ├── balance.ts            # Balance report: reference infrastructures across user counts (D125), and the economy check (D181)
│   ├── types.ts / state.ts / rng.ts / changes.ts
│   ├── components/           # One file per component type + registry
│   ├── systems/              # Behaviors over time: traffic, waiting lines, health checks, metrics
│   └── scenarios/            # Starting topologies, a new game's and the menu's (D205), and the scaling ladder's stages (ladder.ts, D126)
└── ui/
    ├── App.tsx               # Layout
    ├── simulation/           # Provider, game loop and hooks connecting React to the engine
    ├── diagram/              # The ONLY place that imports React Flow (D010): logical view (DiagramView), infrastructure view (InfraView, D033); groupLayout.ts places stacks and frames (D066, D067)
    ├── menu/                 # Main menu (D205): its live background, the scripted player, opening and creating games
    ├── panels/               # Control bar, palette, inspector, VM card, host picker, frame rate counter
    ├── presenters/           # Pure functions turning sim state into display text and colors
    └── saves.ts              # One autosave per game, graph history and named saves in localStorage (D028, D147, D205)
scripts/
└── balance.ts                # `npm run balance`: prints the balance report as Markdown (D125)
```

## Rules (enforced by ESLint where possible)

- `src/sim` must not import React, React Flow or UI code, and must not use `Math.random`, `Date.now` or browser globals.
- Only `src/ui/diagram` may import `@xyflow/react`.
- The UI never mutates simulation state. It dispatches **commands** (`simulation.dispatch(...)`).
- **Adding a component type:** create `src/sim/components/<name>.ts` implementing `ComponentDefinition`, add it to `components/registry.ts` and to `ComponentType` in `types.ts`, then give it a tag and color in `ui/presenters/componentStyle.ts`.

## Data flow

```
 Palette / Inspector / Diagram ──commands──►  Simulation  ◄── GameLoop (requestAnimationFrame, × speed)
          ▲                                       │
          └── re-render on `revision` change ◄────┤
 PacketLayer (canvas) ◄── reads packets every frame ┘
```

- `revision` is bumped only on visible changes (topology, health, roles, metrics once per second), so React doesn't re-render at 60 Hz.
- Each node has its own `rev`, so the diagram only re-renders the nodes that changed.

## Deployment (D209)

The game is served by GitHub Pages at https://kiliandeca.github.io/opstycoon/. To deploy, open the repo's **Actions** tab, pick **Deploy to GitHub Pages** and click **Run workflow**. `.github/workflows/deploy.yml` runs `npm run check`, builds, and publishes `dist/`. Pushing to `main` deploys nothing.

The repo's **Settings → Pages → Source** must be set to **GitHub Actions**.

## Rendering boundary (D010)

If React Flow becomes a limit, replace only `src/ui/diagram/`. The fallback is shown in `prototypes/renderer-comparison/` (version B).
