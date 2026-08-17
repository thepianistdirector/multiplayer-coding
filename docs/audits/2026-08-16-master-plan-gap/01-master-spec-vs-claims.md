# Auditor 01 — Master spec inventory vs status claims

**Area:** Master spec inventory vs status claims  
**Overall:** The repo is a file-backed vertical-slice prototype with real domain rules and many routes, but it is not a complete v1 and not an empty Phase 0. `implementation-status.md` / `completion-report.md` overclaim “shipped,” while GSD `STATE.md` / `ROADMAP.md` underclaim 0% / empty apps.

## Authority conflicts

- **Master §0 + §48 vs `docs/implementation-status.md` + `docs/completion-report.md`** — Master wins. §0: “Do not claim completion for any flow that has not been exercised.” §48: “The final completion report is honest.” Status claims “Runnable local v1” with Phases 0–9 fully checked. Completion report claims A–G passed. Those A–G “passes” are in-memory Vitest against `MultiplayerApp`, not persisted/authorized product E2E (`packages/server/tests/scenarios.test.ts`).
- **Master §46 / `.planning/ROADMAP.md` vs `.planning/STATE.md` + `.planning/PROJECT.md`** — Master + ROADMAP win for *what must be built*. STATE/PROJECT lose as *current-tree truth*. STATE / PROJECT say apps/crates/migrations/tests are empty and progress is 0%. That is false: `apps/web` has ~97 TS/TSX files, `crates/*` has Rust sources, `supabase/migrations/0001_init.sql` exists, tests exist under `packages/*/tests` and `tests/e2e`.
- **GSD ROADMAP 0/26 plans vs implementation-status 11 phases checked** — Master wins. ROADMAP is honest *GSD process* (no `.planning` plans executed). It is not honest *product inventory*. Implementation-status is the inverse: it treats a prototype as shipped phases.
- **`docs/product/visual-qa.md` + `design/screen-manifest.json` vs disk** — Master §30/§46 Image Gen artifacts win. Manifest lists `01-explore.jpg` and 12 other rasters. Repo has zero image files. Only `design/generated/01-explore.meta.json` exists.
- **CI vs completion-report Rust claim** — Master §0 and §48 Quality win. `.github/workflows/ci.yml`: `cargo test --workspace` has `continue-on-error: true`. Completion report claims cargo tests green. That is an unverified/overclaimed quality gate.

## Extracted authority lists

### Section 2 — non-negotiable principles

1. Community-first, private-capable (public growth; private existence hidden).
2. Joining is free. Separate community vs Active Builder vs ownership.
3. Local-first execution; host must not store ChatGPT cookies, Codex tokens, Personal Runner API keys, SSH keys, local GitHub creds, browser creds, unrestricted FS.
4. Approval-native: immutable revision + criteria + signed pledge + manifest hash + maintainer accept + single-use lease + permitting policy; task change invalidates.
5. GitHub is code source of truth; no native Git hosting.
6. No auto-merge / no production auto-deploy; default result is draft PR.
7. No investment product (no equity/tokens/yield/tradable balances/cash withdrawal).
8. Measure accepted outcomes, not activity volume.

### Section 9 — must NOT be built in v1

Native Git hosting; native video; native voice rooms; meeting recording/transcription; autonomous meeting→executable; managed cloud agents; Claude subscription automation; resale of ChatGPT/Claude/Cursor quotas; equity; revenue-sharing tokens; cryptocurrency; withdrawable wallets; open compute marketplace; production auto-deploy; auto-merge; full browser IDE; native mobile apps.

### Section 8 — v1 scope (compressed)

