# Data Model

Postgres is the durable system of record for the product path. `packages/db` owns the Drizzle schema and hand-written SQL migrations. The in-memory / JSON file adapter remains a non-concurrent unit-test and local-demo fixture.

IDs stay opaque text (`usr_*`, `prj_*`, …). SQL migrations are authoritative, including RLS, helper functions, indexes, and constraints.

## Runtime

| Mode | When | Store |
|------|------|--------|
| `PERSISTENCE_MODE=postgres` or `DATABASE_URL` set (and mode is not `file` / `memory`) | Web product path, `pnpm seed`, integration with `TEST_PG=1` | Postgres via `PgApp` |
| `PERSISTENCE_MODE=file` (default without `DATABASE_URL`) | Local demo, file-backed unit fixture | `.data/app.json` via `MultiplayerApp` |

Production (`assertProductionConfig`) requires `PERSISTENCE_MODE=postgres` and `DATABASE_URL`.

Local Postgres: Docker container `multiplayer-pg`, image `postgres:18`, host port **54322**, database `multiplayer`, user/password `postgres`/`postgres`.

## Packages

- `packages/db` — Drizzle table definitions (`src/schema.ts`), migrator (`src/migrate.ts`), `createPool` / `appDatabaseUrl`.
- `packages/db/migrations` — numbered `.sql` files applied in filename order. Do not edit `0001`–`0008` in place; add `0009_+`.
- `packages/server/src/contract.ts` — `AppContract` (async). `MultiplayerApp` and `PgApp` both implement it.
- `packages/server/src/pg/` — `client.ts` (`withActor` sets `app.user_id` GUC), domain modules (`identity`, `social`, `governance`, `execution`, `economy`), `outbox.ts`, composed by `pg/app.ts`.

## Connection roles

| Role | Use |
|------|-----|
| Owner (`postgres`) | Migrations, `TRUNCATE` in tests, `db:reset` |
| `app_user` | Application pool (`appDatabaseUrl`). `NOSUPERUSER`, no `BYPASSRLS` |
| `app_service` | Trusted server writes (`serviceDatabaseUrl` / `withService`). `NOSUPERUSER`, no `BYPASSRLS`. `INSERT`/`UPDATE` on `entitlement_grants`, `webhook_deliveries`, plus notification/outbox drain. |

Actor identity is passed per transaction: `set_config('app.user_id', $1, true)`. Anonymous = GUC unset/empty. Helper functions (`current_app_user`, `is_project_member`, `can_view_project`, `is_org_member`) are `SECURITY DEFINER` / `STABLE`, granted to `app_user` only (`REVOKE … FROM PUBLIC` in `0008_rls_hardening.sql`). DEFINER reads and writes are authorized internally in `0009_definer_hardening.sql`.

## Table inventory

`users` (incl. `password_hash`, `is_platform_admin`, `is_jam_host`), `sessions`, `organizations`, `org_members`, `projects`, `project_members`, `invites`, `follows`, `channels`, `messages`, `proposals`, `proposal_options`, `votes`, `proposal_revisions`, `tasks`, `task_revisions`, `build_slots`, `runners`, `pledges`, `manifests`, `leases`, `runs`, `run_events`, `pulls`, `repositories`, `releases`, `entitlement_grants`, `credit_accounts`, `credit_ledger`, `notifications`, `jams`, `jam_tracks`, `jam_teams`, `jam_submissions`, `jam_scores`, `webhook_deliveries`, `audit_log`, `emails`, **`outbox`**.

Tenant-scoped tables have RLS **enabled and FORCED** (`ALTER TABLE … FORCE ROW LEVEL SECURITY` in `0008`). Superuser `postgres` still bypasses for migrations/`TRUNCATE`. `webhook_deliveries`, `outbox`, and `emails` are operational (open to `app_user` so webhooks and the drainer can write).

## Entity map

```mermaid
erDiagram
    users ||--o{ project_members : joins
    users ||--o{ org_members : joins
    organizations ||--o{ projects : owns
    organizations ||--o{ org_members : has
    projects ||--o{ channels : has
    projects ||--o{ proposals : has
    projects ||--o{ tasks : has
    projects ||--o{ build_slots : has
    projects ||--o{ runners : uses
    tasks ||--o{ pledges : receives
    pledges ||--o| manifests : accepted_as
    manifests ||--o{ leases : issues
    leases ||--o| runs : claimed_by
    runs ||--o{ run_events : emits
    projects ||--o{ pulls : caches
    projects ||--o{ releases : publishes
    credit_accounts ||--o{ credit_ledger : appends
    jams ||--o{ jam_tracks : has
    jams ||--o{ jam_teams : registers
    outbox ||--o{ notifications : drains_to
```

## RLS intent

