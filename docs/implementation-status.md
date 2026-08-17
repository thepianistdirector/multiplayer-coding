# Implementation Status

**Product:** MULTIPLAYER  
**What this is:** a vertical-slice prototype with a real Postgres + RLS path (`PgApp`) and a file-backed demo fixture.  
**What this is not:** master-plan v1, a multi-tenant Supabase app, real Auth, a GitHub App, an integrated runner, or a product UI.  
**Honest completion vs master plan:** ~22% (unified audit range 18–24%; phase-average estimate ≈32% is not a release metric).  
**Current wave:** Wave 1 (Postgres + RLS + data contract) — implemented, pending independent validation.  
**Last updated:** 2026-08-17  
**Authority:** [Unified audit + 100% plan](./reviews/2026-08-16-unified-audit-and-100-plan.md) §5 (94-requirement matrix) and [gap report](./audits/2026-08-16-master-plan-gap/00-informe-unificado.md) (phase scores).  
**Product spec:** `MULTIPLAYER_COMPREHENSIVE_CODEX_BUILD_PROMPT.md`

Prior versions of this file and `docs/completion-report.md` claimed a runnable local v1 and marked phases 0–10 shipped. Those claims are **withdrawn**.

---

## Claim rule (mandatory)

**Do not mark `[x]` without citing the test that proves the claim at the required taxonomy level.**

A compiled route, a heading, an adapter `live` flag, or an in-memory unit test is not acceptance. Master plan §48 requires taxonomy level 5 (`E2E-tested`) for acceptance and level 6 (`production-proven`) for release. This file therefore contains **no `[x]` checkboxes**. Status is the unified-audit verdict only.

### Taxonomy (lowest → highest)

| Level | Name | Meaning |
| ---: | --- | --- |
| 1 | `implemented` | Code exists and typechecks |
| 2 | `integrated` | Wired to another real system (not an in-process fake) |
| 3 | `persisted` | Postgres/RLS or a correct durable store |
| 4 | `security-tested` | Negative authz / RLS / crypto tests on the real path |
| 5 | `E2E-tested` | Browser → API → DB → (edge/runner) exercised |
| 6 | `production-proven` | Live adapter + verified runbook |

**Taxonomy reached** below is the highest level actually earned. Web can select `PgApp` when `PERSISTENCE_MODE=postgres` (or `DATABASE_URL` is set and mode is not `file`). Edge Durable Objects and the Rust runner are still disconnected islands. File JSON is not `persisted`. Isolated domain/crate tests do not raise the level past `implemented`. Postgres suites that hit real SQL may reach `persisted` / `security-tested`.

`none` means there is no meaningful implementation.

---

## Counts (94 requirements, AUTH-01 … OPS-04)

Copied from the unified matrix. If two audits disagreed, the worse verdict won.

| Estado | Count |
| --- | ---: |
| DONE | 7 |
| PARTIAL | 40 |
| FAKE | 13 |
| FAIL | 9 |
| DIVERGED | 1 |
| MISSING | 24 |
| **Total** | **94** |

DONE here means “keep the domain rule.” It is **not** `[x]`, not §47 acceptance, and not taxonomy 5–6. Two DONE rows (PROP-02, TRES-02) have **no cited test** and therefore must not be checked off.

---

## Runtime (honest)

