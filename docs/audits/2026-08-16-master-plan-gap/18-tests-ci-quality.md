# Auditor 18 — Tests / CI / quality gates

**Area:** Tests / CI / quality gates  
**Overall:** Phase 10 quality gates from §41 / §42 / §48 are largely not implemented. What exists is a real (not empty) Vitest + Rust unit/protocol suite plus two Playwright smokes. Acceptance A–G are in-memory server tests, not E2E. CI is a four-step job that does not enforce format, lint, typecheck, Rust hardening, SQL RLS, Playwright, a11y, visual, or load.

## Inventory

- **48** TypeScript `it`/`test` cases across 19 files
- **35** Rust `#[test]` / `#[tokio::test]`
- No `it.todo`, `skip`, or `FIXME` in test files
- Several package scripts are `echo ok`

### Domain unit (`packages/domain/tests/`, 19 cases)

entitlements (4), visibility (3), capabilities (1), pledge-lease (4), properties (5 mixed — 2 real fast-check, 3 ordinary loops), rls (2 — TS predicate + SQL text grep).

### Server “integration” (`packages/server/tests/`, 12 cases)

File-backed `MultiplayerApp` + `seedApp()`. No Postgres client in `packages/`. scenarios A–G (7) + authorization (5).

### Adapter / protocol unit

billing webhook (1), github webhook (2), storage (1), realtime (1), image-gen (1), runner-protocol adapter (2).

### Edge worker (`apps/edge/test/`, 7 cases) — **not in CI**

pair, heartbeat, single-use lease, replay 409, cancel, pairing expiry, revoked/deploy deny, event dedup, secret-in-payload reject.

### Playwright (`tests/e2e/smoke.spec.ts`, 2 cases)

Landing heading “join a project” (wrong vs spec), Explore, Neon Colony visible, Project Aster count 0. No auth, no A–G, no screenshots, no axe. Config: Chromium-default, `trace: 'off'`.

### Rust (35 tests, real)

runner-protocol 9, runner-core 18, sandbox 4, codex-adapter 3, runner-desktop 1, runner-cli **0**. `LeaseExpired` unused/untested. `resume` / `capability_report` untested.

### Placeholder tests

`packages/auth`, `notifications`, `observability`: `test`/`lint` = `echo ok`. i18n/ui/config/web/runner-cli: soft echoes. **Every package `lint` is `echo 'lint ok'`**. No ESLint/Biome config in the repo.

## Coverage vs §41

| Required class | Status |
| --- | --- |
| 41.1 Unit (state machines, trending, reputation, retention, canonicalize) | Partial / missing several topics |
| 41.2 Property (entitlement combinations, concurrent slots, query-combination visibility, lease-reuse as fc) | Incomplete. Ledger property is tautological |
| 41.3 Database integration | **None against real SQL** |
| 41.4 Runner protocol | Pair/claim/mismatch/cancel/limit/revoke yes. Capability report, disconnect/reconnect, resume, expired lease, TS pledge crypto missing |
| 41.5 Playwright 25 scenarios | **0 of 25**. Smoke covers a sliver of #2 and #21 |
| §47 A–G as product E2E | No. In-memory Vitest with holes (see unified report) |
| 41.6 Visual regression | Smoke only. No `toHaveScreenshot` |
| 41.7 axe / a11y | None |
| 41.8 Load (k6) | None |

`rls.test.ts` reads the migration file and asserts the string does not contain `visibility <> 'PRIVATE'`. Not `SET ROLE` / `auth.uid()`.

`docs/security/rls-policy-matrix.md` lists 8 required automated RLS tests. None run against Postgres.

`docs/operations/database-migrations.md` claims CI applies migrations to empty Postgres. It does not. `pnpm db:reset` only `rm`s `.data`.

## CI truth

Single workflow `.github/workflows/ci.yml` (23 lines). No other workflows. No CodeQL, Dependabot, secret scan, container scan, preview envs, migration job, Playwright install.

Steps: checkout, pnpm 10, node 22, `pnpm install --frozen-lockfile`, `pnpm test:unit`, `pnpm test:integration`, web build, rust-toolchain, `cargo test --workspace` **`continue-on-error: true`**.

| Gate | In CI? | Hard fail? |
| --- | --- | --- |
| Format / lint / typecheck | No | — |
| Rust fmt/clippy | No (`rust:check` unused) | — |
| Rust test | Yes | **No** |
| Unit | Yes | Yes |
| DB migration + RLS | No | — |
| Integration | Yes (file harness) | Yes (not SQL) |
| Web build | Yes | Yes |
| Edge / runner matrix | No | — |
| Playwright / a11y / visual | No | — |
| Dependency review / secret scan / CodeQL | No | — |

`test:unit` omits `apps/edge` (7 real tests), rust, e2e.

Root `package.json` has zero dependencies. Scripts `build`/`test`/`lint`/`typecheck`/`format` invoke `turbo` and `prettier` that are not declared workspace dependencies.

## Known holes

1. Playwright browsers missing (`docs/completion-report.md`). No `npx playwright install` in CI.
2. Cargo hardening: continue-on-error; toolchain unpinned vs workspace `rust-version = "1.75"`; desktop Tauri optional.

Phase 10 self-score marks CI and rust tests done. That overstates CI.

## Gaps for plan

1. Playwright E2E A–G + §41.5 (1–25) against real persistence.
2. Property suite completeness.
3. Postgres integration: migrate-from-zero, constraints, webhook idempotency, outbox retry, keyset pagination, concurrent slot activation.
4. RLS matrix on live SQL (`SET ROLE` / `auth.uid()`).
5. Runner protocol gaps: capability report, reconnect, resume, expired lease, TS pledge crypto.
6. Missing unit topics: trending, reputation, retention, reserved usernames, canonicalize, proposal/task/slot/pledge machines, `assertNoWithdrawal`.
7. Visual regression at 4 viewports.
8. axe / a11y E2E + keyboard docs.
9. Load (k6 or equivalent).
10. CI quality DoD: format, real lint, typecheck, `rust:check` hard fail, edge build, Playwright + install, a11y, visual, dependency review, secret scan, CodeQL, migration job, no continue-on-error.
11. Declare or remove turbo/prettier/linter.
12. Stop treating `echo ok` packages as tests.
13. Align README vs local-dev vs CI vs ops docs.