Mirrors `packages/domain/src/visibility.ts` and `capabilities.ts`. Cited matrix: `packages/server/tests/rls-matrix.pg.test.ts` (Postgres-only, `TEST_PG=1`). Hardening lives in `0008_rls_hardening.sql`.

- `projects`: SELECT when `visibility=PUBLIC` (non-`DRAFT`), or viewer is a project member, or viewer is an invitee, or viewer is a platform admin. Owning-org members may SELECT a **PRIVATE** project row only (ORG-04 billing-admin sees the row, not channels/messages/tasks). `UNLISTED` is member / invitee / platform-admin only — **not** enumerable by org members who are not project members.
- Child tables (channels, messages, tasks, proposals, runs, …): visible iff the parent project is visible **and**, for non-public projects, the viewer is a project member.
- `users`: `app_user` has column-level `SELECT` on non-secret columns (`id`, `email`, `username`, `display_name`, `bio`, `locale`, `created_at`, `is_platform_admin`, `is_jam_host`). `password_hash` is not granted. Login verifies via `lookup_password_hash_for_login` (empty GUC only). Anonymous public-profile reads go through `lookup_public_profile` / `lookup_public_profiles`.
- `project_members` / `org_members` INSERT: creator seeding the first OWNER / ORG_OWNER row; PUBLIC-project self-join as `MEMBER`; invitee matching an invite; existing members adding someone else. No outsider self-insert as OWNER / ORG_OWNER.
- `entitlement_grants`: SELECT scoped to self / viewable project / org membership / platform admin. Table writes are platform-admin or `app_service`. Plan/webhook/seed grant writes use `withService()` (plain `INSERT`/`UPDATE`); `app_user` cannot execute grant-writer functions.
- DEFINER helpers are `app_user`-only (not `PUBLIC`), except notification insert which is also granted to `app_service`. Lookups return a full tenant row only when `can_view_project` / content-visibility holds for `current_app_user()`; otherwise they return an existence/visibility stub (id + visibility or `project_id`, private columns NULL) so app-layer `PRIVATE_PROJECT` vs `NOT_FOUND` codes stay intact. Token-gated exceptions (`lookup_session_user`, `lookup_invite_by_token`, `lookup_lease_by_token_hash`, `lookup_password_hash_for_login`) return only the matching secret row. Runner writers require the presented lease token hash. `claimLease` may still set the GUC to the project owner because it presents a lease token. `invalidate_pledge_revision` and `lock_project_build_slot_quota` require `is_project_member`.
- Writes: INSERT/UPDATE/DELETE restricted to the actor's own rows or capability-holding members. App-layer `requireCap` remains the primary guard; RLS is the backstop. `requireCapPg` uses project+org caps only (parity with in-memory 3-arg `requireCap`).

## Economy and outbox

- `credit_ledger` is INSERT-only (trigger denies UPDATE/DELETE). Balance is `SUM(amount_micro)` (TRES-01). Cited: `packages/server/tests/treasury.test.ts`, `packages/server/tests/pg/economy.pg.test.ts`.
- Webhook idempotency: `PRIMARY KEY (source, id)` on `webhook_deliveries`. Replay is a no-op at the DB level.
- Outbox: `drainOutbox(pool, handler, { batchSize })` claims rows `FOR UPDATE SKIP LOCKED`, marks processed or dead-letters after N attempts. Cited: `packages/server/tests/pg/outbox.pg.test.ts`.

## Slot quota (SLOT-03)

Quota check + slot activation happen in one transaction with `SELECT … FOR UPDATE` on the project's slots (`lock_project_build_slot_quota`). Cited: `packages/server/tests/pg/governance.pg.test.ts`, `packages/server/tests/scenarios.test.ts` D (file + `TEST_PG=1`).

## Search

List/search is application-filtered (`canEnumerateInSearch`) after RLS. `searchProjects`, `listOrganizationProjects`, public-profile project lists, workspace rails, and workspace channel lists use stable `ORDER BY (created_at, id)` or `(name, id)`. `listPublicJams` uses `ORDER BY starts_at DESC, id ASC`. Postgres full-text is not wired yet (DISC-03).

## Security posture and known limitations

RLS + `FORCE ROW LEVEL SECURITY` as `app_user` is the tenant backstop. DEFINER functions are authorized internally: reads are gated by `can_view_project` / `can_read_project_content` (or a token match); writes are gated by a presented lease token or the `app_service` role.

The **inherent residual** of this architecture is that a holder of raw `app_user` credentials can impersonate any user by setting the client GUC `app.user_id`. Wave 1 does not close that. Mitigation today: treat `app_user` (and `app_service`) credentials as a server secret, never ship them to browsers. The planned real fix is JWT / `SET ROLE` per request in a later wave.

## Related

- [Architecture overview](overview.md)
- [RLS policy matrix](../security/rls-policy-matrix.md) (intent; live policies live in `packages/db/migrations/0002_rls.sql` plus later numbered files)
