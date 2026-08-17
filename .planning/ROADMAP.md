# Roadmap: MULTIPLAYER

## Overview

Build the complete v1 product in eleven sequential phases (0–10). Phase 0 establishes the monorepo, ADRs, domain glossary, and design system. Phases 1–3 deliver a secure multi-tenant community with real persistence. Phases 4–6 connect GitHub and local runners. Phases 7–9 add entitlements, private Organizations, and Build Jams. Phase 10 hardens trust, accessibility, observability, and release.

## Phases

- [ ] **Phase 0: Repository audit and design** — Tooling, ADRs, domain machines, design references, and status
- [ ] **Phase 1: Identity, database, and tenant security** — Auth, profiles, orgs/projects, RLS, capabilities
- [ ] **Phase 2: Public network and project shell** — Landing, Explore, channels, responsive shell, inbox basics
- [ ] **Phase 3: Governance and work** — Proposals, tasks, revisions, Build Slots, resource pledges
- [ ] **Phase 4: GitHub** — App, webhooks, PR/check/release surfaces, mock mode
- [ ] **Phase 5: Runner protocol and simulated execution** — Pairing, pledges, leases, Build Room, simulated adapter
- [ ] **Phase 6: Real Codex adapter** — Local Codex, sandbox, provider limits, draft PR completion
- [ ] **Phase 7: Billing and Treasury** — Plans, entitlements, Lemon Squeezy, Capacity Pass, ledger
- [ ] **Phase 8: Private startups and Project Runners** — Org portfolio, privacy proofs, sponsored slots
- [ ] **Phase 9: Build Jams** — Directory, teams, grants, judging, gallery
- [ ] **Phase 10: Trust, polish, and release** — Moderation, reputation, a11y, load, deploy

## Phase Details

### Phase 0: Repository audit and design
**Goal**: A coherent monorepo, recorded architecture decisions, domain types/state machines, design-system direction, and an honest implementation-status checklist.
**Depends on**: Nothing (first phase)
**Requirements**: OPS-01, OPS-03
**Success Criteria** (what must be TRUE):
  1. `pnpm` workspace, Turborepo, and TypeScript strict baseline exist
  2. ADRs 0001–0009 and product/architecture/security/operations docs exist
  3. Domain glossary, capabilities, visibility, and state machines live in `@multiplayer/domain`
  4. Design tokens and visual-QA process are documented; generated references may be partial
**Plans**: 2 plans

Plans:
- [ ] 00-01: Monorepo tooling, domain package, and implementation-status checklist
- [ ] 00-02: ADRs, product/architecture/security/operations documentation, design-system scaffolding

### Phase 1: Identity, database, and tenant security
**Goal**: Durable multi-tenant persistence with Auth, profiles, Organizations, projects, invitations, capabilities, and RLS that cannot enumerate private projects.
**Depends on**: Phase 0
**Requirements**: AUTH-01, AUTH-02, AUTH-03, AUTH-04, AUTH-05, AUTH-06, AUTH-07, AUTH-08, PROF-01, PROJ-01, PROJ-02, PROJ-03, PROJ-05, PROJ-07, PROJ-09, PROJ-10, ORG-01, ORG-02, ORG-04, SEC-01
**Success Criteria** (what must be TRUE):
  1. User can sign in locally with demo accounts and via GitHub OAuth / magic link adapters
  2. User can create public, unlisted, and private projects and Organizations
  3. Unauthorized viewers cannot infer a private project's existence
  4. Capability checks and RLS tests cover the documented role matrix
**Plans**: 3 plans

Plans:
- [ ] 01-01: Supabase schemas, migrations, RLS helpers, and Drizzle access
- [ ] 01-02: Auth, onboarding, profiles, sessions
- [ ] 01-03: Organizations, projects, memberships, invitations, capability enforcement tests

### Phase 2: Public network and project shell
**Goal**: A dark-first social developer product people can browse, join, and talk in.
**Depends on**: Phase 1
**Requirements**: PROF-02, DISC-01, DISC-02, DISC-03, DISC-04, DISC-05, CHAT-01, CHAT-02, CHAT-03, CHAT-04, CHAT-05, NOTF-01
**Success Criteria** (what must be TRUE):
  1. Visitor can explore public projects and open a public project page
  2. Member can join for free and send a channel message that persists and fans out
  3. Private channels are not subscribeable without authorization
  4. Authenticated home and inbox show real project activity
