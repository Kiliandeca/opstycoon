# Ops Tycoon (working title)

A browser game about DevOps and cloud engineering. Plug realistic infrastructure components together (domain, load balancer, servers, databases, Redis, Elasticsearch...), survive incidents, and scale with growing traffic.

The design is decided by a human, step by step. LLMs propose (see [CLAUDE.md](CLAUDE.md)).

**Status:** first playable iteration: a free sandbox with websites (users that generate traffic), load balancers, app servers, Redis and Postgres, including health checks, Postgres replication links and manual failover.

```bash
npm install
npm run dev
```

## Documentation

| Doc                                          | Content                                                         |
| -------------------------------------------- | --------------------------------------------------------------- |
| [docs/VISION.md](docs/VISION.md)             | Pitch, audience, design pillars                                 |
| [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md)   | Core loop, economy, traffic, incidents, progression             |
| [docs/COMPONENTS.md](docs/COMPONENTS.md)     | Component catalog with realistic behaviors and failure modes    |
| [docs/SIMULATION.md](docs/SIMULATION.md)     | Engine model: ticks, flow-based traffic, consensus and election |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Tech stack, repo layout, data flow                              |
| [docs/ROADMAP.md](docs/ROADMAP.md)           | Milestones                                                      |
| [docs/DECISIONS.md](docs/DECISIONS.md)       | Approved decisions                                              |
| [docs/IDEAS.md](docs/IDEAS.md)               | Proposals waiting for the owner's decision                      |
| [docs/PROGRESS.md](docs/PROGRESS.md)         | Current state and next steps                                    |
| [CLAUDE.md](CLAUDE.md)                       | Instructions for LLM coding sessions                            |

## License

Copyright (C) 2026 Kilian Decaderincourt

Ops Tycoon is licensed under the [GNU Affero General Public License, version 3 only](LICENSE) (`AGPL-3.0-only`).