Auth/profiles; Explore/search; PUBLIC/UNLISTED/PRIVATE; orgs/invites; membership/roles/sponsored slots; Discord-like shell; overview/needs/activity/contributors/releases; proposals/votes/decisions/resources; tasks+revisions; Build Slots+quotas; Personal + Project Runners; Codex adapter; signed pledges; manifests+leases; Build Rooms; run events/logs/checkpoints/artifacts/cancel/timeout/provider-limit; GitHub App+sync+PR/checks/releases; Treasury; plans/entitlements/Capacity Pass; Jams; notifications/inbox; reputation; moderation/block/report/audit; responsive web; installable runner CLI/desktop; docs/deploy/seed/tests/observability.

## Phase deliverables (0–10)

Verdict = auditor truth after file scan. “Claimed” = `docs/implementation-status.md` checkboxes.

### Phase 0 — PARTIAL

Claimed almost all `[x]`, except Storybook admitted missing.

| Deliverable | Verdict | Evidence |
| --- | --- | --- |
| inspect repository | PARTIAL | Status file exists; honesty fails §0 |
| establish monorepo/tooling | VERIFIED_DONE | `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`, `Cargo.toml` |
| create ADRs and status document | PARTIAL | ADRs `0001`–`0009` exist; status overclaims |
| domain glossary and state machines | VERIFIED_DONE | `packages/domain/src/state-machines.ts` |
| Image Gen design artifacts | MISSING rasters / PARTIAL prompts | **0** jpg/png; `design/screen-manifest.json` lists 13 absent files |
| base design system and Storybook | PARTIAL / MISSING | Tokens exist. `packages/ui` is colors + `cx`. No Storybook |

### Phase 1 — PARTIAL

| Deliverable | Verdict | Evidence |
| --- | --- | --- |
| Supabase local setup | PARTIAL | `supabase/config.toml` exists; app never uses Postgres (`apps/web/lib/app-instance.ts` file JSON) |
| migrations | PARTIAL | `0001_init.sql` — 14 tables. Master §13.2 requires ~80+ entities |
| Auth | PARTIAL | Local demo sign-in exists. `/auth/callback` is a placeholder. `packages/auth` re-exports capabilities |
| profiles | PARTIAL | Seed users + `/u/[username]`. Settings profile is a one-line stub |
| Organizations/projects/memberships | PARTIAL | File-store models + create/join |
| RLS and capability system | PARTIAL | Capabilities in domain. SQL: RLS on 5 tables; **one** policy `projects_select` |
| invitations | PARTIAL | `inviteToProject` / `acceptInvite` in server; no 30-user C coverage |
| tests | PARTIAL | File-backed harness. No live `auth.uid()` RLS suite |

### Phase 2 — PARTIAL

Landing/explore exist but not full §29. Search is project-name only. Channel post works. Thread page is stub. No reactions/mentions/attachments. No command palette. Inbox lists notifications. No mobile bottom nav.

### Phase 3 — PARTIAL

Working vote/decide/convert. Task list/detail + pledge form. `updateTask` invalidates pledges. Resource pledges missing. Resources page is empty chrome.

### Phase 4 — PARTIAL

Adapter mock only. HMAC verify + webhook route. No durable delivery table. PR page is copy + local approve. No auto-merge / no auto-deploy holds.

### Phase 5 — PARTIAL

Edge pairing/leases exist, not wired as web runtime. Simulated adapter unit-tested. Build Room is event list + “Start simulated runner”. Accept issues lease, does not auto-start. Playwright smoke only.

### Phase 6 — PARTIAL

Codex detect crate exists. Product path is simulated. `completeSimulatedRun` invents branch + mock PR. No local git/gh.

### Phase 7 — PARTIAL

Plan definitions + entitlement engine unit-tested. Lemon Squeezy is mock HMAC. Treasury `assertNoWithdrawal` exists. Billing UI is boilerplate stubs.

### Phase 8 — PARTIAL

Org portfolio lists projects. Search hide + `getPublicProject` throw. No OG/metadata tests. Policies/audit/contribution terms are stubs.

### Phase 9 — PARTIAL

`/jams` and detail exist. Manage pages are title-only. Seed jam exists. Scenario F uses existing Pixel Commons.

