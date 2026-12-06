# Vision

Only approved content. Proposals (pillars, audience, tone...) are in [IDEAS.md](IDEAS.md).

## The idea (from the owner)

A game that simulates real-world DevOps and cloud engineering themes, something that feels like the owner's work as a DevOps engineer.

- You plug **components** into each other. For example: a domain name → a load balancer → a server → a database.
- It is **incremental**, with progression.
- Components are **realistic**: Redis, Elasticsearch and so on, including their real algorithms, such as master election.

## Approved high-level choices

| Topic     | Choice                               | Decision             |
| --------- | ------------------------------------ | -------------------- |
| Platform  | Browser game in TypeScript and React | [D001](DECISIONS.md) |
| Core loop | Tycoon plus incidents                | [D002](DECISIONS.md) |
| Realism   | Behavioral simulation model          | [D003](DECISIONS.md) |
| Visuals   | Clean architecture-diagram style     | [D004](DECISIONS.md) |
