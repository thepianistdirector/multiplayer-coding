# Requirements: MULTIPLAYER

**Defined:** 2026-08-16
**Core Value:** Join a project. Bring your skills or your agents. Build something real together — without paying merely to follow, join, read, chat, vote, or accept an invitation.

## v1 Requirements

Requirements for initial release. Each maps to roadmap phases 0–10.

### Identity and authentication

- [ ] **AUTH-01**: User can sign in with GitHub OAuth as the primary method
- [ ] **AUTH-02**: User can sign in with email magic link as a fallback
- [ ] **AUTH-03**: Local mock mode (`AUTH_MODE=local`) signs in documented demo accounts without paid credentials
- [ ] **AUTH-04**: New user completes onboarding including case-insensitive unique username selection against a reserved-name list
- [ ] **AUTH-05**: Session persists across refresh, lists devices/sessions, and supports revocation
- [ ] **AUTH-06**: Sensitive operations require reauthentication
- [ ] **AUTH-07**: Deleted-account workflow and export-request scaffolding exist
- [ ] **AUTH-08**: Auth callbacks validate redirects and do not use a GitHub OAuth user token as a substitute for the GitHub App

### Profiles

- [ ] **PROF-01**: User can maintain avatar, bio, skills, links, and appearance/timezone settings
- [ ] **PROF-02**: Public profile at `/u/[username]` shows verified GitHub identity and evidence-based contributions
- [ ] **PROF-03**: Private-project contributions appear only as anonymized/verified badges when both sides consent
- [ ] **PROF-04**: User can block and mute other users

### Organizations and projects

- [ ] **PROJ-01**: User can create a project with visibility `PUBLIC | UNLISTED | PRIVATE` and kind `OPEN_SOURCE | COMMUNITY_JAM | PRIVATE_COMMERCIAL`
- [ ] **PROJ-02**: Public projects are discoverable; unlisted projects require invite/approval; private projects are invisible to unauthorized viewers
- [ ] **PROJ-03**: Unauthorized requests for a private project return a generic not-found response and do not leak existence via search, OG metadata, errors, analytics, or autocomplete
- [ ] **PROJ-04**: Free personal account can own at most 3 active projects; archived projects do not consume ownership quota
- [ ] **PROJ-05**: Community membership (follow/join/read/chat/vote/accept invite) is free and is not blocked by Builder quota
- [ ] **PROJ-06**: Active Builder participation is entitlement-gated; a project or Organization may sponsor a builder slot so it does not consume the user's external-builder quota
- [ ] **PROJ-07**: Open Source projects require SPDX license selection before external code contributions are accepted
- [ ] **PROJ-08**: Private Commercial projects display configurable ownership/assignment acknowledgement before code submission, labeled for legal review
- [ ] **PROJ-09**: Project membership uses roles OWNER, ADMIN, MAINTAINER, REVIEWER, BUILDER, MEMBER, OBSERVER, SPONSOR mapped to capabilities
- [ ] **PROJ-10**: Every server mutation and RLS policy enforces capabilities; hiding a button is not authorization
- [ ] **ORG-01**: User can create an Organization that owns billing, policies, repositories, Project Runners, and Treasury
- [ ] **ORG-02**: Organization roles ORG_OWNER, ORG_ADMIN, ORG_BILLING_ADMIN, ORG_MEMBER, ORG_GUEST map to capabilities
- [ ] **ORG-03**: Invitees join a private Organization project without buying a personal subscription
- [ ] **ORG-04**: A billing admin cannot read private chat unless separately authorized

### Discovery and public network

- [ ] **DISC-01**: Landing page at `/` uses the specified marketing layout and copy (`Build wild things together.`)
- [ ] **DISC-02**: Explore at `/explore` lists public projects with search, category, open-needs, active-build, and sort controls using cursor pagination
- [ ] **DISC-03**: Search covers public projects, profiles, needs, public tasks, public proposals, releases, and Build Jams via Postgres full-text search
- [ ] **DISC-04**: Trending score uses unique contributors, accepted contributions, releases, proposal participation, meaningful follows, Build Room viewers, and recency decay — not raw message volume
- [ ] **DISC-05**: Public project overview, release pages, profiles, pricing, and security pages exist at the specified routes

### Communication

- [ ] **CHAT-01**: Project workspace uses the four-column shell (rail, project nav, main, context rail) with command palette `⌘/Ctrl+K` and quick switcher `⌘/Ctrl+P`
- [ ] **CHAT-02**: Channels support threads, reactions, mentions, attachments, presence, typing indicators, and human/agent/system author types
- [ ] **CHAT-03**: Messages use client-generated idempotency nonces, soft-delete tombstones, edit history, sanitized markdown, and keyset pagination
- [ ] **CHAT-04**: Private-channel subscription is impossible without RLS authorization
- [ ] **CHAT-05**: Mobile uses bottom navigation and sheets; tablet collapses the context rail