**Plans**: 3 plans

Plans:
- [ ] 02-01: Landing, Explore, search, public project/profile/release/pricing/security routes
- [ ] 02-02: Authenticated shell, channels, threads, reactions, attachments, presence
- [ ] 02-03: Notifications inbox basics and responsive/mobile navigation

### Phase 3: Governance and work
**Goal**: Proposals, tasks, immutable revisions, Active Build Slots, and resource pledges with centralized state machines.
**Depends on**: Phase 2
**Requirements**: PROP-01, PROP-02, PROP-03, TASK-01, TASK-02, TASK-03, SLOT-01, SLOT-03, MODR-02
**Success Criteria** (what must be TRUE):
  1. Maintainer can open a vote, decide, and convert an approved proposal into tasks
  2. Editing an execution-relevant field invalidates existing pledges and unused leases
  3. Activating a Build Slot checks quota in the same transaction
  4. A popular poll cannot start a run or merge
**Plans**: 2 plans

Plans:
- [ ] 03-01: Proposals, options, votes, decisions, resource summaries
- [ ] 03-02: Tasks, revisions/hashes, Build Slots, contribution modes, resources views

### Phase 4: GitHub
**Goal**: GitHub App integration with mock mode, repository sync, and a review surface that treats GitHub as source of truth.
**Depends on**: Phase 3
**Requirements**: GHUB-01, GHUB-02, GHUB-05, GHUB-06, GHUB-07
**Success Criteria** (what must be TRUE):
  1. Project admin can connect repositories through an installation (or mock installation)
  2. Signed webhooks persist deliveries and reconcile PRs, checks, and releases idempotently
  3. Review actions succeed only after GitHub (or the mock) confirms
  4. No path auto-merges or auto-deploys to production
**Plans**: 2 plans

Plans:
- [ ] 04-01: GitHub App client, webhook verification, mock adapter
- [ ] 04-02: Repository links, PR/check/release UI, reconciliation jobs

### Phase 5: Runner protocol and simulated execution
**Goal**: Pair a local runner, sign a pledge, issue a lease, stream a Build Room, and complete a simulated run end to end.
**Depends on**: Phase 4
**Requirements**: RUNR-01, RUNR-03, RUNR-04, PLED-01, PLED-02, PLED-03, EXEC-01, EXEC-02, EXEC-03, EXEC-04, EXEC-05, EXEC-06, OPS-02
**Success Criteria** (what must be TRUE):
  1. User can pair a Personal Runner and see it online
  2. Signed pledge + maintainer acceptance produces a single-use lease that auto-starts when policy allows
  3. Task bait-and-switch invalidates the old pledge; replayed leases fail
  4. Simulated adapter streams Build Room events and opens a mock draft PR
**Plans**: 3 plans

Plans:
- [ ] 05-01: Edge gateway, pairing, heartbeats, lease delivery
- [ ] 05-02: Rust runner-core, CLI, simulated adapter, pledge/manifest/lease protocol
- [ ] 05-03: Build Room UI, cancellation, checkpoint, reconnect, E2E scenario A/B/E

### Phase 6: Real Codex adapter
**Goal**: Detect and run local Codex without extracting credentials; complete a branch/fork and draft PR via local Git.
**Depends on**: Phase 5
**Requirements**: GHUB-03
**Success Criteria** (what must be TRUE):
  1. Runner discovers local Codex and does not upload its credentials
  2. Missing secure mode blocks instead of silently downgrading
  3. Provider limit maps to `BLOCKED_PROVIDER_LIMIT` with a preserved checkpoint
  4. Successful run uses local git/gh and never sends the GitHub token to the platform
**Plans**: 2 plans

Plans:
- [ ] 06-01: Codex app-server adapter and CLI structured-output fallback
- [ ] 06-02: Workspace isolation, Git completion, provider-limit and auth-failure handling

### Phase 7: Billing and Treasury
**Goal**: Configurable plans, deterministic entitlements, Lemon Squeezy (and mock), Capacity Passes, and a non-withdrawable Treasury.
**Depends on**: Phase 3
**Requirements**: PROJ-04, PROJ-06, SLOT-02, BILL-01, BILL-02, BILL-03, BILL-04, BILL-05, TRES-01, TRES-02, TRES-03
**Success Criteria** (what must be TRUE):
  1. Fourth unsponsored owned project and fourth unsponsored Active Builder membership are blocked
  2. Social joins beyond three public communities remain free
  3. Capacity Pass adds 10 slots for 30 days; downgrade does not destroy data
  4. Treasury has no withdrawal endpoint and uses append-only micro-units
