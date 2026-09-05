# MULTIPLAYER

## What This Is

MULTIPLAYER is a community-first network where people create public, unlisted, or private projects; coordinate conversations, proposals, tasks, code review, releases, and Build Jams; and contribute human work, local agents, compute, or project funding to build real software together. The primary object is a living project, not a company workspace, chat server, or repository. The hosted platform coordinates work; contributors run agents on Personal Runners or organization-owned Project Runners so ChatGPT cookies, Codex tokens, API keys, SSH keys, and local GitHub credentials never leave the device.

## Core Value

Join a project. Bring your skills or your agents. Build something real together — without paying merely to follow, join, read, chat, vote, or accept an invitation.

## Business Context

- **Customer**: Project owners and Organizations that need more parallel capacity than the free plan; sponsors who fund Capacity Passes or Build Jams. Community members and social participants do not pay to join.
- **Revenue model**: Entitlement-based capacity, not seats. Builder Plus ($9/mo provisional), Project Boost ($15/mo), Project Scale ($39/mo), and one-time Capacity Passes ($10 / 30 days). Lemon Squeezy is the first billing provider.
- **Success metric**: Accepted outcomes — merged or accepted contributions, useful reviews, shipped releases, fulfilled pledges, reliable task completion — not message volume or raw PR count.
- **Strategy notes**: See `docs/product/product-spec.md` and `docs/product/entitlements.md`.

## Requirements

### Validated

(None yet — ship to validate)

### Active

- [ ] Authentication, profiles, Organizations, public/unlisted/private projects, memberships, invitations, and RLS-backed tenant isolation
- [ ] Public Explore/search, project shell with channels/threads/reactions/mentions/presence, notifications inbox
- [ ] Proposals, polls, maintainer decisions, tasks/quests with immutable revisions, Active Build Slots, resource pledges
- [ ] GitHub App integration with mock mode; PR/check/release surfaces; GitHub remains code source of truth
- [ ] Local Personal Runner and Project Runner with signed pledges, immutable manifests, single-use leases, and live Build Rooms
- [ ] Codex local adapter plus a deterministic simulated adapter for local/CI without paid credentials
- [ ] Plans, entitlements, Capacity Passes, sponsorship, and a non-withdrawable Project Treasury
- [ ] Private Organization workflow with sponsored builder slots and Project Runners
- [ ] Sponsored Build Jams with tracks, teams, submissions, judging, and gallery
- [ ] Moderation, reputation evidence, accessibility, i18n (EN complete, ES complete), observability, and production deployment

### Out of Scope

- Native Git hosting — GitHub remains authoritative for repos, branches, commits, PRs, reviews, checks, and releases
- Native video conferencing, voice rooms, meeting recording/transcription, or autonomous interpretation of meetings as executable instructions
- Managed cloud agents and Claude subscription automation
- Transfer or resale of ChatGPT, Claude, Cursor, or other personal subscription quotas
- Equity, revenue-sharing tokens, cryptocurrency, withdrawable wallet balances, or an internal securities marketplace
- Open compute marketplace
- Production auto-deploy and auto-merge to a protected default branch
- Full browser IDE
- Native mobile applications

## Context

The repository is a pnpm + Turborepo monorepo (`multiplayer`, Node.js >= 20.11.0, `pnpm@10.0.0`). TypeScript is strict (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`). The intended layout is `apps/web` (Next.js App Router), `apps/edge` (Cloudflare Worker + Durable Objects), `apps/runner-cli` and `apps/runner-desktop` (Rust core + Tauri), `crates/*`, and `packages/*` for domain, contracts, billing, GitHub, storage, realtime, and UI.

Current tree (2026-08-16 audit): monorepo with `apps/web`, `apps/edge`, crates, and packages. Runtime is file-backed `MultiplayerApp` (~20% vs master plan). Apps/crates are not empty, but Postgres/RLS, live adapters, and runner integration are not product-complete. See `docs/reviews/2026-08-16-unified-audit-and-100-plan.md`.

Local mock mode must work without paid credentials (`GITHUB_MODE=mock`, `BILLING_MODE=mock`, `STORAGE_MODE=local`, `AUTH_MODE=local`, `PERSISTENCE_MODE=file`). Authoritative product specification: `MULTIPLAYER_COMPREHENSIVE_CODEX_BUILD_PROMPT.md`.

## Constraints

- **Product**: Joining is free. Community membership is separate from Active Builder participation and project ownership.
- **Security**: Hosted platform must not receive or store ChatGPT session cookies, Codex tokens, Personal Runner API keys, SSH private keys, local GitHub credentials, browser credentials, or unrestricted filesystem access.
- **Authorization**: Capability-based internally. Roles map to capabilities. Hiding a UI control is not authorization. Every mutation and RLS policy must enforce capabilities.
- **Execution**: Automatic agent execution requires an immutable task revision, acceptance criteria, signed pledge, exact manifest hash, maintainer acceptance, single-use expiring lease, and a runner policy that permits the scope. Task mutation invalidates pledges and unused leases.
- **Code**: No automatic merge to a protected default branch and no automatic production deployment in v1. Default agent result is a branch, commit, checks, and a draft PR.
- **Money**: Treasury is a non-withdrawable `BUILD_CREDIT` ledger. No equity, tokens, yield, tradable balances, or cash withdrawal.
- **Cost**: Do not pay for user model inference in v1. Local-first execution. Replaceable adapters (`RealtimeTransport`, `ObjectStore`, `BillingProvider`, `AgentAdapter`, `RunnerExecutionBackend`, `JobQueue`, `AnalyticsSink`).
- **Stack**: Next.js App Router, React, TypeScript, Tailwind + design tokens, Zod, TanStack Query, Supabase Postgres + Auth + RLS, Cloudflare R2, Cloudflare Worker/Durable Objects for the runner gateway, Lemon Squeezy, Rust runner-core.
- **Quality**: WCAG 2.2 AA. English complete; Spanish complete for all v1 strings. Formatting, lint, typecheck, Rust checks, unit, integration, E2E, accessibility, and production builds must pass before completion.

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Supabase Postgres + RLS as tenant record | Low-cost beta, end-to-end tenant enforcement, SQL migrations authoritative | Accepted (ADR 0001); **not implemented** — file JSON is the runtime |
| Sequence to 100% (ADR 0010) | Full master plan remains the destination; execute waves 0–10 slice-first | Accepted 2026-08-16 |
| GitHub remains code source of truth | Do not build native Git hosting in v1; preserve a Wave 4 portability seam | Accepted 2026-08-22 (ADR 0011) |
| Supabase Realtime for chat; Cloudflare DO gateway for runners | Chat is cost-efficient on Supabase; runner events are bursty and long-lived | — Pending |
| Local-first runner execution | Keep model credentials and Git credentials on the device | — Pending |
| Signed pledge / immutable manifest / single-use lease | Prevent bait-and-switch and unauthorized remote execution | — Pending |
| R2 for artifacts and raw logs | Keep large unstructured data out of Postgres | — Pending |
| Entitlement monetization, not seats | Joining is free; charge for parallel capacity | — Pending |
| No managed compute in v1 | Cost and credential isolation; keep interfaces for later | — Pending |
| Image generation is design reference only | Generated rasters must not ship as interactive UI | — Pending |

---
*Last updated: 2026-08-22 after ADR 0011 owner decision*