### Governance and work

- [ ] **PROP-01**: Proposal UX separates community sentiment, maintainer decision, resource commitments, and execution readiness
- [ ] **PROP-02**: Votes never directly trigger a run or merge
- [ ] **PROP-03**: Proposal transitions follow the domain machine and persist the exact revision used for a vote or decision
- [ ] **TASK-01**: Tasks support dependencies, labels, assignments, acceptance criteria, list/board views, and the documented status machine
- [ ] **TASK-02**: Editing an execution-relevant field increments `task_revision`, recalculates `task_revision_hash`, and invalidates pending pledges and unused leases
- [ ] **TASK-03**: Task `DONE` requires appropriate evidence or an authorized manual completion reason
- [ ] **SLOT-01**: An Active Build Slot is a parallel workstream and consumes quota only in `ACTIVE`, `PAUSED`, or `IN_REVIEW`
- [ ] **SLOT-02**: Free projects have 5 Active Build Slots; activating a sixth is blocked until a Capacity Pass or plan upgrade
- [ ] **SLOT-03**: Quota check and slot activation occur in one transaction (or equivalent advisory lock)

### Runners, pledges, and execution

- [ ] **RUNR-01**: User can register and pair a Personal Runner via short-lived hashed pairing code; private key stays in the OS keychain
- [ ] **RUNR-02**: Eligible plans can register a Project Runner whose credentials remain on the organization machine
- [ ] **RUNR-03**: Runner reports only non-sensitive capabilities and never uploads provider tokens, home paths, or environment variables
- [ ] **RUNR-04**: Default runner policy is conservative (restricted projects, network, duration, auto-start, and kill switch)
- [ ] **PLED-01**: Contributor can offer a signed pledge for an exact task revision hash from a registered runner
- [ ] **PLED-02**: Maintainer acceptance creates an audit event and, when capacity exists, an immutable Execution Manifest and single-use lease
- [ ] **PLED-03**: Auto-start occurs only when pledge, hash, acceptance, policy, quotas, and runner online state all match
- [ ] **EXEC-01**: Lease is opaque, hashed server-side, single-use, short-lived, revocable, and runner-bound
- [ ] **EXEC-02**: Replayed or mismatched leases fail (`LEASE_REPLAY` / `MANIFEST_MISMATCH`)
- [ ] **EXEC-03**: Build Room streams normalized events; hidden model reasoning is never stored or displayed
- [ ] **EXEC-04**: Provider limit sets run to `BLOCKED_PROVIDER_LIMIT`, preserves checkpoint, and never bypasses the provider
- [ ] **EXEC-05**: Success path runs required tests, pushes a branch/fork, and opens a draft PR; failure never marks the task done
- [ ] **EXEC-06**: Simulated Codex adapter exercises the full automated-run UX without paid credentials

### GitHub

- [ ] **GHUB-01**: GitHub App installation connects one or more repositories with least-privilege permissions
- [ ] **GHUB-02**: Webhooks verify signatures, store delivery IDs, and process side effects idempotently
- [ ] **GHUB-03**: Personal Runner Git uses local `git`/`gh` credentials; the platform never receives the local token
- [ ] **GHUB-04**: Project Runner may receive a short-lived installation token only in memory via the encrypted lease
- [ ] **GHUB-05**: PR review UI caches GitHub data but never pretends a review succeeded before GitHub confirms
- [ ] **GHUB-06**: `GITHUB_MODE=mock` supports deterministic fixtures for local development and tests
- [ ] **GHUB-07**: Default agent result is never auto-merged and never auto-deployed to production

### Billing, entitlements, and Treasury

- [ ] **BILL-01**: `resolveEntitlements(subject, activeGrants, planDefinitions, now)` is a pure deterministic domain function
- [ ] **BILL-02**: Free, Builder Plus, Free Project, Project Boost, Project Scale, and Capacity Pass limits match the entitlement tables
- [ ] **BILL-03**: Downgrade does not delete user or project data; over-quota new actions are blocked with a resolution flow
- [ ] **BILL-04**: Lemon Squeezy adapter supports subscriptions, Capacity Pass, portal, cancellation/grace, failed payment, and webhook reconciliation
- [ ] **BILL-05**: `BILLING_MODE=mock` supports fixtures without paid credentials
- [ ] **TRES-01**: Project Treasury is an append-only non-withdrawable `BUILD_CREDIT` ledger in integer micro-units
- [ ] **TRES-02**: Sponsorship language is non-equity; there is no withdrawal endpoint
- [ ] **TRES-03**: Administrative ledger adjustments require a reason and an audit event