- Web → `getApp()` (`apps/web/lib/app-instance.ts`) → `PgApp` when `PERSISTENCE_MODE=postgres` or `DATABASE_URL` is set and mode is not `file`; otherwise file-backed `MultiplayerApp` → `.data/app.json`.
- `apps/web/lib/scoped.ts` delegates to `AppContract` query methods. It does not read `app.db`.
- Production config requires postgres mode + `DATABASE_URL` (`packages/config`).
- Edge (`PairingHub` / `RunnerGateway` / `RunRoom`) and `crates/runner-cli` are separate islands.
- Default adapter modes are mock/file/local. A `live` adapter that does not call the provider is `FAKE` / `unsupported`, not shipped.
- Passwords are `scrypt:<saltHex>:<hashHex>` (Node `scryptSync`). AUTH-03 is still PARTIAL: this is demo-local cookie auth, not product auth.
- Named mutations (`creditTreasury`, `createJam`, `applyPlan`, …) call `requireCap`. PROJ-10 is still FAIL: not every mutation and read is capped.
- Root toolchain works. `pnpm dev:services`, `pnpm db:reset`, and `pnpm seed` exist. OPS-01 is PARTIAL: one-command dev with services is not polished.
- Next.js is `15.5.23`. CI has 8 blocking jobs (no `continue-on-error`). The integration job runs file mode, then Postgres (`TEST_PG=1`) after migrate, then a blocking RLS matrix step.
- Web surface: 33 `page.tsx` files, each authorized. HTTP/JSON/page auth errors collapse private vs missing to a generic 404. PROJ-03 is still FAIL versus the product bar (OG/search/autocomplete).
- Edge is fail-closed (bearer required; CORS allowlist). Webhooks are idempotent via `webhook_deliveries (source, id)`. The runner CLI is `crates/runner-cli` only.

---

## Master-plan phases 0–10 (none complete)

Scores from the 2026-08-16 gap report. These are auditor estimates, not release metrics. **No phase is complete.**

| Phase | Score | Verdict | Missing vs §46 |
| ---: | ---: | --- | --- |
| 0 Repo + design | 60% | PARTIAL | Canonical rasters, Storybook (honest status and root toolchain landed in Wave 0) |
| 1 Identity + RLS | 35% | PARTIAL | OAuth, magic link, Postgres path, full RLS |
| 2 Network + shell | 28% | PARTIAL | FTS, ⌘K, threads, chat RLS, mobile nav |
| 3 Governance | 42% | PARTIAL | Revisions table, board, DONE evidence, `REQUEST_TO_BUILD` |
| 4 GitHub | 18% | PARTIAL | App install, delivery store, review confirmation |
| 5 Runner protocol | 38% | PARTIAL | One protocol; keychain; live Build Room |
| 6 Codex adapter | 22% | PARTIAL | No silent downgrade; real git/gh; desktop §29.19 |
| 7 Billing + Treasury | 40% | PARTIAL | LS live, downgrade, pricing from plans |
| 8 Private orgs | 32% | PARTIAL | IDOR, org UI, GHUB-04, contribution terms |
| 9 Build Jams | 24% | PARTIAL | Authorized create, rubric, submit/judge UI |
| 10 Trust + release | 12% | PARTIAL | Moderation, email, a11y, i18n, Playwright A–G (CI has 8 blocking jobs; not release gates) |

Closing sequence is waves 0–10 in the unified plan §9, not “finish Phase 10 on top of shells.” See [ADR 0010](./adr/0010-destino-100-secuencia-slice-first.md).

---

## AUTH-01 … OPS-04

Estado, wave, and close-gap text are copied from unified audit §5. Taxonomy is the level reached today.

