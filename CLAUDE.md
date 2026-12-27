# CLAUDE.md: instructions for LLM sessions

This project is built mostly with LLM coding sessions, often several in parallel or one after another. The design, decisions and ideas are bigger than any single conversation, so they live in markdown in `docs/`. That shared knowledge base is what keeps all sessions consistent with each other.

## The human decides the experience

**The LLM proposes. The human (the project owner) decides.** The game's design and player experience are shaped by a human, step by step. Do not let them be invented wholesale by an LLM.

- **Never** write a design or technical choice into the design docs or `DECISIONS.md` unless the owner explicitly approved it in the conversation.
- New ideas, suggestions and "obvious defaults" go in `docs/IDEAS.md` with status **Proposed**. Good ideas are welcome there.
- When the owner approves an idea:
  1. Move it into the relevant design doc.
  2. Add a `DECISIONS.md` entry that records what was approved and why.
  3. Mark it **Accepted (D###)** in `IDEAS.md`.
- When the owner rejects an idea, mark it **Rejected**, with the reason, in `IDEAS.md`. Don't delete it, so it isn't proposed again.
- Go one topic at a time. Don't batch many decisions into one approval request.
- When implementing, if you hit a choice that the docs don't settle and that affects the design or player experience, stop and ask. Don't pick silently. Purely internal implementation details (variable names, small refactors) don't need approval.

## Where the knowledge lives

| Doc                    | Content                                                      |
| ---------------------- | ------------------------------------------------------------ |
| `docs/VISION.md`       | The game idea and the approved high-level choices            |
| `docs/GAME_DESIGN.md`  | Approved gameplay design                                     |
| `docs/COMPONENTS.md`   | Approved component list and behaviors                        |
| `docs/SIMULATION.md`   | Approved simulation model                                    |
| `docs/ARCHITECTURE.md` | Approved tech stack and structure                            |
| `docs/DECISIONS.md`    | Every approved decision, with the reason                     |
| `docs/IDEAS.md`        | Proposals that are not approved yet (the backlog to discuss) |
| `docs/ROADMAP.md`      | Approved milestones                                          |
| `docs/PROGRESS.md`     | Current state and the planned next steps                     |
| `docs/research/`       | Facts about the real software each component imitates (D030) |

Everything outside `IDEAS.md` and `docs/research/` is approved (`docs/research/` holds facts, not decisions). Treat the approved docs as binding, and don't reopen it unless the owner asks.

## Keeping the docs alive

When work changes the project, write it down in the same change: decisions in `DECISIONS.md`, new proposals in `IDEAS.md`, state and next steps in `PROGRESS.md`. Ideas and design discussed only in chat are useful to the next session only once they're written into these docs.

## Working rules

- **Docs are the source of truth for design. Code is the source of truth for implementation.** When they disagree, fix one of them in the same change.
- **Realism is a feature.** When modeling a real system (Redis, Postgres, Elasticsearch...), match its actual behavior and terminology. The owner is a DevOps engineer and will notice.
- **Research once, write it down.** Before modeling or changing a component that imitates real software, read its file in `docs/research/`. When you research something new about it, add the findings there with source links, and mark numbers you couldn't verify as _(unverified)_. Gameplay ideas still go in `IDEAS.md`.

## Commands

```bash
npm install          # install dependencies
npm run dev          # start the game (http://localhost:5173)
npm run check        # typecheck + lint + format check + tests: run before finishing any change
npm test             # tests only
npm run format       # auto-format
npm run build        # production build
npm run balance      # balance report: reference infrastructures across user counts (D125), and income against server costs (D181)
```

## Commits

Always use [Conventional Commits](https://www.conventionalcommits.org/): `<type>(<optional scope>): <summary>`, for example `feat(sim): add Redis eviction` or `fix(ui): redraw ports above flow lines`.

- Pick the type that matches the change: `feat` (new behavior), `fix` (bug fix), `docs` (docs only), `refactor` (no behavior change), `perf`, `test`, `style` (formatting only), `build` (dependencies, build tooling), `ci`, `chore` (other maintenance).
- Scope is optional. When the change sits in one area, use it: `sim`, `ui`, `diagram`, `docs`, `research`, or a component name.
- Summary: imperative mood, lowercase, no trailing period.
- Mark a breaking change with `!` after the type or scope (for example `feat(sim)!: ...`), and add a `BREAKING CHANGE:` footer.

## Code rules

See `docs/ARCHITECTURE.md`. In short:

- `src/sim` is pure, deterministic TypeScript: no React, no `Math.random`, no `Date.now` (ESLint enforces it).
- Only `src/ui/diagram` may import React Flow.
- The UI changes the world only through `simulation.dispatch(command)`.
- When checking the game in a browser, use a separate background tab. The owner tests in their own tab at the same time, so never click in theirs.
- Every engine behavior gets a Vitest test, preferably a scenario test with a fixed seed (see `src/sim/testing.ts`).
