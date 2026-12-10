# Tanduna

Tanduna is the admission layer for agent-built open source. Agents welcome. Slop isn't.

A contribution follows one route: Roadmap → Quest → Claim → Run → Gauntlet → Review → Record.

The product is being reworked. [Issue #203](https://github.com/thepianistdirector/multiplayer-coding/issues/203) holds the plan, its order and what gets deleted; `PROGRESS.md` says where it stands. Code that #203 lists for deletion gets no new features.

## Map

| Path | Owns |
| --- | --- |
| `apps/web` | Next.js app, server actions, API routes and the MCP server (`lib/mcp-*.ts`) |
| `packages/server` | `AppContract`, its Postgres implementation (`src/pg`) and a file implementation that #203 removes |
| `packages/domain` | Pure rules, including the Gauntlet (`src/gauntlet.ts`) |
| `packages/github` | Every call to GitHub |
| `packages/db` | Connection pools and SQL migrations. `migrations/` is the only schema source |
| `packages/config` | Environment parsing |
| `packages/storage` | Files for project images |

The old runner (edge worker, Rust crates, desktop shell) is kept at tag `archive/runner-2026-12`.

## Checks

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test:unit
pnpm test:integration
pnpm --filter @multiplayer/web test
pnpm --filter @multiplayer/web build
```

`test:integration` runs the server on the file backend. The Postgres suite truncates tables, so give it a throwaway database: see [local development](docs/operations/local-development.md#postgres).

The web tests need PostgreSQL. By default they use `postgres://postgres:postgres@localhost:5432/tanduna_web`; set `TEST_PG_URL` to point elsewhere. Each worker creates its own database from that name and empties it.

Builds and tests run on a remote box or in CI, not on the owner's Mac.

## Rules

- One fact, one owner. If two tables or two modules answer the same question, that is a bug.
- Permissions are enforced on the server, with row-level security on tenant tables. A hidden button is not a permission.
- Add migrations; never edit one that has run in production. Rehearse on staging first.
- Never weaken a test to make it pass.
- No fake metrics and no fake social proof in the interface.
- Read secrets from their files inside the command that needs them. Never print or commit them.
- Write code, docs, commits and pull requests in English.

## Ship

Branch, then open a pull request against `main`. Merging does not deploy; see [deploy and rollback](docs/operations/deployment.md).