| ID | Title | Estado | Taxonomy | Wave | Close gap | Cited test |
| --- | --- | --- | --- | --- | --- | --- |
| AUTH-01 | GitHub OAuth (primary) | MISSING | none | 2 | GitHub OAuth (Supabase Auth) | — |
| AUTH-02 | Email magic link | MISSING | none | 2 | Magic link | — |
| AUTH-03 | Local demo sign-in | PARTIAL | implemented | 0 | Demo local cookie ≠ product auth (OAuth / magic link). Hash is scrypt with legacy `local:` migration | — |
| AUTH-04 | Onboarding + reserved usernames | MISSING | none | 2 | Onboarding + `reserved-usernames.ts` | — |
| AUTH-05 | Session list + revocation | PARTIAL | implemented | 2 | List devices + revoke | — |
| AUTH-06 | Reauth on sensitive ops | MISSING | none | 2 | Reauth on sensitive ops | — |
| AUTH-07 | Delete / export scaffolding | MISSING | none | 8 | Delete/export scaffolding | — |
| AUTH-08 | Callback + redirect allowlist | MISSING | none | 2 | Real callback; redirect allowlist; OAuth ≠ GitHub App | — |
| PROF-01 | Avatar, bio, skills, appearance | FAKE | implemented | 6 | Avatar, bio, skills, links, appearance/timezone | — |
| PROF-02 | Public profile + evidence | FAKE | implemented | 6 | `/u/[username]` with verified GitHub + evidence | — |
| PROF-03 | Consented private badges | MISSING | none | 7 | Private badges with consent | — |
| PROF-04 | Block / mute | MISSING | none | 8 | Block/mute | — |
| PROJ-01 | Create project (visibility + kind) | PARTIAL | implemented | 2 | Persisted create + Zod validation | — |
| PROJ-02 | Discoverability + UNLISTED | PARTIAL | implemented | 2+7 | Discoverability + UNLISTED invite/link | — |
| PROJ-03 | Private → generic 404, no leaks | FAIL | implemented | 0+1 | Page/JSON oracle collapsed to 404; remaining: OG/search/autocomplete + RLS so anonymous cannot distinguish private vs missing | — |
| PROJ-04 | 3 owned active projects | PARTIAL | implemented | 1 | 3 projects, transactional | — |
| PROJ-05 | Social join is free | PARTIAL | implemented | 2 | Free social join persisted | — |
| PROJ-06 | Builder gated + org sponsor | PARTIAL | implemented | 5+7 | Builder gated + sponsor org | — |
| PROJ-07 | SPDX before external contribution | FAIL | implemented | 3 | SPDX required before external contribution | — |
| PROJ-08 | Commercial acknowledgement | MISSING | none | 7 | Commercial acknowledgement | — |
| PROJ-09 | 8 roles → capabilities | DONE | implemented | — | Keep the map; use it in RLS | `packages/domain/tests/capabilities.test.ts` — `maps roles to capabilities instead of scattering role checks` |
| PROJ-10 | Caps on every mutation and read | FAIL | implemented | 0+1 | Caps on every mutation and read | — |
| ORG-01 | Org owns billing, repos, runners, treasury | PARTIAL | implemented | 7 | Org owns billing, policies, repos, runners, treasury | — |
| ORG-02 | All org roles assignable | PARTIAL | implemented | 7 | Assign every org role, not only OWNER | — |
| ORG-03 | Invitees join without paying | PARTIAL | implemented | 7 | Invitees join without paying, persisted | — |
| ORG-04 | Billing admin lacks `channel.read` | FAIL | implemented | 0+1 | Billing admin without `channel.read`; RLS | — |
| DISC-01 | Landing §29.1 | PARTIAL | implemented | 6 | 11 sections §29.1; headline `Build wild things together.` | — |
| DISC-02 | Explore filters / sort / cursor | PARTIAL | implemented | 6 | Filters, sort, needs, cursor, activity rail | — |
| DISC-03 | Multi-entity FTS | MISSING | none | 6 | FTS across projects/profiles/needs/tasks/proposals/releases/jams | — |
| DISC-04 | Auditable trending | MISSING | none | 6 | Wire `trending.ts` + auditable events | — |
| DISC-05 | Public overview / pricing / security | PARTIAL | implemented | 6 | Overview/release/profile/pricing/security to spec | — |
| CHAT-01 | 4-column shell + ⌘K / ⌘P | PARTIAL | implemented | 6 | ⌘K, ⌘P, collapse, contextual context rail | — |
| CHAT-02 | Threads, reactions, mentions, presence | MISSING | none | 6 | Threads, reactions, mentions, attachments, presence, typing, authorType | — |
| CHAT-03 | Nonce, tombstone, edits, keyset | PARTIAL | implemented | 6 | Client nonce, tombstone, edit history, sanitized markdown, keyset | — |
| CHAT-04 | Private subscribe impossible without RLS | FAIL | none | 0+1 | Impossible to subscribe without RLS | — |
| CHAT-05 | Mobile bottom nav / sheets | MISSING | none | 6 | Bottom nav, sheets, fullscreen | — |
| PROP-01 | Four actionable proposal dimensions | FAKE | implemented | 3 | 4 actionable dimensions, not copy | — |
| PROP-02 | Votes never start a run or merge | DONE | implemented | — | Keep the invariant | none — no dedicated test; **not `[x]`** |
| PROP-03 | `proposal_revisions` + exact hash | PARTIAL | implemented | 3 | `proposal_revisions`; vote/decision store the exact hash | — |
| TASK-01 | Deps, labels, assignments, board | PARTIAL | implemented | 3 | Deps, labels, assignments, list/board | — |
| TASK-02 | Revision invalidates pledge/lease | PARTIAL | implemented | 1+3 | Invalidation in a transaction + immutable row | `packages/domain/tests/pledge-lease.test.ts` — `invalidates an unused pledge when acceptance criteria change`; `packages/server/tests/scenarios.test.ts` B (in-memory only; does not raise taxonomy) |
| TASK-03 | DONE only with evidence | FAKE | implemented | 4 | DONE only with GitHub evidence or an authorized reason | — |
| SLOT-01 | Slot = workstream; quota states | DONE | implemented | — | Keep the quota-consuming states | `packages/domain/tests/entitlements.test.ts` — `blocks a sixth free-project Build Slot and unlocks with a Capacity Pass` (quota math; not a dedicated `slotConsumesQuota` unit) |
| SLOT-02 | 5/6 slots + meter | PARTIAL | implemented | 1+5 | 5/6 in a transaction + UI meter | `packages/server/tests/scenarios.test.ts` D (in-memory only) |
| SLOT-03 | Quota + activate in one transaction | DONE | security-tested | 1 | Quota + activate in one transaction | `packages/server/tests/pg/governance.pg.test.ts` (concurrent activation); `packages/server/tests/scenarios.test.ts` D via `createTestApp()` (file + `TEST_PG=1`) |
| RUNR-01 | Pairing web→edge; OS keychain | DIVERGED | implemented | 4 | Pairing web→edge; OS keychain | — |
| RUNR-02 | Project Runner org daemon | PARTIAL | implemented | 7 | Project Runner org daemon | — |
| RUNR-03 | Capability report; no secrets | PARTIAL | implemented | 4 | Capability report to the web, no secrets | — |
| RUNR-04 | Conservative policy on the lease | PARTIAL | implemented | 4 | Conservative policy enforced on the lease | — |
| PLED-01 | Ed25519 vs registered public key | FAKE | implemented | 0+4 | Ed25519 verified against the registered publicKey | — |
| PLED-02 | Audit + signed manifest + lease to DO | PARTIAL | implemented | 4 | Audit + platform-signed manifest + lease to the DO | — |
| PLED-03 | Real `canAutoStart` call-site | FAKE | implemented | 4 | Real `canAutoStart` call-site | — |
| EXEC-01 | Opaque, durable, runner-bound lease | PARTIAL | implemented | 4 | Opaque durable lease, runner-bound | `packages/domain/tests/pledge-lease.test.ts` — `issues a single-use lease and rejects replay or mismatch` (in-memory only) |
| EXEC-02 | Replay / mismatch on integrated endpoint | PARTIAL | implemented | 4 | Replay/mismatch on an integrated endpoint | `packages/server/tests/scenarios.test.ts` G (in-memory only) |
| EXEC-03 | Normalized stream; no hidden reasoning | FAKE | implemented | 4 | Normalized stream; no hidden reasoning | — |
| EXEC-04 | Provider limit → gateway → Build Room | PARTIAL | implemented | 4+4b | Provider limit Codex→gateway→Build Room | `packages/server/tests/scenarios.test.ts` E (in-memory only) |
| EXEC-05 | Real tests, branch, draft PR (git/gh) | FAKE | implemented | 4b | Real tests, branch, draft PR (git/gh) | — |
| EXEC-06 | Simulated path via Rust binary | PARTIAL | implemented | 4 | Simulated **via the Rust binary**, not a server action | — |
| GHUB-01 | GitHub App + installations | MISSING | none | 4b | GitHub App + installations | — |
| GHUB-02 | Delivery IDs + idempotent side effects | PARTIAL | implemented | 0+4b | File-store idempotency by body hash landed. Remaining: GitHub App side effects + reconcile | — |
| GHUB-03 | Local git/gh; token never on host | MISSING | none | 4b | Local git/gh; token never on the host | — |
| GHUB-04 | Ephemeral installation token in memory | MISSING | none | 7 | Ephemeral installation token in memory | — |
| GHUB-05 | Review pending until GitHub/mock confirms | FAIL | implemented | 4b | Review pending until GitHub/mock confirmation | — |
| GHUB-06 | Mock install/repos/webhook fixtures | PARTIAL | implemented | 4 | Fixtures for install/repos/webhook | — |
| GHUB-07 | No auto-merge / no auto-deploy | DONE | implemented | — | Keep the deny policy | `packages/server/tests/authorization.test.ts` — `scopes pull review to the authorized project and never auto-merges`; `packages/server/tests/scenarios.test.ts` A (`draft: true`) |
| BILL-01 | Pure entitlements; plans in DB | PARTIAL | implemented | 5 | Signature aligned to the plan; plans in DB | `packages/domain/tests/entitlements.test.ts` (pure function only) |
| BILL-02 | Attachments / retention / flags | PARTIAL | implemented | 5 | Attachments/retention/flags | — |
| BILL-03 | Downgrade + grace + resolution UI | PARTIAL | implemented | 5 | Downgrade + grace + resolution UI | — |
| BILL-04 | Lemon Squeezy live lifecycle | FAKE | implemented | 5 | LS live: portal, cancel, failed payment, reconcile | — |
| BILL-05 | Complete mock lifecycle | PARTIAL | implemented | 5 | Complete mock lifecycle | — |
| TRES-01 | Append-only; derived balance | DONE | persisted | 1 | Append-only; derived balance | `packages/server/tests/treasury.test.ts` (file + `TEST_PG=1`); `packages/server/tests/pg/economy.pg.test.ts`; trigger in `packages/db/migrations/0002_rls.sql` |
| TRES-02 | Explicit type; no withdrawal | DONE | implemented | 5 | Explicit type, not regex-only | none — `assertNoWithdrawal` has no cited test; **not `[x]`** |
| TRES-03 | `treasury.manage` + reason + audit | FAIL | implemented | 0+5 | `treasury.manage` + reason + audit | — |
| JAM-01 | Authorized create + §29.17 fields | FAKE | implemented | 9 | Authorized create + §29.17 fields | — |
| JAM-02 | Teams / full workflow | PARTIAL | implemented | 9 | Complete teams/workflow | — |
| JAM-03 | Submission → release/demo/repo | MISSING | none | 9 | Submission → release/demo/repo/activity | — |
| JAM-04 | Judges + structured rubric | FAKE | implemented | 9 | Judges + structured rubric | — |
| JAM-05 | Expiry grants; prize outside Treasury | PARTIAL | implemented | 9 | Expiry grants + prize outside Treasury | `packages/server/tests/scenarios.test.ts` F (in-memory only) |
| NOTF-01 | Inbox filters by §26 category | PARTIAL | implemented | 8 | Filters by §26 category | — |
| NOTF-02 | Prefs, mute, digest, archive | MISSING | none | 8 | Prefs, mute, digest, archive | — |
| NOTF-03 | Email templates; no private leak | MISSING | none | 8 | Email templates; no private content without opt-in | — |
| REPU-01 | Evidence graph; no global score | FAKE | implemented | 8 | Evidence; anti-gaming; no global score | — |
| MODR-01 | Report, block, mute, ban, slow mode | MISSING | none | 8 | Report, block, mute, ban, slow mode | — |
| MODR-02 | Default `REQUEST_TO_BUILD` | MISSING | none | 3 | Default `REQUEST_TO_BUILD` | — |
| MODR-03 | Queue, freeze, tombstone, audit | MISSING | none | 8 | Queue, freeze, tombstone, audit | — |
| SEC-01 | RLS on every tenant table + CI matrix | PARTIAL | security-tested | 1 | Matrix green + DEFINER hardened (`0009_definer_hardening.sql`). Remaining: shared-role GUC impersonation (inherent; JWT/SET ROLE later), product E2E, every policy vs domain enum. **Not** fully security-tested/DONE. | `packages/server/tests/rls-matrix.pg.test.ts`; `packages/server/tests/pg/*.pg.test.ts`; `.github/workflows/ci.yml` integration job (blocking `RLS matrix` step) |
| SEC-02 | HMAC, idempotency, rate, CSP, redact | FAIL | implemented | 0+8 | Wave 0 landed HMAC verify, body-hash webhook idempotency, sign-in rate limit, CSP headers. Remaining: sanitize + redaction + product-wide rate + production-proven path | — |
| I18N-01 | EN+ES strings; timezone | FAKE | implemented | 6 | EN+ES all v1 strings; timezone | — |
| ACCS-01 | WCAG 2.2 AA + axe + keyboard | MISSING | none | 8 | axe + keyboard docs | — |
| PERF-01 | Budgets + virtualization + measurement | MISSING | none | 8 | Budgets + virtualization + measurement | — |
| OPS-01 | One-command local app | PARTIAL | implemented | 1 | `dev:services`, `db:reset`, `seed` (PgApp + file) exist. Still not a polished one-command product store | `scripts/dev-services.mjs`; `scripts/db-reset.mjs`; `scripts/seed.mjs`; `packages/config/tests/config.test.ts` |
| OPS-02 | Integrated runner:dev + pair | FAIL | implemented | 4 | `pnpm runner:dev` + `cargo run -p runner-cli -- pair` integrated | — |
| OPS-03 | Deep §40 seed + assets | PARTIAL | implemented | 6+9 | Deep §40 seed + assets | — |
| OPS-04 | Runbooks verified on real infra | PARTIAL | implemented | 8 | Runbooks verified against real infra | — |

---

## Scenarios A–G (product bar)

In-memory Vitest results are **not** §47 acceptance. Full write-up: [completion-report.md](./completion-report.md).

| Scenario | Vitest (file + `TEST_PG=1`) | Product (unified §6) |
| --- | --- | --- |
| A Public contribution | PASS (`scenarios.test.ts` via `createTestApp()`) | **FAIL** (no Playwright / edge) |
| B Bait-and-switch | PASS | **PARTIAL** |
| C Private startup | PASS | **FAIL** |
| D Free limits | PASS | **PARTIAL** |
| E Provider limit | PASS | **PARTIAL** |
| F Build Jam | PASS | **FAIL** |
| G Security | PASS | **FAIL** |

Playwright A–G against Postgres: **0 / 7**.

---

## How this file may be updated

1. Copy Estado from a new unified audit only if the worse-wins rule still holds.
2. Raise Taxonomy only when the next ladder rung is evidenced.
3. Add a Cited test before any future `[x]`.
4. 100% means unified plan §11 + this table all DONE (not PARTIAL) + A–G product E2E PASS.