### Build Jams

- [ ] **JAM-01**: Authorized sponsor or platform admin can create a Build Jam with dates, tracks, rules, branding, capacity grants, rubric, and prize information
- [ ] **JAM-02**: Users form teams or join Jam projects for free and receive temporary entitlements only for valid dates
- [ ] **JAM-03**: Submissions point to a release, demo, repository, and project activity record
- [ ] **JAM-04**: Judges score against the declared rubric; results publish to a public gallery
- [ ] **JAM-05**: Temporary grants expire without deleting project data; prize fulfillment remains outside the v1 Treasury

### Notifications, reputation, and moderation

- [ ] **NOTF-01**: Inbox filters mentions, replies, invitations, roles, proposals, pledges, runner/run events, PR review, Jam deadlines, billing, and moderation
- [ ] **NOTF-02**: Users can set per-category preferences, project mute, digest frequency, and mark read/archive
- [ ] **NOTF-03**: Transactional email exists for the documented templates and never includes private task/message content unless explicitly opted in
- [ ] **REPU-01**: Reputation is projected from accepted outcomes with anti-gaming rules; no hidden fraud scores are exposed
- [ ] **MODR-01**: Users can report, block, and mute; projects support bans, slow mode, invite restrictions, and contribution modes
- [ ] **MODR-02**: New public projects default to `REQUEST_TO_BUILD`, not unrestricted agent execution
- [ ] **MODR-03**: Moderator queue, emergency project freeze, content tombstones, and audit trail exist

### Platform quality

- [ ] **SEC-01**: RLS is enabled on every tenant-bearing public table with automated matrix tests including private-project non-enumeration
- [ ] **SEC-02**: Webhook HMAC verification, idempotency, rate limits, CSP, sanitized markdown, and secret redaction are in place
- [ ] **I18N-01**: All v1 user-visible strings exist in English and Spanish; timestamps are UTC with user timezone display
- [ ] **ACCS-01**: Critical routes meet WCAG 2.2 AA with axe checks and documented keyboard tests
- [ ] **PERF-01**: Route-specific bundle budgets, virtualization for long lists, and the documented web performance targets are measured
- [ ] **OPS-01**: Local flow `pnpm install && pnpm dev:services && pnpm db:reset && pnpm seed && pnpm dev` produces a working app
- [ ] **OPS-02**: Runner local flow `pnpm runner:dev` and `cargo run -p runner-cli -- pair` works with the simulated adapter
- [ ] **OPS-03**: Seed data includes the documented demo accounts and the six demo projects plus Agentic Game Jam 2026
- [ ] **OPS-04**: Production deployment, migration, backup, runner-release, webhook reconciliation, and cost-control runbooks exist

## v2 Requirements

Deferred. Interfaces may exist; implementations must not ship in v1.

### Future execution

- **EXEC-V2-01**: Managed cloud agents behind `RunnerExecutionBackend`
- **EXEC-V2-02**: Additional `AgentAdapter` providers beyond Codex
- **CHAT-V2-01**: Durable Object project-room transport if Supabase Realtime limits are measured
- **JOBS-V2-01**: Cloudflare Queues replacing the Postgres outbox drainer
- **AUTH-V2-01**: Passkey/WebAuthn if the implementation remains stable

### Explicitly later products

- Native Git hosting
- Native voice/video and meeting transcription
- Auto-merge and production auto-deploy
- Full browser IDE
- Native mobile applications
- Open compute marketplace

## Out of Scope