**Plans**: 2 plans

Plans:
- [ ] 07-01: Plan tables, entitlement engine, quota meters, property tests
- [ ] 07-02: Lemon Squeezy adapter/mock, Capacity Pass, sponsorship, Treasury UI

### Phase 8: Private startups and Project Runners
**Goal**: Organization-owned private commercial projects with sponsored builder slots and always-on Project Runners.
**Depends on**: Phase 5, Phase 7
**Requirements**: PROF-03, PROJ-08, ORG-03, RUNR-02, GHUB-04
**Success Criteria** (what must be TRUE):
  1. Project Aster is invisible in search, profiles, metadata, and unauthorized APIs
  2. Invitees join without paying; Organization can sponsor their builder slots
  3. Project Runner uses in-memory short-lived installation tokens only
  4. Organization policies, audit, and contribution-term acknowledgements work
**Plans**: 2 plans

Plans:
- [ ] 08-01: Organization portfolio, privacy verification, sponsored slots, contribution terms
- [ ] 08-02: Project Runner registration, org policies, audit export

### Phase 9: Build Jams
**Goal**: Sponsored time-bounded jams with temporary entitlements, submissions, judging, and a public gallery.
**Depends on**: Phase 7
**Requirements**: JAM-01, JAM-02, JAM-03, JAM-04, JAM-05
**Success Criteria** (what must be TRUE):
  1. Users can form a team and create a Jam project for free
  2. Temporary entitlements apply only during valid dates and expire without deleting data
  3. Judges score with the declared rubric and results publish to the gallery
  4. Seed includes Agentic Game Jam 2026
**Plans**: 2 plans

Plans:
- [ ] 09-01: Jam directory/detail, registration, teams, entitlement grants
- [ ] 09-02: Submissions, judging, gallery, management routes, seed jam

### Phase 10: Trust, polish, and release
**Goal**: Moderation, reputation, full notifications, accessibility, visual regression, load evidence, and production runbooks.
**Depends on**: Phases 1–9
**Requirements**: PROF-04, NOTF-02, NOTF-03, REPU-01, MODR-01, MODR-03, SEC-02, I18N-01, ACCS-01, PERF-01, OPS-04
**Success Criteria** (what must be TRUE):
  1. Moderator can report, queue, freeze, and audit abusive content
  2. Reputation updates only after verified outcomes and resists self-accept gaming
  3. EN/ES strings, axe checks, and visual baselines exist for canonical routes
  4. Deployment, backup, runner-release, webhook, and cost-control runbooks match the running system
**Plans**: 3 plans

Plans:
- [ ] 10-01: Moderation, reputation projections, notification preferences and email
- [ ] 10-02: Accessibility, i18n, visual regression, performance budgets, load tests
- [ ] 10-03: Observability, security review, production builds, external-setup checklist

## Progress

**Execution Order:**
Phases execute in numeric order: 0 → 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 0. Repository audit and design | 0/2 | Partial (docs/domain exist; toolchain/status dishonest) | - |
| 1. Identity, database, and tenant security | 0/3 | Prototype in-memory only | - |
| 2. Public network and project shell | 0/3 | Thin routes; not spec-complete | - |
| 3. Governance and work | 0/2 | Domain + in-memory app | - |
| 4. GitHub | 0/2 | HMAC + mock only | - |
| 5. Runner protocol and simulated execution | 0/3 | Three disconnected islands | - |
| 6. Real Codex adapter | 0/2 | Detect + simulate_completion | - |
| 7. Billing and Treasury | 0/2 | Pure entitlements; no live LS | - |
| 8. Private startups and Project Runners | 0/2 | Domain hide; UI leaks | - |
| 9. Build Jams | 0/2 | In-memory; createJam unauth | - |
| 10. Trust, polish, and release | 0/3 | Docs only | - |

Execution order for 100%: waves 0–10 in `docs/reviews/2026-08-16-unified-audit-and-100-plan.md` (ADR 0010). Do not treat in-memory A–G as phase completion.
