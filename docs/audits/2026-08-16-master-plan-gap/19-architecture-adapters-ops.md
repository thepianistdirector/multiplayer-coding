# Auditor 19 — Architecture / adapters / ops / docs

**Area:** Architecture / adapters / ops / docs  
**Overall:** Documented as a replaceable-adapter monorepo. The running system is a file-backed in-process app. Env modes are parsed and not wired. R2, JobQueue, AnalyticsSink, and live providers are missing. Runbooks describe a Postgres/R2/cron system the code does not implement. Local DX scripts exist but do not start services, apply migrations, or pair a runner as documented.

`loadConfig()` is never imported by web, server, edge, or scripts.

## Intended vs actual tree

| Intended (§11) | Actual | Verdict |
| --- | --- | --- |
| `apps/web` | Present | Thin pages, 4 API routes |
| `apps/edge` | Present | In-memory store, `/v1/*` not `/api/v1/*` |
| `apps/runner-cli` | TS stub | **Wrong CLI.** Real CLI is `crates/runner-cli` |
| `apps/runner-desktop` | Tauri crate only | No web UI |
| `apps/docs` | Absent | Optional miss |
| crates runner-core/protocol/codex-adapter/sandbox | Present | Match |
| `crates/runner-cli` | Extra vs §11 | Real `pair` lives here |
| `packages/domain` | Substantial | Match |
| `packages/ui` / `auth` / `notifications` / `observability` | Stubs | |
| `packages/github` / `billing` / `storage` / `realtime` | Mock/in-process | Partial |
| `packages/config` | Parses env; unused | Dead |
| `packages/db` / `contracts` / `test-utils` / `eslint-config` | **Missing** | Spec miss |
| Extra: `packages/server`, `image-gen`, `runner-protocol` | Not in §11 | Adaptation |
| `supabase/migrations/` | `0001_init.sql` only | Thin vs §13 |
| `supabase/seed.sql` | Missing | |
| `supabase/config.toml` | `site_url` port **3010** vs Next **3000** | Mismatch |
| `docs/adr` 0001–0009 | All 9 exist | Match |
| `docs/operations/*` | All 7 exist | Content ≠ code |
| `tests/{integration,security,visual,load}` | Missing | Spec miss |

Web baseline (§12) largely unimplemented: no Zod, TanStack Query/Virtual, RHF, Radix, Zustand, next-intl, OpenAPI, or rich editor. `apps/web/package.json` is Next + React + Tailwind only.

## Adapter matrix

| Spec interface | Actual | Mock / local | Live | Wired by env? |
| --- | --- | --- | --- | --- |
| `RealtimeTransport` | `createInProcessRealtime` | In-process Map | No Supabase Realtime | No — hardcoded |
| `ObjectStore` | memory + local disk | Yes | `createObjectStore('r2')` falls through to local disk | No. App uses memory store |
| `BillingProvider` | Named `BillingAdapter` | HMAC + mock URL | `mode: 'live'` unused | No — always mock |
| `AgentAdapter` | No TS interface | Simulated | Detects `codex`; default invoke still simulated | N/A |
| `RunnerExecutionBackend` | **Does not exist** | — | No Docker/native backend trait | N/A |
| `JobQueue` | **Does not exist** | `db.outbox` never written | No CF Queues | N/A |
| `AnalyticsSink` | **Does not exist** | `console.info` | No PostHog/Sentry/OTEL | Env unused |

`AppAdapters` is github + billing + storage + realtime + imageGen. Storage is never called from the app. Artifact path is dead.

## Env modes

| Flag | Parser | Runtime |
| --- | --- | --- |
| `PERSISTENCE_MODE=file` | Yes | De facto file. `postgres` / `memory` unused |
| `AUTH_MODE=local` | Yes | De facto local password. Flag ignored |
| `GITHUB_MODE=mock` | Yes | Hardcoded mock. Webhook verify-only |
| `BILLING_MODE=mock` | Yes | Hardcoded mock. No delivery-id idempotency |
| `STORAGE_MODE=local` | Yes | App uses memory. `r2` would still be local disk |

`assertProductionConfig` never called. Required prod list omits secrets that deployment.md claims.

## Outbox / jobs

Spec §16: transactional outbox, drain worker, retry+jitter, dead-letter, admin retry UI, trace IDs, `JobQueue`.