### Phase 10 — PARTIAL (mostly missing polish)

Production build/CI/docs claimed. All `/admin/*` heading-only. Reputation formula unused. No axe, no visual baselines, no k6. Completion report is not honest.

## Scenarios A–G

Authority: master L3910 — “not complete until these scenarios pass with **real persistence and authorization**.”

What exists: `packages/server/tests/scenarios.test.ts` (in-memory). Playwright: 2 smoke tests.

- **A** — Unit path exists. Signature is `'signed-by-runner'`. Accept issues lease only. Mock GH PR. No contribution history on profile.
- **B** — Hash change invalidates pledge + unused lease. UI explains. Accept still rendered for INVALIDATED.
- **C** — Search hide + 1 invite. No 30 users. No metadata/OG. File store not RLS.
- **D** — 4th project / 4th builder / 5 slots tested. No archive/upgrade UI. 30-day expiry not asserted.
- **E** — `BLOCKED_PROVIDER_LIMIT` + checkpoint in unit. No UI for wait / other pledge / new route.
- **F** — Seed jam + register existing project. No create jam project. Rubric is a string.
- **G** — Private hide + forged webhook + lease replay. No attachment quarantine. RLS is SQL text match, not live Postgres.

## Definition of Done

### Product

| Item | Label |
| --- | --- |
| Every v1 route exists and is connected through navigation | PARTIAL — many title-only |
| Core workflows use real database state | MISSING — file JSON |
| Public, unlisted, and private modes work | PARTIAL |
| No user charged merely to join | VERIFIED_DONE (logic) |
| Quotas and sponsorship rules enforced | VERIFIED_DONE (unit) |
| Build Room and runner simulation E2E | PARTIAL |
| Real Codex adapter implemented and documented | PARTIAL |
| GitHub App with mock/test mode | PARTIAL |
| Billing adapter with webhook fixtures | PARTIAL |
| Build Jam E2E | PARTIAL |

### UI

Canonical screens / one design system: PARTIAL. Image Gen rasters: MISSING. Visual baselines: MISSING. No default shadcn: VERIFIED_DONE (absence).

### Architecture

Migrations complete: MISSING (14/80+). RLS on tenant tables: MISSING. Domain state machines: VERIFIED_DONE. Outbox unused. Adapters replaceable in shape.

### Quality

E2E A–G: MISSING. Accessibility: MISSING. Rust CI: WEAK (`continue-on-error`). Completion report honest: MISSING.

## Out of scope violations

None. No native Git, video, managed agents, equity, withdraw, browser IDE, mobile, auto-merge, auto-deploy.

## Gaps for plan

| Pri | Gap | Acceptance | Phase |
| --- | --- | --- | --- |
| P0 | Status/completion docs violate honesty | Checkboxes match exercised behavior | 0 |
| P0 | Core workflows not on a real database | `PERSISTENCE_MODE=postgres` used by web | 1 |
| P0 | Schema/RLS far short of §13 | All tenant tables + live role-matrix | 1 |
| P0 | A–G not product E2E | Playwright with auth + persistence | 5–10 |
| P0 | Attachment quarantine missing | Dangerous attachment not rendered | 2 / 10 |
| P0 | Private existence leak untested | Search, OG, errors, autocomplete, API | 1 / 8 |
| P1 | Discord-like shell incomplete | Threads, reactions, mentions, ⌘K, mobile nav | 2 |
| P1 | Resource pledges missing | Create/list; votes still cannot start a run | 3 |
| P1 | GitHub is mock-only | Connect repo, persist deliveries, reconcile | 4 |
| P1 | Runner does not auto-start; Build Room not live | Accept → claim → stream → reconnect | 5 |
| P1 | Codex completion is simulated | Local git/gh draft PR | 6 |
| P1 | Billing/settings/admin are stubs | Working stores | 7, 10 |
| P2 | Visual / axe / load / CI rust gate | Baselines, axe, k6, hard-fail cargo | 10 |
