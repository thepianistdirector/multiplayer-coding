# Architecture Overview

MULTIPLAYER is a layered, adapter-based system. **Postgres is the durable source of truth** for tenant data and state machines when `PERSISTENCE_MODE=postgres` (or `DATABASE_URL` is set and mode is not explicitly `file`). The JSON file adapter is a local demo / unit-test fixture only. The hosted web app coordinates community work. Local Personal Runners and organization-owned Project Runners execute agents. GitHub remains authoritative for code.

Wave 1 landed the Postgres + RLS + `AppContract` path. Web, edge, and the Rust runner are still disconnected islands — this is not a shipped v1.

## System context

```mermaid
graph TD
    User[Human contributor] --> Web[Next.js web app]
    User --> Runner[Personal or Project Runner]
    Web --> PgApp[PgApp AppContract]
    PgApp --> Postgres[Postgres 18 + RLS]
    PgApp --> Outbox[outbox + drainer]
    Web --> Realtime[In-process realtime mock]
    Web --> Billing[Lemon Squeezy mock]
    Web --> GH[GitHub mock]
    Edge[Cloudflare Worker + Durable Objects] --> Isolated[Island — not wired]
    Runner -->|outbound WSS only| Edge
```

## Why this split

- **Postgres** holds tenant data, state machines, entitlements, audit, and the outbox.
- **RLS + `app_user` + `app.user_id` GUC** enforce tenancy at the SQL layer. App-layer `requireCap` remains the primary guard.
- **`AppContract`** is the only API web pages use. `apps/web/lib/scoped.ts` delegates to contract query methods; it does not read `app.db`.
- **File JSON** stays for offline demo and in-memory Vitest when `TEST_PG` is unset.
- **Runner output is bursty.** The edge gateway is still an island (Wave 4+).
- **GitHub** is the code host. MULTIPLAYER caches enough for a responsive UI.

## Replaceable interfaces

| Interface | Current implementation | Later option |
|-----------|------------------------|--------------|
| Persistence | `PgApp` (Postgres) or `MultiplayerApp` (file/memory) | — |
| `RealtimeTransport` | In-process mock | Supabase Broadcast / Durable Object rooms |
| `ObjectStore` | Memory / local disk (`STORAGE_MODE=local`) | R2 |
| `BillingProvider` | `BILLING_MODE=mock` | Lemon Squeezy live |
| `AgentAdapter` | Codex + simulated | Additional local providers |
| `JobQueue` | Postgres transactional outbox (`packages/server/src/pg/outbox.ts`) | Cloudflare Queues |

`GITHUB_MODE=live`, `BILLING_MODE=live`, and `STORAGE_MODE=r2` are **unsupported** and fail closed in production.

## Monorepo

pnpm workspaces + Turborepo. Node.js `>=20.11.0`. Package manager `pnpm@10.0.0`.

```text
apps/web                 Next.js App Router — selects PgApp vs file via PERSISTENCE_MODE
apps/edge                Cloudflare Worker + Durable Objects (island)
apps/runner-desktop      Tauri shell over the same core
crates/runner-cli        Headless runner CLI (Rust)
packages/domain          State machines, capabilities, visibility
packages/db              Drizzle schema, SQL migrations, pool, migrator
packages/server          AppContract, MultiplayerApp, PgApp (pg/* modules)
packages/config          loadConfig / assertProductionConfig
packages/github          GitHub adapter and webhook normalization
packages/billing         Provider adapter and entitlement engine
packages/storage         Object-store adapter
packages/realtime        Transport abstraction
```

TypeScript: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`.

## Authority boundaries

| Concern | Authority |
|---------|-----------|
| Repos, branches, commits, PRs, reviews, checks, releases | GitHub |
| Community, memberships, roles, proposals, tasks, slots, pledges, manifests, leases, runner events, entitlements, credits | MULTIPLAYER (Postgres via `PgApp`) |
| Model credentials, local GitHub tokens, SSH keys | Runner device only |

## Request paths

1. **Browser page / Server Action** — session cookie, `getApp()` → `AppContract` query or mutation. Postgres commits inside `withActor`. File mode persists via `saveApp` to `.data/app.json`.
2. **Webhooks `/api/v1/billing/webhook` and `/api/v1/github/webhook`** — signature verify, persist delivery (`webhook_deliveries` unique on `(source, id)`).
3. **Runner HTTP / WebSocket** — not integrated with `PgApp` yet (edge + crates remain islands).

## Local mock modes

| Variable | Local demo | Product-shaped local |
|----------|------------|----------------------|
| `PERSISTENCE_MODE` | `file` | `postgres` |
| `DATABASE_URL` | unset | `postgres://postgres:postgres@localhost:54322/multiplayer` |
| `GITHUB_MODE` | `mock` | `mock` |
| `BILLING_MODE` | `mock` | `mock` |
| `STORAGE_MODE` | `local` | `local` |
| `AUTH_MODE` | `local` | `local` |

`pnpm dev:services` starts/reuses `multiplayer-pg`. `pnpm db:reset` applies migrations. `pnpm seed` seeds through the selected `AppContract` (`seedApp` in `packages/server/src/seed.ts`). One-command `dev:services && db:reset && seed && dev` exists as scripts but is not polished (OPS-01 still PARTIAL).

## Tests

- In-memory always: `pnpm test:integration` (no `TEST_PG`).
- Postgres: `TEST_PG=1 TEST_PG_URL=postgres://postgres:postgres@localhost:54322/multiplayer_w pnpm test:integration -- --fileParallelism=false`.
- Parameterized suites: `packages/server/tests/scenarios.test.ts` (A–G), `authorization.test.ts`, `webhooks.test.ts`, `quotas.test.ts`, `treasury.test.ts` via `createTestApp()`.
- RLS matrix (Postgres-only): `packages/server/tests/rls-matrix.pg.test.ts`.
- Area ports: `packages/server/tests/pg/*.pg.test.ts`.

## Related documents

- [Data model](data-model.md)
- [Realtime](realtime.md)
- [Runner](runner.md)
- [GitHub](github.md)
- [Billing](billing.md)
- [Deployment](deployment.md)