| Feature | Reason |
|---------|--------|
| Charge to follow, join, read, chat, vote, or accept an invite | Core product promise: joining is free |
| Store ChatGPT cookies, Codex tokens, Personal Runner API keys, SSH keys, or local GitHub credentials on the host | Local-first credential isolation |
| Automatic execution from a chat message, poll, or unsigned task | Approval-native automation |
| Auto-merge to a protected default branch | GitHub remains source of truth; humans review |
| Automatic production deployment | v1 result is a draft PR |
| Equity, tokens, yield, tradable balances, cash withdrawal | Not an investment product |
| Transfer/resale of personal AI subscription quotas | Legal and trust risk |
| Raster Image Gen screenshots as the product UI | Generated images are design references only |
| Reward message count, raw generated code, or raw PR count | Measure accepted outcomes |

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| AUTH-01 | Phase 1 | Pending |
| AUTH-02 | Phase 1 | Pending |
| AUTH-03 | Phase 1 | Pending |
| AUTH-04 | Phase 1 | Pending |
| AUTH-05 | Phase 1 | Pending |
| AUTH-06 | Phase 1 | Pending |
| AUTH-07 | Phase 1 | Pending |
| AUTH-08 | Phase 1 | Pending |
| PROF-01 | Phase 1 | Pending |
| PROF-02 | Phase 2 | Pending |
| PROF-03 | Phase 8 | Pending |
| PROF-04 | Phase 10 | Pending |
| PROJ-01 | Phase 1 | Pending |
| PROJ-02 | Phase 1 | Pending |
| PROJ-03 | Phase 1 | Pending |
| PROJ-04 | Phase 7 | Pending |
| PROJ-05 | Phase 1 | Pending |
| PROJ-06 | Phase 7 | Pending |
| PROJ-07 | Phase 1 | Pending |
| PROJ-08 | Phase 8 | Pending |
| PROJ-09 | Phase 1 | Pending |
| PROJ-10 | Phase 1 | Pending |
| ORG-01 | Phase 1 | Pending |
| ORG-02 | Phase 1 | Pending |
| ORG-03 | Phase 8 | Pending |
| ORG-04 | Phase 1 | Pending |
| DISC-01 | Phase 2 | Pending |
| DISC-02 | Phase 2 | Pending |
| DISC-03 | Phase 2 | Pending |
| DISC-04 | Phase 2 | Pending |
| DISC-05 | Phase 2 | Pending |
| CHAT-01 | Phase 2 | Pending |
| CHAT-02 | Phase 2 | Pending |
| CHAT-03 | Phase 2 | Pending |
| CHAT-04 | Phase 2 | Pending |
| CHAT-05 | Phase 2 | Pending |
| PROP-01 | Phase 3 | Pending |
| PROP-02 | Phase 3 | Pending |
| PROP-03 | Phase 3 | Pending |
| TASK-01 | Phase 3 | Pending |
| TASK-02 | Phase 3 | Pending |
| TASK-03 | Phase 3 | Pending |
| SLOT-01 | Phase 3 | Pending |
| SLOT-02 | Phase 7 | Pending |
| SLOT-03 | Phase 3 | Pending |
| RUNR-01 | Phase 5 | Pending |
| RUNR-02 | Phase 8 | Pending |
| RUNR-03 | Phase 5 | Pending |
| RUNR-04 | Phase 5 | Pending |
| PLED-01 | Phase 5 | Pending |
| PLED-02 | Phase 5 | Pending |
| PLED-03 | Phase 5 | Pending |
| EXEC-01 | Phase 5 | Pending |
| EXEC-02 | Phase 5 | Pending |
| EXEC-03 | Phase 5 | Pending |
| EXEC-04 | Phase 5 | Pending |
| EXEC-05 | Phase 5 | Pending |
| EXEC-06 | Phase 5 | Pending |
| GHUB-01 | Phase 4 | Pending |
| GHUB-02 | Phase 4 | Pending |
| GHUB-03 | Phase 6 | Pending |
| GHUB-04 | Phase 8 | Pending |
| GHUB-05 | Phase 4 | Pending |
| GHUB-06 | Phase 4 | Pending |
| GHUB-07 | Phase 4 | Pending |
| BILL-01 | Phase 7 | Pending |
| BILL-02 | Phase 7 | Pending |
| BILL-03 | Phase 7 | Pending |
| BILL-04 | Phase 7 | Pending |
| BILL-05 | Phase 7 | Pending |
| TRES-01 | Phase 7 | Pending |
| TRES-02 | Phase 7 | Pending |
| TRES-03 | Phase 7 | Pending |
| JAM-01 | Phase 9 | Pending |
| JAM-02 | Phase 9 | Pending |
| JAM-03 | Phase 9 | Pending |
| JAM-04 | Phase 9 | Pending |
| JAM-05 | Phase 9 | Pending |
| NOTF-01 | Phase 2 | Pending |
| NOTF-02 | Phase 10 | Pending |
| NOTF-03 | Phase 10 | Pending |
| REPU-01 | Phase 10 | Pending |
| MODR-01 | Phase 10 | Pending |
| MODR-02 | Phase 3 | Pending |
| MODR-03 | Phase 10 | Pending |
| SEC-01 | Phase 1 | Pending |
| SEC-02 | Phase 10 | Pending |
| I18N-01 | Phase 10 | Pending |
| ACCS-01 | Phase 10 | Pending |
| PERF-01 | Phase 10 | Pending |
| OPS-01 | Phase 0 | In Progress |
| OPS-02 | Phase 5 | Pending |
| OPS-03 | Phase 0 | In Progress |
| OPS-04 | Phase 10 | Pending |

**Coverage:**
- v1 requirements: 88 total
- Mapped to phases: 88
- Unmapped: 0

---
*Requirements defined: 2026-08-16*
*Last updated: 2026-08-16 after initial definition*