Actual: empty `outbox: []`, no SQL outbox, no drain, no cron, admin jobs page is a heading. No seam for Cloudflare Queues.

## R2 vs local

ADR 0006 / §17 require S3-compatible R2. Actual `ObjectStore`: put/get/signedUrl. R2 mode is a lie. `signedUrl` returns `/api/v1/objects/:key` — that route does not exist. Tests cover memory only.

## Observability (§36)

`logEvent` redacts key names and `console.info`s. Unused. Edge events have `traceId`. Web/API/outbox do not. Sentry/OTEL env only. Health routes exist. No product event taxonomy.

## API error format and idempotency (§38)

Spec: `{ error: { code, message, requestId, details } }`.

Web: `{ error: { code, message } }` — no requestId/details.  
Edge: `{ error: string, code: string }` — not nested.

§38.2 runner/run routes missing on web. Edge has a different `/v1/*` prefix. Runbook webhook paths `/api/webhooks/*` do not exist.

Idempotency: message nonce in-process; lease claim has no HTTP on web; billing/GitHub webhooks **not** idempotent. No OpenAPI (`packages/contracts` missing).

## Local DX (OPS-01, OPS-02)

| Step | What it actually does |
| --- | --- |
| `dev:services` | Prints that file mode needs no Docker. Postgres only if `START_POSTGRES=1`. Does not start edge |
| `db:reset` | `rm -rf .data` — does **not** apply SQL |
| `seed` | Writes `.data/app.json`. Import path fragile on Node 20 without strip-types |
| `dev` | turbo web only, port **3000** (docs/supabase use 3010) |
| `pnpm runner:dev` | TS CLI **status**, not pair |
| `cargo run -p runner-cli -- pair` | Fails clap — `--code` required. Without `--gateway` offline-pairs and ignores the code |

Two CLIs. Web “Pair this machine” is not the edge pairing protocol.

## Seed (OPS-03) vs §40

Present: 8 users, 6 project slugs, jam + 3 tracks, Neon task/proposal/release/one message, Bob Builder Plus, Aster + Project Scale.

Missing: `member@aster.test` is created but **never invited**; no Personal Runner on Alice; no seed runners/runs/PRs/slots/pledges/covers; other five projects have channels only; jam has no teams/submissions/judges; demo content not marked development-only. README omits observer/reviewer.

## Ops docs vs code (OPS-04)

All seven runbooks exist and describe a system that is not running: disable mock modes, R2, `/api/webhooks/*`, migrate then deploy, cron/outbox, fail-fast secrets, Drizzle drift check, PITR, `runner-min-version`, persist delivery_id, retention jobs, rate limits, feature flags.

ADRs 0001–0009 all present. 0001/0002/0003/0006/0008 describe decisions the runtime does not implement.

## Missing packages vs spec

Missing: `packages/db`, `packages/contracts`, `packages/test-utils`, `packages/eslint-config`, `packages/typescript-config`, `supabase/seed.sql`, `tests/{integration,security,visual,load}`, `design/references/*`.

Stub/rename: auth, ui, notifications, observability, config, BillingAdapter vs BillingProvider.

Extra (ok if wired): `packages/server`, `image-gen`, `runner-protocol`, `crates/runner-cli`.

## Gaps for plan

1. Wire `loadConfig` into `createFileBackedApp` / `defaultAdapters`; fail closed in production.
2. Implement live adapters or stop claiming them. `STORAGE_MODE=r2` must not silently use disk.
3. Add named interfaces `JobQueue`, `AnalyticsSink`, `AgentAdapter`, `RunnerExecutionBackend` with mock + one live/sim impl.
4. Transactional outbox + drain + admin retry that is not a heading. Create `packages/db`.
5. API contract: `packages/contracts` + OpenAPI; unify error shape; webhook paths or fix runbooks; idempotency for §38.3 (billing replay is unsafe).
6. Local DX that matches README: start edge; `db:reset` applies SQL or docs say “wipes `.data`”; `pnpm runner:dev` drives Rust CLI; documented `pair` must work.
7. Seed §40 complete (invite member, Alice runner, per-project work, jam narrative).
8. Rewrite ops runbooks to the running system **or** implement until they are true.
9. Observability: optional Sentry/PostHog behind empty DSN; structured logger; request IDs.
10. Honest status docs. CONTRIBUTING already admits `packages/contracts` does not exist — apply that standard everywhere.
