# MASTER CODEX BUILD PROMPT
## MULTIPLAYER — Community-First Human + Agent Project-Building Network

## 0. EXECUTION COMMAND

You are operating as the principal product engineer, staff software architect, security architect, product designer, UX engineer, DevOps engineer, QA lead, and release owner for this repository.

Build the complete production-grade product described below end to end. Do not merely summarize the specification, return a plan, create disconnected mockups, or implement a single landing page. Inspect the existing repository, preserve useful work, repair broken work, and then implement the complete system in coherent vertical slices until every required acceptance scenario works.

Do not ask the user clarifying questions. Resolve any unspecified implementation detail using the defaults in this document. Record meaningful architectural decisions in ADRs, but do not stop after writing documentation. Every planning artifact must be followed by implementation.

Operate under these rules:

1. Build working software, not a concept demo.
2. Keep the repository runnable after every major phase.
3. Use real persistence, authorization, state transitions, quotas, integrations, tests, and error states.
4. Do not fake critical flows with static arrays or hard-coded front-end state.
5. Do not leave `TODO`, `FIXME`, placeholder buttons, dead routes, fake charts, or unimplemented core interactions.
6. External credentials may be absent. In that case, implement the complete adapter, local mock, environment validation, setup documentation, and deterministic test harness. Do not block the rest of the build.
7. Use the latest stable mutually compatible package versions available at execution time and pin exact versions in the lockfile.
8. Prefer simple, observable, replaceable components over clever infrastructure.
9. Optimize for low operating cost before scale, without creating a dead-end architecture.
10. Treat privacy and local credential isolation as product requirements, not later hardening work.
11. Run formatting, linting, type checks, unit tests, integration tests, E2E tests, accessibility tests, and production builds before declaring completion.
12. Continue fixing failures until the required checks pass.

At the beginning:

- Inspect all files, branches, environment examples, package manifests, migrations, and existing UI.
- Create or update `docs/implementation-status.md` with a concise checklist.
- Create the required ADRs under `docs/adr/`.
- Then begin implementation immediately.

At the end, return a concise completion report containing:

- what was built;
- architecture and deployment summary;
- exact local run commands;
- exact environment variables still requiring real credentials;
- demo accounts and seed data;
- test/build results;
- any genuinely external action that cannot be completed from the repository, such as installing a GitHub App in a real organization.

Do not claim completion for any flow that has not been exercised.

---

## 1. PRODUCT DEFINITION

Use `MULTIPLAYER` as the temporary product name. Make it configurable through `NEXT_PUBLIC_APP_NAME`, metadata configuration, email templates, and the runner application so the final brand can be changed without refactoring.

MULTIPLAYER is:

> A community-first multiplayer network where people create public, unlisted, or private projects; coordinate conversations, proposals, tasks, code review, releases, and Build Jams; and contribute human work, local agents, compute, or project funding to build real software, games, open-source tools, research projects, and private startups together.

The product combines the most useful interaction models of community chat, open-source collaboration, issue management, live agent execution, project funding, and hackathons, but it must be an original product rather than a literal clone.

The primary object is a **living project**, not a company workspace, chat server, or repository.

A project may contain:

- a public or private community;
- channels, threads, announcements, and presence;
- one or many connected GitHub repositories;
- proposals and polls;
- maintainer decisions;
- quests/tasks and dependencies;
- Active Build Slots representing parallel workstreams;
- human contributors;
- project agents and personal agents;
- local Personal Runners and organization-owned Project Runners;
- immutable task revisions and execution approvals;
- live build rooms;
- diffs, checks, previews, pull requests, and releases;
- resource pledges;
- a non-withdrawable project credit ledger called the Treasury;
- contribution history and reputation;
- optional participation in sponsored Build Jams.

The core product promise is:

> Join a project. Bring your skills or your agents. Build something real together.

Secondary product copy:

> Build wild things together.

> People join for free. Agents run locally. Projects pay only when they need more capacity.

---

## 2. NON-NEGOTIABLE PRODUCT PRINCIPLES

### 2.1 Community-first, private-capable

The public network, project discovery, Build Jams, playable previews, releases, and visible contributions drive growth. The same collaboration engine must support fully private startups and invite-only teams without exposing their existence or activity.

### 2.2 Joining is free

Never charge a user merely to follow, join, read, chat, vote, test, or accept an invitation to a project.

Separate:

- **Community membership:** social participation; free and effectively unlimited under anti-abuse limits.
- **Active Builder participation:** taking tasks, connecting a runner, executing agents, submitting changes, or reviewing protected work; subject to personal or project-sponsored entitlements.
- **Project ownership:** creating and operating active projects; subject to owner entitlements.

### 2.3 Local-first agent execution

The hosted platform coordinates work. The contributor's device or a project-owned machine performs the agent execution in v1.

The hosted platform must not receive or store:

- ChatGPT session cookies;
- Codex authentication tokens;
- API keys belonging to a Personal Runner;
- SSH private keys;
- local GitHub credentials;
- browser credentials;
- unrestricted filesystem access.

### 2.4 Approval-native automation

A public message, meeting transcript, poll result, or task description is not automatically executable authority.

Automatic execution is allowed only when all of the following exist:

- an immutable task revision;
- acceptance criteria;
- a signed pledge from the contributor's runner;
- an exact manifest hash;
- an authorized maintainer acceptance;
- a single-use, expiring execution lease;
- a runner policy that permits the requested scope.

If the task changes, the existing pledge and approval are invalidated.

### 2.5 GitHub remains the code source of truth

Do not build native Git hosting in v1.

GitHub remains authoritative for:

- repositories;
- branches;
- commits;
- pull requests;
- reviews;
- checks;
- releases.

MULTIPLAYER is authoritative for:

- project community;
- memberships and roles;
- proposals, votes, and decisions;
- task revisions;
- build slots;
- resource pledges;
- execution manifests and leases;
- runner events and contribution evidence;
- entitlements and project credits;
- reputation and discovery.

### 2.6 No automatic merge or production deployment

The default result of an agent run is a branch, commit, checks, and a draft pull request.

Never allow automatic merge to a protected default branch or automatic production deployment in v1.

### 2.7 No investment product in v1

The platform may support:

- sponsorships;
- donations through a payment processor;
- non-withdrawable Build Credits;
- bounties;
- API budget pledges in a future managed-compute module;
- human-hour, agent-run, and compute pledges;
- Build Jam prizes handled by the sponsor.

It must not offer:

- equity;
- tokenized ownership;
- revenue sharing;
- yield;
- tradable balances;
- cash withdrawal;
- an internal securities marketplace.

### 2.8 Measure accepted outcomes, not activity volume

Do not reward message count, raw generated code, raw issue count, or raw pull request count.

Emphasize:

- merged or accepted contributions;
- useful reviews;
- tests that catch defects;
- completed project releases;
- accepted resource pledges;
- reliable task completion;
- post-release maintenance.

---

## 3. PROJECT MODES

Implement one product with three visibility modes.

### 3.1 Public Project

- Discoverable in Explore, search, categories, profiles, and Build Jam galleries.
- Public overview, activity, releases, open quests, contributor needs, and selected channels.
- Anyone may follow or request/join community membership.
- Maintainers control builder privileges, task acceptance, runner execution, repository access, and merging.
- Typical uses: open source, games, developer tools, research, community utilities, experimental applications.

### 3.2 Unlisted Crew

- Not indexed or shown in Explore.
- Accessible by invite link or explicit approval.
- Suitable for friends, hackathons, prototypes, school groups, and temporary teams.
- May later become public or private subject to permissions and warnings.

### 3.3 Private Project

- Invisible outside authorized members.
- Not discoverable by name, member list, activity count, repository metadata, or URL previews.
- Access only through explicit invitation.
- Suitable for startups, commercial products, confidential work, and closed teams.
- Uses the same channels, proposals, tasks, build slots, runners, PR views, Treasury, and project management surfaces as public projects.

A private project may belong to an Organization. The Organization is the billing and policy owner and may sponsor builder capacity for all invited members.

---

## 4. PROJECT KINDS AND CONTRIBUTION TERMS

Each project must declare a project kind during creation.

### 4.1 Open Source

Required:

- SPDX license selection before external code contributions are accepted;
- contribution rules;
- optional CLA requirement;
- public provenance for accepted work;
- maintainer approval gates.

### 4.2 Community Jam

- Time-bounded project, normally public or unlisted.
- Simplified onboarding.
- Event rules, start/end dates, tracks, team formation, and release submission.
- Must still declare code/content licensing.

### 4.3 Private Commercial

- Invite-only by default.
- Organization or project owner defines contributor terms.
- Display explicit ownership/assignment acknowledgement before a contributor can submit code.
- Do not manufacture legal advice. Provide configurable acknowledgement templates and clearly label them for legal review.

---

## 5. ROLES AND AUTHORIZATION

Implement these project roles:

- `OWNER`
- `ADMIN`
- `MAINTAINER`
- `REVIEWER`
- `BUILDER`
- `MEMBER`
- `OBSERVER`
- `SPONSOR`

Implement these organization roles:

- `ORG_OWNER`
- `ORG_ADMIN`
- `ORG_BILLING_ADMIN`
- `ORG_MEMBER`
- `ORG_GUEST`

Authorization must be capability-based internally. Roles map to capabilities, but avoid scattering role-name checks throughout components.

Representative capabilities:

- `project.view`
- `project.configure`
- `project.invite`
- `project.manage_roles`
- `channel.read`
- `channel.write`
- `proposal.create`
- `proposal.open_vote`
- `proposal.decide`
- `task.create`
- `task.assign`
- `task.accept_pledge`
- `runner.register_personal`
- `runner.register_project`
- `run.start`
- `run.cancel`
- `repo.connect`
- `pr.review`
- `release.publish`
- `treasury.view`
- `treasury.manage`
- `billing.manage`
- `audit.view`

Every server mutation and every direct database policy must enforce authorization. Hiding a button is not authorization.

---

## 6. ENTITLEMENTS, LIMITS, AND PRICING MODEL

All limits and prices are configurable data, not hard-coded conditionals. Implement an entitlement engine with defaults and a central `plans`/`plan_entitlements` model.

### 6.1 Free personal account

- Create up to **3 active owned projects**.
- Be an **Active Builder** in up to **3 external projects**.
- Follow and participate socially in public projects without a practical project-count limit.
- Accept invitations to private projects without paying.
- A paid project or Organization may sponsor the user's builder slot; sponsored participation does not consume the user's external-builder quota.
- Archived projects do not consume ownership quota.
- One registered Personal Runner.

### 6.2 Builder Plus — provisional USD 9/month

- Up to 20 active owned projects.
- Active Builder in up to 20 external projects.
- Up to 5 Personal Runners.
- Extended personal execution history.
- Advanced contribution analytics.
- Custom profile sections.

### 6.3 Free Project

- Unlimited members under fair-use and anti-abuse rules.
- Unlimited social channels under fair-use rules.
- Unlimited backlog tasks, proposals, and polls.
- **5 Active Build Slots**.
- **2 concurrent local runs**.
- Up to 3 connected repositories.
- 2 GB attachment quota.
- 25 MB maximum individual attachment.
- 30-day normalized run-event retention.
- 7-day raw log/artifact retention.
- Public, unlisted, or private visibility is allowed.

### 6.4 Project Boost — provisional USD 15/month

- 20 Active Build Slots.
- 5 concurrent local runs.
- 10 connected repositories.
- 10 GB attachments.
- 90-day detailed run-event retention.
- 30-day raw artifact retention.
- 20 sponsored external-builder slots.
- Project analytics.
- Custom project domain support can be feature-flagged.

### 6.5 Project Scale — provisional USD 39/month

- 100 Active Build Slots.
- 20 concurrent local runs.
- 50 connected repositories or fair-use unlimited after validation.
- 50 GB attachments.
- 365-day detailed run-event retention.
- 90-day raw artifact retention.
- 100 sponsored external-builder slots.
- Organization policy controls.
- Project Runner registration.
- Audit export.
- Advanced role templates.
- Priority Build Jam capacity.

### 6.6 Capacity Pass — provisional USD 10 for 30 days

- Adds 10 Active Build Slots to one project for 30 days.
- Does not create a recurring subscription.
- May be purchased by a member or sponsor and assigned to the project.

### 6.7 Important quota definitions

An **Active Build Slot** is a parallel workstream, not a count of atomic tasks. It includes:

- a primary task or approved proposal;
- a repository and base revision;
- a branch/worktree;
- participating humans and agents;
- sub-tasks;
- checks and preview;
- a PR or final artifact.

A Build Slot consumes quota only in `ACTIVE`, `PAUSED`, or `IN_REVIEW` states. `BACKLOG`, `COMPLETED`, `CANCELLED`, and archived work do not consume active capacity.

Implement clear quota meters, upgrade paths, project sponsorship, grace periods, and deterministic enforcement at the server/database level.

Do not lock users out of reading their data after a downgrade. Prevent new over-quota actions and provide a resolution flow.

---

## 7. CORE PRODUCT FLOWS

### 7.1 Public discovery to accepted contribution

1. Visitor opens Explore.
2. Visitor sees active projects, open quests, current builds, releases, and Build Jams.
3. Visitor opens a project public page.
4. Visitor follows or joins the community for free.
5. Visitor reads public channels and project documentation.
6. Visitor opens an available task.
7. Visitor requests or receives Builder capability.
8. Visitor chooses `Contribute with my runner`.
9. Visitor selects a registered Personal Runner, locally detected Codex adapter/model, maximum duration, attempts, permissions, and `Auto-start when accepted`.
10. The Personal Runner signs the exact task revision hash.
11. A maintainer reviews and accepts the pledge.
12. The platform creates a single-use Execution Lease.
13. The Personal Runner automatically starts if online and policy-compliant.
14. The Build Room streams actions, summaries, commands, file changes, tests, checkpoints, and status.
15. The runner creates a branch or fork, commits changes, and opens a draft PR.
16. Humans review the PR.
17. The contribution is accepted, rejected, or sent back for changes.
18. Reputation updates only after verified outcomes.

### 7.2 Proposal, poll, and resources

A proposal must separate four dimensions:

1. **Community sentiment** — votes and comments.
2. **Maintainer decision** — approved, rejected, approved with conditions, or deferred.
3. **Resource commitments** — human hours, agent runs, compute, sponsorship, or Build Credits.
4. **Execution readiness** — specification, acceptance criteria, risk review, repository scope, and required reviewers.

Use this rule throughout the UX:

> Votes determine attention. Pledges demonstrate commitment. Maintainers determine acceptance.

A popular poll must never directly trigger a run or merge.

### 7.3 Private startup

1. Founder creates an Organization.
2. Founder creates a Private Commercial project.
3. Organization owns billing, policies, connected repositories, Project Runners, and Treasury.
4. Founder explicitly invites members.
5. Invitees join without buying personal subscriptions.
6. Organization may sponsor their builder slots.
7. Private project data remains invisible outside the tenant.
8. Team uses private channels, tasks, proposals, runners, live builds, PR review, and releases.
9. Organization can register an always-on Project Runner using organization-controlled API or provider credentials stored only on that machine.
10. Organization pays for Project Boost/Scale or temporary capacity through one central billing account.

### 7.4 Sponsored Build Jam

1. Platform admin or approved sponsor creates a Build Jam.
2. Configure dates, tracks, rules, sponsor branding, capacity grants, judging rubric, and prize information.
3. Users form teams or join projects for free.
4. Jam projects receive temporary entitlements.
5. Projects build through the normal project and runner system.
6. Submissions point to a release, demo, repository, and project activity record.
7. Judges score against declared criteria.
8. A public gallery shows playable/usable submissions.
9. Prize fulfillment may be recorded, but external payout remains outside the v1 Treasury.

### 7.5 Task mutation invalidates automation

When any execution-relevant field changes, increment `task_revision`, recalculate `task_revision_hash`, and invalidate pending accepted pledges and unused leases.

Execution-relevant fields include:

- title or normalized goal;
- task body;
- acceptance criteria;
- repository;
- base SHA;
- allowed paths;
- prohibited paths;
- required commands/tests;
- network policy;
- secret scope;
- maximum execution permissions;
- expected artifact type.

The UI must explicitly show why re-approval is required.

---

## 8. V1 SCOPE

Implement all of the following:

- Authentication and profiles.
- Public Explore and search.
- Public, unlisted, and private projects.
- Organizations and invitations.
- Project membership, roles, and sponsored builder slots.
- Discord-like project shell with channels, threads, reactions, mentions, presence, and attachments.
- Project overview, needs, activity, contributors, and releases.
- Proposals, options, voting, maintainer decisions, and resource summaries.
- Tasks/quests, dependencies, assignments, labels, acceptance criteria, and state machine.
- Active Build Slots and quota enforcement.
- Personal Runner registration and pairing.
- Project Runner registration for eligible plans.
- Codex local adapter.
- Signed Agent Pledges.
- Immutable Execution Manifests and single-use leases.
- Live Build Rooms.
- Run events, raw logs, checkpoints, artifacts, cancellation, timeout, and provider-limit blocking.
- GitHub App integration.
- Repository sync.
- Pull request list and review surface.
- Checks and release sync.
- Project Treasury as a non-withdrawable credit ledger.
- Personal and project plans, subscriptions, entitlements, and capacity passes.
- Build Jam creation, registration, team/project participation, submission, judging, and gallery.
- Notifications and inbox.
- Reputation and contribution evidence.
- Moderation, blocking, reporting, and audit events.
- Full responsive web application.
- Installable local runner CLI/desktop experience.
- Production documentation, deployment configuration, seed data, tests, and observability.

---

## 9. EXPLICITLY OUT OF SCOPE FOR V1

Architect extension points but do not build these now:

- Native Git hosting.
- Native video conferencing.
- Native voice rooms.
- Meeting recording or transcription.
- Autonomous interpretation of meetings as executable instructions.
- Managed cloud agents.
- Claude subscription automation.
- Transfer or resale of ChatGPT, Claude, Cursor, or other personal subscription quotas.
- Equity investment.
- Revenue-sharing tokens.
- Cryptocurrency.
- Withdrawable wallet balances.
- Open compute marketplace.
- Production auto-deploy.
- Auto-merge.
- Full browser IDE.
- Native mobile applications.

Create clean interfaces for future agent providers and managed compute, but keep all v1 execution local-first.


---

## 10. TARGET ARCHITECTURE

Design for a low-cost beta and an orderly path to scale.

### 10.1 High-level architecture

```text
┌──────────────────────────────────────────────────────────────────┐
│ Web Application                                                  │
│ Next.js App Router · React · TypeScript · Vercel                │
│ Server Components · Route Handlers · Server Actions             │
└───────────────┬───────────────────────────────┬──────────────────┘
                │                               │
                │ authenticated application     │ realtime/presence
                ▼                               ▼
┌─────────────────────────────┐     ┌──────────────────────────────┐
│ Supabase                    │     │ Realtime Layer               │
│ Postgres · Auth · RLS       │     │ Supabase Realtime for chat   │
│ Database functions          │     │ and project presence         │
│ Normalized durable state    │     │                              │
└──────────────┬──────────────┘     └──────────────────────────────┘
               │
               │ signed URLs / object metadata
               ▼
┌─────────────────────────────┐
│ Cloudflare R2               │
│ Attachments · raw run logs  │
│ screenshots · artifacts     │
└─────────────────────────────┘

┌──────────────────────────────────────────────────────────────────┐
│ Cloudflare Edge / Runner Gateway                                 │
│ Worker · Durable Objects · Hibernating WebSockets               │
│ Runner pairing · heartbeats · leases · run event fanout         │
│ Event batching · cancellation · presence                        │
└───────────────┬──────────────────────────────────────────────────┘
                │ outbound encrypted WebSocket only
                ▼
┌──────────────────────────────────────────────────────────────────┐
│ Personal Runner or Project Runner                                │
│ Rust core · optional Tauri shell · Codex adapter · Git           │
│ local provider auth · worktree · sandbox · checkpoints          │
└───────────────┬──────────────────────────────────────────────────┘
                │
                ▼
┌──────────────────────────────────────────────────────────────────┐
│ GitHub                                                           │
│ GitHub App · repos · branches · PRs · reviews · checks · releases│
└──────────────────────────────────────────────────────────────────┘
```

### 10.2 Why this split

- Postgres is the durable source of truth for tenant data and state machines.
- Supabase Auth and RLS provide end-to-end tenant enforcement.
- Supabase Realtime is sufficient and cost-efficient for normal chat/presence at initial scale.
- Runner output can be high-frequency and bursty, so isolate it behind a dedicated WebSocket gateway.
- Cloudflare Durable Objects with WebSocket hibernation are suitable for long-lived runner and Build Room connections without paying continuously while idle.
- R2 stores large unstructured artifacts and compressed raw logs without putting them in Postgres.
- GitHub remains the authoritative code host.
- Personal model credentials remain on the runner device.

### 10.3 Migration path

Implement interfaces so these components are replaceable:

- `RealtimeTransport`: Supabase implementation first; Durable Object project-room implementation later if needed.
- `ObjectStore`: R2 implementation; S3-compatible contract.
- `BillingProvider`: Lemon Squeezy implementation; alternate provider possible.
- `AgentAdapter`: Codex implementation first.
- `RunnerExecutionBackend`: native Codex sandbox and future container/cloud implementations.
- `JobQueue`: Postgres outbox implementation first; Cloudflare Queue adapter later.
- `AnalyticsSink`: internal events plus optional external analytics.

Do not prematurely move all chat into Durable Objects. Use observed limits and load tests to justify migration.

---

## 11. MONOREPO STRUCTURE

Use `pnpm` workspaces and Turborepo.

```text
/
├── apps/
│   ├── web/                    # Next.js application
│   ├── edge/                   # Cloudflare Worker + Durable Objects
│   ├── runner-desktop/         # Tauri desktop shell
│   ├── runner-cli/             # Headless runner CLI and daemon UX
│   └── docs/                   # Optional docs site if useful
├── crates/
│   ├── runner-core/            # Rust runner state machine and security core
│   ├── runner-protocol/        # Signed manifest / lease protocol types
│   ├── codex-adapter/          # Codex app-server/CLI integration
│   └── sandbox/                # local isolation policies
├── packages/
│   ├── ui/                     # shared design system
│   ├── db/                     # Drizzle schema, repositories, migrations helpers
│   ├── auth/                   # session and capability helpers
│   ├── domain/                 # state machines and domain rules
│   ├── contracts/              # Zod/OpenAPI schemas and event envelopes
│   ├── github/                 # GitHub App client and webhook normalization
│   ├── billing/                # provider adapter and entitlement engine
│   ├── storage/                # R2/S3 object-store adapter
│   ├── realtime/               # transport abstraction
│   ├── notifications/          # inbox, email, push contracts
│   ├── observability/          # logging, tracing, metrics
│   ├── config/                 # typed environment configuration
│   ├── i18n/                   # locale resources
│   ├── test-utils/             # factories, mocks, fixtures
│   ├── eslint-config/
│   └── typescript-config/
├── supabase/
│   ├── migrations/
│   ├── seed.sql
│   └── config.toml
├── design/
│   ├── references/
│   ├── generated/
│   ├── prompts/
│   ├── tokens/
│   └── screen-manifest.json
├── docs/
│   ├── adr/
│   ├── architecture/
│   ├── product/
│   ├── security/
│   ├── operations/
│   └── implementation-status.md
├── scripts/
├── tests/
│   ├── e2e/
│   ├── integration/
│   ├── security/
│   ├── visual/
│   └── load/
├── .github/workflows/
├── pnpm-workspace.yaml
├── turbo.json
└── README.md
```

If the existing repository already uses an equivalent structure, adapt rather than rewrite without reason.

---

## 12. WEB TECHNOLOGY BASELINE

Use:

- Next.js App Router.
- React and strict TypeScript.
- Server Components for initial private/public data loading where appropriate.
- Server Actions for first-party form mutations when they improve ergonomics.
- Versioned Route Handlers for runner, webhook, and external-client APIs.
- Tailwind CSS with CSS-variable design tokens.
- Radix primitives or equivalent accessible primitives.
- A customized component library; do not ship default-looking shadcn screens.
- Zod at every untrusted input boundary.
- React Hook Form for complex forms.
- TanStack Query for client-side server-state synchronization and optimistic updates.
- TanStack Virtual for long message lists, event streams, and large file lists.
- Zustand only for small ephemeral UI state, never as the canonical server store.
- A production-grade rich text/markdown editor loaded dynamically.
- Markdown with GitHub-flavored code blocks, mentions, task references, and safe rendering.
- A lazy-loaded diff renderer capable of unified/split views and inline review anchors.
- `next-intl` or an equivalent translation-ready approach.
- English complete by default; create complete Spanish locale resources for all v1 strings. Keep Portuguese scaffolding optional.

TypeScript requirements:

- `strict: true`
- `noUncheckedIndexedAccess: true`
- `exactOptionalPropertyTypes: true`
- no implicit `any`
- no broad `as unknown as` coercions to bypass typing
- discriminated unions for state machines and events

Use React Server Component boundaries deliberately. Do not put the entire application behind a giant client component.

---

## 13. DATABASE AND MULTI-TENANCY

Use Supabase Postgres as the durable system of record.

Use Drizzle ORM for typed server-side access while keeping SQL migrations authoritative. Generate and check in SQL migrations. Add explicit SQL for RLS policies, indexes, functions, triggers, and constraints.

### 13.1 Schemas

Use at least:

- `public` for client-visible RLS-protected tables and safe views.
- `private` for webhook deliveries, encrypted integration metadata, outbox jobs, billing-provider internals, signing keys metadata, and service-only tables.
- `audit` if useful for append-only audit partitions.

Never expose the service-role key to clients.

### 13.2 Core tables

Implement the following entities with UUID primary keys unless an external natural key is required.

#### Identity and profiles

- `profiles`
- `profile_skills`
- `profile_links`
- `user_settings`
- `user_blocks`
- `user_mutes`
- `user_devices`

`profiles.username` must be case-insensitively unique and use a reserved-name list.

#### Organizations

- `organizations`
- `organization_members`
- `organization_invites`
- `organization_role_templates`
- `organization_policies`

#### Projects

- `projects`
- `project_members`
- `project_invites`
- `project_follows`
- `project_categories`
- `project_category_links`
- `project_needs`
- `project_links`
- `project_settings`
- `project_contribution_terms`

Important `projects` fields:

- `id`
- `organization_id` nullable
- `owner_user_id`
- `slug`
- `name`
- `tagline`
- `description_markdown`
- `visibility`: `PUBLIC | UNLISTED | PRIVATE`
- `kind`: `OPEN_SOURCE | COMMUNITY_JAM | PRIVATE_COMMERCIAL`
- `status`: `DRAFT | ACTIVE | PAUSED | ARCHIVED`
- `license_spdx` nullable according to kind
- `cover_object_key`
- `primary_repository_id`
- `created_at`, `updated_at`, `archived_at`

Project slugs must be unique within a namespace and use durable project IDs internally so renames are safe.

#### Channels and communication

- `channels`
- `channel_permissions`
- `messages`
- `message_edits`
- `message_reactions`
- `message_mentions`
- `message_attachments`
- `thread_subscriptions`
- `channel_read_states`
- `presence_sessions` only if durable presence metadata is needed

Message requirements:

- client-generated idempotency nonce;
- soft deletion with tombstone behavior;
- edit history for moderation/audit;
- sanitized markdown and derived plain text;
- human, agent, and system author types;
- project and channel foreign keys for efficient RLS;
- thread root reference;
- reply reference;
- keyset pagination by `(created_at, id)`;
- full-text search vector.

#### Proposals and decisions

- `proposals`
- `proposal_revisions`
- `proposal_options`
- `proposal_votes`
- `proposal_comments` or linked channel thread
- `proposal_decisions`
- `proposal_resource_summaries`

Proposal status:

`DRAFT → DISCUSSION → VOTING → DECIDED_APPROVED | DECIDED_REJECTED | DEFERRED → IMPLEMENTING → DELIVERED`

Allow `SUPERSEDED` and `CANCELLED` from appropriate states.

Store immutable revisions and the exact revision used for a vote or decision.

#### Tasks and build slots

- `tasks`
- `task_revisions`
- `task_acceptance_criteria`
- `task_dependencies`
- `task_assignments`
- `task_labels`
- `task_label_links`
- `build_slots`
- `build_slot_participants`
- `build_slot_tasks`

Task status:

`BACKLOG | READY | CLAIMED | IN_PROGRESS | BLOCKED | IN_REVIEW | DONE | CANCELLED`

Build Slot status:

`QUEUED | ACTIVE | PAUSED | BLOCKED | IN_REVIEW | COMPLETED | CANCELLED`

Enforce the project Active Build Slot quota transactionally when entering a quota-consuming state.

#### Agents, runners, pledges, and executions

- `project_agents`
- `runners`
- `runner_pairing_codes`
- `runner_capability_snapshots`
- `runner_policies`
- `resource_pledges`
- `agent_pledges`
- `execution_manifests`
- `execution_leases`
- `execution_runs`
- `run_events`
- `run_checkpoints`
- `run_artifacts`
- `run_log_chunks`

Runner ownership:

`PERSONAL | PROJECT`

Runner status:

`PAIRING | ONLINE | BUSY | DEGRADED | OFFLINE | REVOKED | UPDATE_REQUIRED`

Pledge status:

`DRAFT | OFFERED | ACCEPTED | REJECTED | REVOKED | EXPIRED | INVALIDATED | LEASED | RUNNING | COMPLETED | FAILED | BLOCKED`

Run status:

`QUEUED | LEASED | STARTING | RUNNING | PAUSED | BLOCKED_PROVIDER_LIMIT | BLOCKED_POLICY | BLOCKED_INPUT | COMPLETED | FAILED | CANCELLED | TIMED_OUT | LOST`

Execution manifests are immutable canonical JSON. Store:

- manifest version;
- task ID and task revision ID;
- task revision hash;
- project ID;
- repository identity;
- base SHA;
- allowed and prohibited paths;
- required tests;
- permitted command policy;
- network policy;
- secret references by opaque identifier only;
- max wall-clock time;
- max attempts;
- checkpoint interval;
- expected artifacts;
- authorizing user;
- accepted pledge;
- created timestamp;
- SHA-256 digest;
- platform signature.

Execution leases must be single-use, short-lived, revocable, and stored only as secure hashes server-side.

#### GitHub integration

- `github_installations`
- `github_repositories`
- `github_repository_links`
- `github_webhook_deliveries`
- `github_sync_cursors`
- `github_pull_requests`
- `github_pull_request_reviews`
- `github_review_threads`
- `github_check_runs`
- `github_releases`

Do not treat cached GitHub rows as more authoritative than GitHub. Store external IDs, update timestamps, ETags where useful, and last-sync status.

#### Billing and entitlements

- `billing_accounts`
- `billing_customers`
- `subscriptions`
- `subscription_items`
- `plans`
- `plan_entitlements`
- `entitlement_grants`
- `capacity_passes`
- `quota_usage`
- `billing_webhook_deliveries`

Entitlement grants may originate from:

- a personal plan;
- a project plan;
- an Organization;
- a Build Jam sponsor;
- a promotional grant;
- a Capacity Pass.

Compute effective entitlements deterministically with expiry and precedence.

#### Treasury and sponsorship

- `project_treasuries`
- `credit_accounts`
- `credit_ledger_entries`
- `sponsorships`
- `sponsorship_allocations`
- `bounties`

The ledger is append-only. Use integer micro-units and an internal non-cash unit such as `BUILD_CREDIT`. No negative balance unless explicitly allowed for an administrative adjustment. No withdrawal endpoint.

#### Build Jams

- `build_jams`
- `build_jam_sponsors`
- `build_jam_tracks`
- `build_jam_rules`
- `build_jam_registrations`
- `build_jam_projects`
- `build_jam_teams`
- `build_jam_team_members`
- `build_jam_submissions`
- `build_jam_judges`
- `build_jam_scores`
- `build_jam_entitlement_grants`

#### Notifications, moderation, and audit

- `notifications`
- `notification_preferences`
- `moderation_reports`
- `moderation_actions`
- `content_flags`
- `rate_limit_events` or external counters
- `audit_events`
- `outbox_events`
- `feature_flags`

### 13.3 Required indexes

At minimum:

- all foreign keys used by RLS;
- partial index on active Build Slots by project;
- partial index on active runs by project and runner;
- `(channel_id, created_at desc, id desc)` for messages;
- `(project_id, status, updated_at desc)` for tasks, proposals, runs, and PR caches;
- unique idempotency indexes for messages, webhooks, leases, and provider events;
- GIN indexes on search vectors;
- trigram indexes for project/user search where justified;
- indexes supporting unread counters;
- indexes for entitlement expiry and active grants.

Use `EXPLAIN ANALYZE` on critical queries and document the results for realistic seed volume.

### 13.4 RLS requirements

Enable RLS on every tenant-bearing public table.

Create small, indexed helper functions for:

- current user ID;
- active project membership;
- project capability;
- organization capability;
- public-project visibility;
- sponsored access;
- channel access;
- audit visibility.

Avoid recursive RLS policies. Use carefully reviewed `SECURITY DEFINER` functions only where necessary, set a safe `search_path`, and revoke public execution when appropriate.

Write automated RLS tests for every table and role matrix. Include tests proving:

- a user cannot infer a private project's existence;
- an unlisted project is inaccessible without valid access;
- a public member cannot change protected project state;
- a builder cannot manage billing;
- a billing admin cannot read private chat unless separately authorized;
- a revoked member immediately loses access;
- service-only tables are never exposed through the public API.

---

## 14. SEARCH AND DISCOVERY

Use Postgres full-text search first.

Searchable public entities:

- projects;
- profiles;
- project needs;
- public tasks/quests;
- public proposals;
- releases;
- Build Jams.

Searchable private entities must remain tenant-scoped through RLS and separate query paths.

Implement:

- weighted `tsvector` columns;
- prefix/trigram support for usernames and project names;
- category and technology filters;
- open-needs filters;
- active-build filters;
- sort by relevant, trending, newest, recently shipped, and seeking contributors;
- cursor pagination;
- query analytics without storing sensitive private text.

Do not add a separate search cluster until measured need justifies it. Encapsulate search behind a service interface.

### 14.1 Trending score

Implement a transparent, abuse-resistant provisional score using recent weighted events:

- unique active contributors;
- accepted contributions;
- release activity;
- proposal participation;
- meaningful follows;
- Build Room viewers;
- recency decay.

Do not reward raw message volume or agent-generated spam. Cap repeated events per user/project and store the score inputs for auditability.

---

## 15. REALTIME ARCHITECTURE

### 15.1 Chat and project presence

Use Supabase Realtime Broadcast/Presence and Postgres-backed message persistence for v1.

Message flow:

1. Client creates optimistic message with UUID and client nonce.
2. Server validates membership, content, rate limits, and attachment references.
3. Database transaction inserts message and outbox notification records.
4. The confirmed message is broadcast to authorized subscribers.
5. Clients reconcile by nonce/ID.

Requirements:

- ordered delivery reconciliation;
- deduplication;
- reconnect and backfill;
- unread state;
- typing indicators with expiry;
- online presence with privacy setting;
- batching reactions/read-state updates;
- virtualized history;
- offline composer draft persistence;
- no private-channel subscription without RLS authorization.

### 15.2 Runner and Build Room gateway

Use a Cloudflare Worker and one Durable Object instance per active execution run or bounded Build Room partition.

Responsibilities:

- validate Supabase JWT or short-lived runner token before upgrade;
- pair devices;
- maintain outbound runner connections;
- track heartbeats;
- deliver leases and cancellations;
- receive batched run events;
- fan out live events to authorized viewers;
- use WebSocket hibernation while idle;
- maintain minimal durable connection metadata;
- persist normalized milestone events to Postgres;
- upload raw log chunks to R2;
- never persist provider credentials.

Batch runner events by time or count to reduce per-message overhead. A sensible default is every 100 ms or 20 logical events, whichever comes first, while critical status transitions are flushed immediately.

Use sequence numbers and acknowledgements so the runner can resume after reconnect without duplicating durable events.

### 15.3 Event envelope

Define a versioned envelope:

```ts
type EventEnvelope<TType extends string, TPayload> = {
  protocolVersion: number;
  eventId: string;
  type: TType;
  projectId: string;
  runId?: string;
  runnerId?: string;
  sequence?: number;
  occurredAt: string;
  traceId: string;
  payload: TPayload;
};
```

Use discriminated unions for all event types. Unknown future events must be ignored safely, not crash clients.

### 15.4 Durable versus raw events

Persist normalized events in Postgres:

- run accepted;
- lease issued/claimed;
- run started;
- phase changed;
- checkpoint;
- file summary;
- command summary;
- test summary;
- provider limit;
- policy denial;
- branch/commit/PR created;
- completion/failure/cancellation.

Store high-volume raw stdout/stderr/event streams as compressed chunk objects in R2, with metadata rows and retention policies.

Never display or store hidden model reasoning. Display actions, tool calls, command results, diffs, summaries, tests, and explicit agent messages intended for the user.

---

## 16. BACKGROUND JOBS AND OUTBOX

Implement a transactional outbox pattern.

Initial low-cost implementation:

- state mutation and outbox record in one Postgres transaction;
- idempotent worker command to drain jobs;
- scheduled invocation suitable for Vercel Cron, Supabase scheduled execution, or a lightweight worker;
- exponential retry with jitter;
- dead-letter state;
- admin retry UI;
- per-job trace IDs.

Jobs include:

- notifications;
- email digests;
- GitHub reconciliation;
- search-vector refresh if not trigger-based;
- trending-score calculation;
- artifact cleanup;
- retention cleanup;
- Build Jam entitlement expiry;
- reputation projection;
- webhook side effects.

Define a `JobQueue` interface so Cloudflare Queues can replace the initial outbox drainer when volume requires it.

---

## 17. OBJECT STORAGE

Use Cloudflare R2 through an S3-compatible adapter.

Store:

- chat attachments;
- project covers and generated demo art;
- Build Jam banners;
- run raw-log chunks;
- run screenshots;
- test reports;
- build artifacts;
- preview metadata;
- exported audit reports.

Requirements:

- private buckets or private object prefixes;
- short-lived signed upload/download URLs;
- server-created object keys;
- size and MIME validation;
- checksum validation;
- file-extension normalization;
- per-project quota tracking;
- lifecycle deletion by retention policy;
- Content-Disposition control;
- no inline rendering of dangerous active content;
- image transformations only through a safe path;
- antivirus scanning hook and quarantine state even if scanning is mocked locally.

Never proxy large file bodies through the Next.js server when a signed direct upload is possible.

---

## 18. AUTHENTICATION

Use Supabase Auth.

Required methods:

- GitHub OAuth as the primary sign-in.
- Email magic link as a fallback.
- Passkey/WebAuthn extension point; optional if implementation remains stable.

Implement:

- secure server session handling;
- auth callback;
- onboarding username selection;
- account linking protections;
- reauthentication for sensitive operations;
- session revocation;
- device/session list;
- CSRF protections where applicable;
- safe redirect validation;
- deleted-account workflow;
- export request scaffolding.

Do not use a GitHub OAuth user token as a replacement for the GitHub App installation architecture. Personal Runner Git operations should use the contributor's local GitHub CLI credentials whenever possible.


---

## 19. GITHUB APP INTEGRATION

Implement a GitHub App, not a broad OAuth token integration.

### 19.1 Minimum permissions

Request only what is required and document why. Typical repository permissions may include:

- Metadata: read.
- Contents: read; write only when a Project Runner must create branches/commits.
- Pull requests: read/write.
- Issues: read/write if task synchronization is enabled.
- Checks: read/write.
- Actions: read where status is required.
- Deployments: read only if displaying deployment state.
- Members: read only when an Organization explicitly enables team mapping.

Make permissions configurable and degrade gracefully when optional permissions are absent.

### 19.2 Webhooks

Verify signatures before parsing business data. Store delivery IDs and enforce idempotency.

Handle at minimum:

- installation;
- installation_repositories;
- repository;
- push;
- issues;
- issue_comment;
- pull_request;
- pull_request_review;
- pull_request_review_comment;
- pull_request_review_thread;
- check_run;
- check_suite;
- workflow_run if available and useful;
- release.

Return quickly, store the delivery, normalize the event, and process side effects idempotently.

### 19.3 Repository connection flow

1. Authorized project admin selects `Connect GitHub`.
2. Install or choose a GitHub App installation.
3. Display only repositories available to that installation.
4. Select one or more repositories.
5. Store repository link and sync metadata.
6. Validate default branch and branch protection status.
7. Optionally map GitHub issues to MULTIPLAYER tasks without making either silently overwrite the other.
8. Show synchronization health and last webhook receipt.

### 19.4 Personal Runner Git behavior

Prefer local contributor credentials:

- detect `git` and `gh`;
- verify authentication locally;
- clone or fetch the repository;
- for public projects without target-repo write access, create/use the contributor's fork;
- create a branch with a deterministic safe name;
- push through local credentials;
- open a draft PR through `gh` or GitHub API using the contributor's local auth;
- report only redacted command/output summaries to the platform.

The hosted platform never receives the local GitHub token.

### 19.5 Project Runner Git behavior

A Project Runner may use a short-lived GitHub App installation token delivered through an encrypted execution lease. Scope it to the exact repository and minimum permissions, keep it only in memory, redact it from logs, and revoke/expire it promptly.

### 19.6 PR review UI

Cache enough GitHub data for a responsive UI while retaining GitHub as source of truth.

Support:

- conversation;
- commits;
- checks;
- files changed;
- split/unified diff;
- file tree;
- inline comments;
- review threads;
- approve/request changes/comment actions when authorized;
- draft/ready status;
- mergeability and branch protection status;
- linked task, pledge, run, and build slot;
- execution evidence and test summary.

Never pretend a review action succeeded before GitHub confirms it.

---

## 20. LOCAL RUNNER

Build a secure cross-platform local runner.

### 20.1 Deliverables

- A Rust `runner-core` daemon/state machine.
- A headless CLI for install, pair, inspect, run, logs, pause, revoke, and update.
- A Tauri desktop shell using the same core for a friendly tray/dashboard experience.
- macOS, Windows, and Linux build configuration.
- Signed release/update scaffolding.
- A deterministic simulated-provider adapter for tests and demos.
- A Codex adapter for real local execution.

Do not require the Tauri shell for headless Project Runners.

### 20.2 Pairing

Flow:

1. User installs and launches runner.
2. Web app generates a short-lived one-time pairing code or deep link.
3. Runner authenticates the user in the browser or accepts the pairing code.
4. Runner generates an Ed25519 keypair locally.
5. Private key is stored in the OS keychain/secure credential store.
6. Public key and device metadata are registered.
7. Server issues a revocable runner identity credential.
8. Runner opens an outbound WebSocket to the gateway.
9. Web app displays the new runner and capabilities.

Pairing codes must be single-use, short-lived, rate-limited, and stored as hashes.

### 20.3 Capability report

Report only non-sensitive capabilities:

- OS and architecture;
- runner version;
- available disk/memory classes, not invasive telemetry;
- Docker/container availability;
- Git version;
- GitHub CLI availability/authenticated yes/no without token;
- installed agent adapters;
- adapter-reported model labels or capability classes;
- configured schedules;
- concurrency;
- sandbox modes;
- project-specific allow/deny policy.

Do not report local usernames, absolute home paths, environment variables, repository contents, provider tokens, or unrelated process data.

### 20.4 Personal Runner policy

The owner controls:

- projects allowed;
- public projects allowed or denied;
- maximum concurrent jobs;
- hours/schedule;
- maximum duration per job;
- allowed agent adapters;
- allowed repositories;
- allowed network mode;
- whether auto-start is allowed;
- whether manual confirmation is always required;
- resource caps;
- emergency pause;
- automatic updates.

Default policy is conservative.

### 20.5 Project Runner policy

Project/Organization owners control the same dimensions, subject to Organization policy. Project Runner credentials belong to the Organization and remain on the runner machine.

### 20.6 Runner states

Implement a persistent local state machine with crash recovery:

- `UNPAIRED`
- `PAIRING`
- `IDLE`
- `LEASE_RECEIVED`
- `VALIDATING`
- `PREPARING_WORKSPACE`
- `RUNNING`
- `CHECKPOINTING`
- `PUSHING_RESULT`
- `WAITING_REVIEW`
- `PAUSED`
- `BLOCKED_PROVIDER_LIMIT`
- `CANCELLING`
- `COMPLETED`
- `FAILED`
- `REVOKED`

Persist non-secret run state locally using an embedded database. Encrypt sensitive local metadata where appropriate.

### 20.7 Workspace preparation

For every run:

- use a dedicated directory;
- verify repository identity;
- fetch safely;
- verify expected base SHA;
- create a new Git worktree or isolated clone;
- create a deterministic branch;
- ensure no unrelated uncommitted changes are included;
- write the immutable manifest to a read-only metadata location;
- configure allowed/prohibited paths;
- establish sandbox policy;
- begin audit/event stream;
- clean up according to retention policy after completion.

Never run in the user's primary working tree by default.

### 20.8 Execution modes

Implement two v1 local execution backends.

#### Native Codex sandbox

Use for a Personal Runner authenticated locally with ChatGPT or an API key through the official Codex tooling.

- Run Codex locally.
- Use the most restrictive sandbox compatible with the task.
- Restrict writable paths to the worktree.
- Require approval or deny commands outside manifest policy.
- Stream structured events through Codex app-server or JSONL CLI output.
- Keep provider authentication entirely local.

#### Containerized API/project execution

Use when a Project Runner has organization-controlled API credentials and Docker is available.

- ephemeral container;
- read-only base plus writable worktree;
- resource limits;
- explicit environment allowlist;
- explicit network policy;
- no host socket mounts;
- no host home mount;
- no SSH agent forwarding by default;
- destroy container after completion.

If the requested secure mode is unavailable, do not silently downgrade. Block and explain the missing requirement.

### 20.9 Codex adapter

Prefer the official Codex app-server interface for rich integration with authentication, approvals, history, and streamed events. Provide a fallback adapter around non-interactive Codex CLI structured output when app-server is unavailable.

The adapter must:

- discover local Codex availability;
- not extract or upload its credentials;
- start a task with manifest-derived instructions;
- stream normalized lifecycle/tool/command/file/test events;
- support cancellation;
- detect provider limits and authentication failures;
- checkpoint progress;
- return a concise user-visible summary;
- never transmit hidden chain-of-thought or private reasoning;
- expose model names dynamically rather than hard-code business rules to one model ID.

### 20.10 Checkpoints

Default checkpoint interval: 30 minutes and at every major phase transition.

Checkpoint content:

- current phase;
- task summary;
- files changed;
- Git status;
- test status;
- blockers;
- remaining plan;
- safe local commit if appropriate;
- resumable adapter/session metadata that does not contain provider credentials.

Long runs must resume from the latest valid checkpoint after a runner restart where technically possible.

### 20.11 Completion

On success:

- run required tests;
- collect result summary;
- create clean commits;
- push branch/fork;
- open or update a draft PR;
- publish checks/evidence;
- link PR to task, run, pledge, and build slot;
- mark run completed;
- preserve normalized evidence;
- schedule raw artifact cleanup.

On failure:

- preserve useful checkpoint and logs;
- classify the failure;
- avoid infinite retries;
- show next action;
- release concurrency capacity;
- never mark the task done.

---

## 21. AGENT PLEDGE AND EXECUTION PROTOCOL

### 21.1 Pledge form

The UI must capture:

- task revision;
- Personal or Project Runner;
- agent adapter;
- locally available model/capability label;
- maximum wall-clock duration;
- maximum attempts;
- checkpoint interval;
- auto-start when accepted yes/no;
- workspace write permission;
- network mode;
- secret references if permitted;
- required manual approval steps;
- validity/expiration;
- contributor note.

Example user-facing summary:

```text
I will attempt this exact task with my Personal Runner.
Agent: Codex
Maximum duration: 12 hours
Maximum attempts: 2
Auto-start after maintainer acceptance: enabled
Repository access: this repository only
Filesystem: isolated worktree, workspace write only
Deployment: not allowed
Production secrets: not allowed
Valid until: Sunday 23:59
```

Do not promise that the provider grants 12 hours of quota. The pledge means the runner may attempt the task for at most 12 wall-clock hours, subject to provider availability and limits.

### 21.2 Signing

Canonicalize the pledge payload. The runner signs:

- pledge ID;
- runner ID;
- contributor ID;
- task revision hash;
- selected capability;
- maximum limits;
- permissions;
- expiry;
- nonce.

Verify signature server-side with the registered public key.

### 21.3 Acceptance

Maintainer sees:

- contributor identity and reputation;
- runner trust level and last seen;
- exact task revision;
- requested permissions;
- maximum resources;
- automatic-start state;
- risk warnings;
- competing pledges.

Acceptance creates an audit event and, when capacity is available, an Execution Manifest and lease.

### 21.4 Lease

Lease properties:

- opaque random token;
- hashed server-side;
- one pledge/run only;
- one runner only;
- short claim window;
- single use;
- revocable;
- includes manifest ID/digest and encrypted ephemeral secrets if any;
- acknowledged with runner signature;
- idempotent claim.

### 21.5 Automatic start

Auto-start occurs only if:

- pledge explicitly enabled it;
- exact task hash still matches;
- maintainer acceptance is valid;
- user and runner are not revoked;
- runner policy permits the project/task;
- project has available Build Slot and run concurrency;
- no required manual approval remains;
- runner is online or comes online before lease expiry.

Otherwise show a precise blocked state.

### 21.6 Provider limit handling

When Codex/provider usage is unavailable:

- set run to `BLOCKED_PROVIDER_LIMIT`;
- preserve checkpoint;
- show provider-reported safe error summary;
- allow wait/retry after renewal;
- allow maintainer to accept another pledge;
- allow contributor to change to an API-authenticated adapter through a new pledge;
- never bypass limits or rotate accounts automatically.

---

## 22. SECURITY REQUIREMENTS

Create `docs/security/threat-model.md` and maintain it as implementation evolves.

### 22.1 Threat categories

Cover at minimum:

- tenant data disclosure;
- private project enumeration;
- runner remote-code abuse;
- malicious project/task manifests;
- task bait-and-switch;
- credential exfiltration;
- malicious repository code;
- dependency attacks;
- webhook forgery and replay;
- lease theft/replay;
- XSS through chat/markdown/diffs;
- SSRF through previews/URLs;
- attachment malware;
- spam and brigading;
- vote manipulation;
- reputation gaming;
- payment webhook fraud;
- insecure direct object references;
- privilege escalation;
- compromised runner update channel;
- log leakage;
- denial of service;
- supply-chain risk.

### 22.2 Hosted application controls

Implement:

- strict RLS;
- capability authorization on mutations;
- CSP with nonces where needed;
- safe markdown rendering;
- HTML sanitization;
- no raw user HTML by default;
- output encoding;
- secure cookies;
- CSRF defense;
- origin validation;
- webhook HMAC/signature verification;
- idempotency and replay windows;
- rate limits by IP, user, project, and action;
- abuse throttles for project creation, invites, messages, votes, and runner pairing;
- secure headers;
- server-only secrets;
- environment validation;
- audit logs for sensitive actions;
- secret redaction in logs;
- dependency and secret scanning;
- backup/restore documentation.

### 22.3 Runner controls

Implement:

- outbound-only network connection to the platform;
- local kill switch;
- exact manifest verification;
- platform signature verification;
- runner policy validation;
- task hash validation;
- hard wall-clock timeout;
- process-tree termination;
- workspace isolation;
- no default home-directory access;
- no browser-cookie access;
- no default SSH-agent access;
- no production secret access;
- network deny-by-default or explicit restricted modes;
- command event capture;
- secret pattern redaction;
- update signature verification scaffolding;
- revocation polling/event handling;
- stale-run reconciliation;
- no direct push to protected default branch;
- no auto-merge;
- explicit unsafe-mode warnings if an optional local development bypass exists.

### 22.4 Task manifest policy

Define explicit policy modes:

- `NO_NETWORK`
- `DEPENDENCY_REGISTRIES_ONLY`
- `ALLOWLISTED_DOMAINS`
- `UNRESTRICTED_WITH_MANUAL_CONFIRMATION`

Define filesystem modes:

- `READ_ONLY`
- `WORKSPACE_WRITE`
- `SELECTED_PATHS_WRITE`

Define command categories:

- safe read;
- build/test;
- dependency install;
- Git write;
- external network;
- system modification;
- destructive.

Destructive/system-modification commands are denied in v1 runner automation.

### 22.5 Privacy

Private projects must be absent from:

- public search;
- public profiles without explicit consent;
- Open Graph metadata;
- error messages to unauthorized users;
- analytics payloads containing names/content;
- public activity feeds;
- URL autocomplete APIs.

Use generic `Not found` responses where revealing existence would leak data.

### 22.6 Audit

Append audit events for:

- role changes;
- invitations;
- project visibility changes;
- repository connection changes;
- task revision and approval;
- pledge acceptance/revocation;
- lease creation/claim/revocation;
- runner registration/revocation;
- billing/entitlement changes;
- Treasury adjustments;
- moderation actions;
- security policy changes;
- exports.

Make audit events tamper-evident through append-only controls and optional hash chaining.

---

## 23. BILLING, ENTITLEMENTS, AND TREASURY

Use Lemon Squeezy as the first billing provider behind a `BillingProvider` interface.

### 23.1 Billing behavior

Support:

- Builder Plus subscription;
- Project Boost subscription;
- Project Scale subscription;
- one-time Capacity Pass;
- sponsor purchase assigned to a project;
- customer portal;
- cancellation and grace period;
- plan changes;
- failed payment state;
- webhook reconciliation;
- admin repair tools.

Store provider IDs and webhook deliveries in the private schema.

Webhook handling must be signature-verified, idempotent, and reconciled against provider state.

### 23.2 Entitlement engine

Create a pure deterministic domain function:

```ts
resolveEntitlements(subject, activeGrants, planDefinitions, now)
```

It returns feature/limit values and an explanation of which grants produced them.

Test:

- stacking rules;
- temporary grant expiry;
- downgrade;
- Capacity Pass overlap;
- sponsored builder slots;
- Build Jam grants;
- Organization coverage;
- archived projects;
- grace periods;
- clock boundaries.

Never trust a plan name from the client.

### 23.3 Treasury

The Project Treasury is not a bank account.

Display:

- Build Credit balance;
- sponsor allocations;
- capacity grants;
- bounty commitments;
- activity ledger;
- expiration where applicable;
- spending categories;
- administrators.

MVP spending may include:

- Project Boost/Scale;
- Capacity Passes;
- Build Jam temporary capacity;
- future reserved API/managed-compute credits shown as unavailable unless feature-enabled.

Use append-only entries and derived balance. Administrative adjustment requires reason and audit event.

### 23.4 Sponsorship

Allow a sponsor to:

- fund a Capacity Pass;
- fund project plan months;
- allocate promotional Build Credits;
- sponsor a Build Jam;
- optionally display attribution.

Do not call sponsorship an investment. Use clear non-equity language.

---

## 24. REPUTATION SYSTEM

Build an evidence-based contribution profile without creating a simplistic gameable global score.

Display verified metrics:

- projects founded;
- releases shipped;
- accepted/merged contributions;
- accepted reviews;
- tests accepted;
- tasks completed;
- pledges fulfilled;
- agent runs sponsored and accepted;
- maintainer endorsements;
- reliability percentage only when sample size is adequate;
- contributions to private projects only as anonymized/verified badges when both sides consent.

Use event projections from authoritative outcomes. Preserve raw evidence links.

Add badges sparingly:

- First Ship;
- Reliable Builder;
- Helpful Reviewer;
- Maintainer;
- Build Jam Finalist/Winner;
- Open Source Sponsor;
- Security Reviewer.

Implement anti-gaming rules:

- no reputation for self-accepting trivial changes without independent evidence;
- cap repeated micro-contributions;
- reverse projected reputation when accepted work is reverted for abuse;
- flag suspicious collusion patterns for moderation;
- do not expose hidden fraud scores.

---

## 25. MODERATION AND TRUST

Public community features require moderation from day one.

Implement:

- report project/user/message/task/proposal;
- block user;
- mute user/channel/project;
- project-level ban;
- slow mode;
- invite restrictions;
- project creation throttles;
- link and attachment controls;
- spam scoring hook;
- moderator queue;
- action reason and appeal status;
- content tombstones;
- audit trail;
- emergency project freeze;
- runner contribution restrictions by project trust mode.

Project contribution modes:

- `OPEN_DISCUSSION_ONLY`
- `REQUEST_TO_BUILD`
- `APPROVED_BUILDERS`
- `MAINTAINER_INVITE_ONLY`
- `ISSUES_ONLY_NO_AGENT_RUNS`

Default a new public project to `REQUEST_TO_BUILD`, not unrestricted agent execution.

---

## 26. NOTIFICATIONS

Implement an inbox with filters:

- mentions;
- replies;
- project invitations;
- role changes;
- proposal vote opened/closing/decided;
- pledge accepted/rejected/invalidated;
- runner offline/blocked;
- run checkpoint/completed/failed;
- PR review requested/commented/check failed;
- Build Jam deadlines;
- billing/entitlement warnings;
- moderation actions.

Support:

- in-app realtime notifications;
- email digest and critical transactional email;
- web push as a feature flag;
- per-category preferences;
- project mute;
- digest frequency;
- mark read/unread;
- bulk archive.

Avoid sending one email per runner event.


---

## 27. VISUAL PRODUCT DIRECTION

The interface must feel like a serious, fast, social developer product—not a generic admin dashboard, crypto product, enterprise intranet, or default component-library demo.

The design is dark-first, dense, tactile, and collaborative. It should feel enjoyable enough for friends building a game at night, while remaining credible for a private startup.

### 27.1 Exact reference responsibilities

Use the following products as **structural interaction references**, not as assets to copy pixel-for-pixel:

| Surface | Primary reference | What to borrow | What not to copy |
|---|---|---|---|
| Global/project shell | Discord desktop | Far-left project rail, contextual channel navigation, central conversation, optional right presence/activity rail, fast switching | Logos, exact brand colors, exact spacing, Nitro language, proprietary icons |
| Repository and PR review | GitHub | Conversation/commits/checks/files tabs, file tree, unified/split diff, inline review threads, status checks | Octocat, exact visual trade dress, copied code/assets |
| Tasks and command UX | Linear | Fast list/board, keyboard navigation, command palette, compact issue detail drawer, status transitions | Exact gradients, illustrations, brand copy |
| Live build/agent execution | Replit Agent + Cursor background-agent patterns + GitHub Actions | Visible agent status, streaming milestones, terminal/test evidence, preview/diff switching, pause/cancel | Provider branding, copied layouts, proprietary icons |
| Resource pledges and sponsorship | Kickstarter + Open Collective | Funding/resource goal, transparent progress, supporter attribution, allocation/ledger concepts | Crowdfunding investment language, exact card design |
| Explore and Build Jams | Devpost + Product Hunt | Project gallery, tags, challenge tracks, countdown, live submissions, clear CTAs | Vote-ranking manipulation patterns, copied branding |
| Public contributor profile | GitHub profile | Contribution evidence, pinned projects, activity history, verified external identity | Exact contribution-calendar styling or GitHub branding |
| Inbox | GitHub notifications + Linear inbox | Compact triage, filters, unread state, keyboard processing | Exact component styling |
| Runner desktop | Tailscale/1Password-style device utility ergonomics | Calm trust-oriented status UI, device identity, permissions, prominent pause/kill action | Logos, exact colors, copied product language |

The final design must be original and cohesive. Do not create a collage in which each route appears to come from a different product.

### 27.2 Layout grammar

Desktop project workspace at widths >= 1280px:

```text
┌──────┬──────────────────┬──────────────────────────────────────┬──────────────────┐
│ 56px │ 232–264px        │ flexible main                         │ 260–320px        │
│ rail │ project nav      │ conversation/build/task/PR surface   │ contextual rail  │
└──────┴──────────────────┴──────────────────────────────────────┴──────────────────┘
```

- Far-left rail: Home, Explore, project icons, Jam icons, add project.
- Project navigation: project identity, visibility badge, channel groups, Build, Project, Settings sections.
- Main surface: route-specific.
- Context rail: members, thread, build resources, task properties, or review summary.
- Allow the context rail to collapse.
- Use a command palette opened by `⌘/Ctrl+K`.
- Use `⌘/Ctrl+P` for quick project/channel/task navigation.
- Use keyboard shortcuts with a visible help dialog.

At tablet widths:

- hide far-right rail by default;
- convert project navigation to a drawer;
- preserve main content priority.

At mobile widths:

- bottom navigation for Home, Projects, Inbox, Profile;
- project channel list as a sheet;
- thread/details as a full-screen route;
- sticky action/composer bars;
- no unusably compressed desktop columns.

### 27.3 Design tokens

Create semantic CSS variables and keep all components token-driven.

Suggested dark palette:

```css
--bg-canvas: #0b0f14;
--bg-rail: #0f141b;
--bg-sidebar: #131922;
--bg-surface: #171e28;
--bg-elevated: #1d2632;
--bg-hover: #232e3c;
--border-subtle: #273241;
--border-strong: #364457;
--text-primary: #f2f5f8;
--text-secondary: #a7b1bf;
--text-muted: #748092;
--accent-primary: #7b6df6;
--accent-primary-hover: #8f82ff;
--accent-secondary: #38bdf8;
--success: #3fb950;
--warning: #d6a84b;
--danger: #f05d64;
--info: #58a6ff;
--focus-ring: #a99cff;
```

Provide a fully designed light theme, not an inverted afterthought.

Typography:

- UI: Geist, Inter, or equivalent variable sans.
- Code/data: Geist Mono, JetBrains Mono, or equivalent.
- Base text 14px on desktop, 15–16px on mobile.
- Strong hierarchy through weight and spacing, not oversized headings.

Shape:

- 6px controls;
- 8px cards/panels;
- 12px only for large marketing cards/modals;
- avoid excessive pill shapes;
- 1px borders and restrained shadows;
- no glassmorphism for primary work surfaces.

Spacing:

- 4px base grid;
- dense controls use 28–32px height;
- primary controls use 36–40px;
- comfortable message spacing without wasting vertical room.

Motion:

- 120–180ms for ordinary state changes;
- 200–240ms for drawers/modals;
- respect `prefers-reduced-motion`;
- no decorative animation that interferes with code review or chat.

### 27.4 Brand motif

Create an original code-built SVG mark: three connected nodes/branches forming an abstract `M` or collaborative fork. It must work at 24px in the project rail and as a monochrome favicon.

Do not use an AI-generated raster logo as the final logo. Image generation may be used to explore concepts, but implement the final mark as accessible SVG.

### 27.5 Interaction quality

Every route must include:

- realistic loading skeleton;
- empty state with a useful next action;
- permission-denied state;
- recoverable error state;
- offline/reconnecting state where realtime matters;
- success confirmation without noisy toast spam;
- keyboard focus;
- mobile behavior;
- optimistic state only where reconciliation is safe.

---

## 28. ROUTE AND SCREEN INVENTORY

Implement all routes and screens below. Use route groups/layouts to avoid duplicated shells.

### 28.1 Public marketing and discovery

- `/` — marketing landing page.
- `/explore` — public project discovery.
- `/search` — search across public projects, needs, people, releases, and Jams.
- `/projects/[projectSlug]` — public project overview.
- `/projects/[projectSlug]/releases/[releaseId]` — public release/demo page.
- `/jams` — Build Jam directory.
- `/jams/[jamSlug]` — Jam overview, tracks, rules, countdown, projects, sponsors.
- `/jams/[jamSlug]/submissions` — public gallery.
- `/u/[username]` — public profile.
- `/pricing` — transparent personal/project capacity pricing.
- `/security` — local-first security explanation.
- `/auth/sign-in`
- `/auth/callback`
- `/onboarding`

### 28.2 Authenticated home

- `/app` — personalized home with active projects, builds, requested reviews, and discoverable opportunities.
- `/app/inbox`
- `/app/projects/new`
- `/app/organizations/new`
- `/app/runners`
- `/app/settings/profile`
- `/app/settings/account`
- `/app/settings/sessions`
- `/app/settings/notifications`
- `/app/settings/billing`
- `/app/settings/appearance`

### 28.3 Project workspace

Use `/p/[projectSlug]/...` for the authenticated workspace.

- `/p/[projectSlug]` — project activity dashboard.
- `/p/[projectSlug]/channels/[channelId]`
- `/p/[projectSlug]/threads/[threadId]`
- `/p/[projectSlug]/proposals`
- `/p/[projectSlug]/proposals/new`
- `/p/[projectSlug]/proposals/[proposalId]`
- `/p/[projectSlug]/tasks`
- `/p/[projectSlug]/tasks/[taskId]`
- `/p/[projectSlug]/builds`
- `/p/[projectSlug]/builds/[buildSlotId]`
- `/p/[projectSlug]/runs/[runId]`
- `/p/[projectSlug]/agents`
- `/p/[projectSlug]/runners`
- `/p/[projectSlug]/repositories`
- `/p/[projectSlug]/pulls`
- `/p/[projectSlug]/pulls/[repositoryId]/[pullNumber]`
- `/p/[projectSlug]/previews`
- `/p/[projectSlug]/releases`
- `/p/[projectSlug]/resources`
- `/p/[projectSlug]/treasury`
- `/p/[projectSlug]/members`
- `/p/[projectSlug]/audit`
- `/p/[projectSlug]/settings/general`
- `/p/[projectSlug]/settings/access`
- `/p/[projectSlug]/settings/channels`
- `/p/[projectSlug]/settings/contributions`
- `/p/[projectSlug]/settings/integrations`
- `/p/[projectSlug]/settings/runners`
- `/p/[projectSlug]/settings/billing`
- `/p/[projectSlug]/settings/security`

### 28.4 Organization workspace

- `/o/[orgSlug]`
- `/o/[orgSlug]/projects`
- `/o/[orgSlug]/members`
- `/o/[orgSlug]/runners`
- `/o/[orgSlug]/treasury`
- `/o/[orgSlug]/billing`
- `/o/[orgSlug]/policies`
- `/o/[orgSlug]/audit`
- `/o/[orgSlug]/settings`

### 28.5 Build Jam management

- `/app/jams/new` for authorized platform/sponsor accounts.
- `/manage/jams/[jamSlug]`
- `/manage/jams/[jamSlug]/tracks`
- `/manage/jams/[jamSlug]/participants`
- `/manage/jams/[jamSlug]/submissions`
- `/manage/jams/[jamSlug]/judging`
- `/manage/jams/[jamSlug]/sponsor`
- `/manage/jams/[jamSlug]/analytics`

### 28.6 Platform moderation/admin

Protect with platform-admin capabilities.

- `/admin`
- `/admin/moderation`
- `/admin/projects`
- `/admin/users`
- `/admin/jams`
- `/admin/billing`
- `/admin/jobs`
- `/admin/feature-flags`
- `/admin/health`

---

## 29. SCREEN-BY-SCREEN UX SPECIFICATION

### 29.1 Landing page

Use a polished developer-product marketing layout, not the internal Discord shell.

Required sections:

1. Header: logo, Explore, Build Jams, Pricing, Security, Sign in, `Start a project`.
2. Hero:
   - headline: `Build wild things together.`
   - subheadline: `Create a public community or a private startup project. Bring your people, your repositories, and your local agents.`
   - CTAs: `Explore projects` and `Start a project`.
   - an interactive-looking code-built product composition showing a live Build Room, project chat, and PR evidence.
3. Live projects strip with realistic seed data.
4. Three-step explanation: Join, Pledge, Ship.
5. Public/open-source versus private startup mode comparison.
6. Local Runner section explaining credentials remain on the user's machine.
7. Build Jam section with sponsor example.
8. Resource contribution examples: human time, agent run, compute, sponsorship.
9. Pricing summary focused on capacity, not seats.
10. Trust/security section.
11. Final CTA and full footer.

Use generated hero/project artwork only as supplemental assets. The product UI preview must be real HTML/CSS, not a flattened screenshot.

### 29.2 Explore

Reference Devpost/Product Hunt information density with original styling.

Components:

- search field;
- category chips;
- filters: open quests, active build, recently shipped, Build Jam, technology, project kind;
- sorting;
- featured Jam banner;
- project cards with cover, name, tagline, technologies, active builders, open quests, online agents/runners, latest release, and `Join`/`View`;
- compact live-activity column on wide screens;
- infinite cursor pagination or `Load more`, not offset pagination;
- empty and no-results states.

Avoid vanity metrics that do not help joining decisions.

### 29.3 Public project overview

Required:

- cover and project identity;
- public/private/unlisted and project-kind badges;
- follow/join/request-to-build CTA;
- tagline and description;
- technology/license links;
- `Looking for` needs;
- active Build Slots and current builds;
- open quests;
- proposals currently voting;
- latest playable/usable release;
- contributor roster;
- contribution terms;
- project activity;
- sponsor attribution if enabled;
- public channels preview;
- clear path into authenticated workspace.

### 29.4 Project channel

This is the strongest Discord-inspired surface.

Required:

- project rail and project sidebar;
- categorized channels;
- channel header with purpose, pinned items, search, members, notifications;
- virtualized message history;
- date separators;
- human/agent/system message treatments;
- reply/thread affordance;
- reactions;
- mentions;
- task/proposal/PR/build rich embeds;
- attachment upload;
- code block support;
- typing and online status;
- composer with commands and attachment controls;
- right-side member/activity rail or thread rail;
- unread divider and jump-to-present;
- moderation menu;
- optimistic send reconciliation.

Agent messages must be visibly labeled and include the associated run/task where relevant.

### 29.5 Proposal list/detail

List cards show:

- status;
- title;
- author;
- comment count;
- vote window;
- sentiment summary;
- pledged resources;
- maintainer decision state;
- execution readiness.

Detail page sections:

- current immutable revision;
- discussion thread;
- options and vote;
- voter eligibility explanation;
- result without obscuring minority view;
- resource pledge panel;
- maintainer decision panel;
- conditions and rationale;
- linked tasks/build slots/releases;
- revision history;
- audit events.

### 29.6 Tasks/Quests

Reference Linear for speed and density.

Support:

- list and board views;
- command palette actions;
- keyboard navigation;
- filters and saved views;
- status, priority, labels, assignee, proposal, repository, build slot;
- open contributor needs;
- dependency graph/list;
- task detail drawer on desktop and route on mobile;
- acceptance criteria checklist;
- revision history and hash;
- available/accepted pledges;
- `Contribute with my runner` CTA;
- Build Slot quota meter.

Never hide that editing an execution-relevant field invalidates approvals.

### 29.7 Pledge creation modal

Use a multi-step but compact modal/sheet:

1. Select runner.
2. Select Codex capability/model label discovered locally.
3. Set maximum duration, attempts, and expiry.
4. Review repository, paths, network, secrets, and deployment restrictions.
5. Choose manual or automatic start after acceptance.
6. Show exact task revision hash and change-invalidates-pledge warning.
7. Ask local runner to sign.
8. Show offered state.

Include a human-readable policy summary and an expandable machine manifest preview.

### 29.8 Build overview

Show:

- Active Build Slot usage and plan;
- active, paused, review, and completed workstreams;
- repository/branch;
- humans and agents;
- task progress;
- latest checkpoint;
- tests;
- preview;
- PR status;
- resource consumption summary;
- clear blocked reason.

### 29.9 Live Build Room

This is the signature surface.

Desktop layout:

```text
┌──────────────────────────────────────────────────────────────┬────────────────────┐
│ Header: task · branch · status · elapsed · pause/cancel      │ Resources/policy   │
├──────────────────────────────────────────────────────────────┼────────────────────┤
│ Tabs: Activity | Diff | Preview | Tests | Logs | Checkpoints │ Humans/agents      │
│                                                              │ Runner             │
│ Main streaming surface                                       │ Limits             │
│                                                              │ Approvals          │
├──────────────────────────────────────────────────────────────┴────────────────────┤
│ Composer / maintainer instruction / request clarification                         │
└───────────────────────────────────────────────────────────────────────────────────┘
```

Activity timeline must show normalized events such as:

- workspace prepared;
- repository analyzed;
- plan published;
- file modified;
- command executed;
- test failed;
- checkpoint created;
- contributor input requested;
- provider limit reached;
- commit created;
- draft PR opened.

Do not expose hidden reasoning. Provide expandable details, redaction indicators, and raw-log download when authorized.

Controls:

- pause;
- resume when supported;
- cancel;
- revoke lease;
- request checkpoint;
- send bounded instruction;
- open diff;
- open preview;
- open PR.

### 29.10 Agents

Show project-defined agents as community participants with explicit capabilities, not magical autonomous employees.

Each card:

- name;
- role;
- adapter/provider type;
- project scope;
- permissions;
- current task/status;
- last run;
- owner;
- disable/edit actions.

Provider credentials are never displayed or stored for Personal Runners.

### 29.11 Runners

Project runner page:

- Personal Runners contributed to the project;
- Project Runners owned by the Organization;
- online/offline/busy state;
- OS/architecture;
- supported adapters;
- trust/policy mode;
- active runs;
- last heartbeat;
- revoke and policy controls based on authorization.

Do not reveal a Personal Runner's unrelated projects or invasive device details.

### 29.12 Pull request review

Use GitHub's proven information architecture with MULTIPLAYER's design system.

Tabs:

- Conversation;
- Commits;
- Checks;
- Files changed;
- Execution evidence.

Add a linked-work summary:

- originating proposal;
- task revision;
- accepted pledge;
- run/checkpoints;
- agent and runner;
- test results;
- review requirements.

Diff requirements:

- virtualized large file list;
- collapse generated/vendor files;
- syntax highlighting;
- split/unified mode;
- inline comment threads;
- viewed-file state;
- keyboard next/previous file;
- outdated thread handling;
- safe handling of binary files.

### 29.13 Releases and preview

Release pages must be highly shareable.

Show:

- release name/version;
- project cover/demo media;
- playable/usable preview link;
- changelog;
- contributors and agents credited separately;
- linked proposals/tasks/PRs;
- build evidence;
- license;
- remix/fork link when allowed;
- reactions/comments;
- Build Jam badges.

Use Open Graph images generated from code/templates, not private content.

### 29.14 Resources and Treasury

Resource view separates:

- requested resources;
- offered pledges;
- accepted commitments;
- completed contributions;
- sponsorship/capacity;
- Treasury ledger.

Pledge types:

- human hours;
- agent run;
- local compute availability;
- Build Credit sponsorship;
- external non-equity sponsorship.

Make clear whether a resource is estimated, committed, accepted, active, completed, expired, or revoked.

### 29.15 Members

Support:

- role/capability view;
- online status if permitted;
- contribution evidence;
- invitation and approval queue;
- sponsored builder-slot state;
- project ban/revoke;
- bulk role actions with safeguards;
- export for private Organization admins where permitted.

### 29.16 Private startup/Organization dashboard

The Organization surface should feel like the same product, not a separate enterprise skin.

Show:

- private project portfolio;
- Organization Treasury and billing;
- Project Runners;
- invited members;
- sponsored builder capacity;
- policy violations;
- pending reviews;
- active build capacity across projects;
- audit and security settings.

Use a clear `Private` state and never accidentally create public previews.

### 29.17 Build Jam

Public Jam page:

- sponsor hero/banner;
- title and concise challenge;
- countdown/state;
- tracks;
- rules;
- prizes as externally fulfilled information;
- temporary platform capacity supplied;
- participants and team formation;
- live projects;
- schedule;
- judges;
- submission gallery.

Management:

- create/edit Jam;
- sponsor assets;
- grant entitlements;
- participant moderation;
- submission validation;
- rubric and weighted scoring;
- conflict-of-interest declaration;
- result publication;
- CSV export.

### 29.18 Profile

Show:

- avatar, bio, skills, links;
- verified GitHub identity;
- projects founded;
- pinned projects;
- releases shipped;
- accepted contributions;
- review/test evidence;
- fulfilled agent pledges;
- Build Jam results;
- public activity;
- anonymized private-project badge only with consent;
- availability/looking-for-projects state.

Do not make the profile look like a résumé database. It is a builder identity tied to evidence.

### 29.19 Runner desktop

Screens:

- pair/sign in;
- overview;
- connected projects;
- active pledges;
- active run;
- run history;
- capabilities;
- policy/schedule;
- logs;
- updates;
- revoke device.

The overview must prominently show:

- `Runner is online/offline/paused`;
- current task;
- exact project;
- elapsed/maximum time;
- current sandbox mode;
- network permission;
- pause and kill controls;
- local credentials remain local statement.

Use a calm utility-app visual style derived from the main design tokens.

---

## 30. IMAGE GENERATION WORKFLOW FOR DESIGN

Use Image Gen during development to establish and extend the visual system. Do not use image generation as a substitute for coding the interface.

### 30.1 Tool selection

Use this order:

1. If the execution environment exposes a native `image_gen` tool, use it directly.
2. Otherwise, if `OPENAI_API_KEY` is available, use the official OpenAI image generation capability through the Responses API or Images API with the current high-quality GPT Image model. Default configuration may use `gpt-image-2`, but keep the model configurable through `OPENAI_IMAGE_MODEL`.
3. If credentials are absent, implement `scripts/generate-design-references.ts`, all prompts, output directories, and deterministic manifest handling; continue building the UI from the explicit design system in this specification. Do not stop the product build.

The generated images are development design references. Do not upload provider credentials to the browser.

### 30.2 Required design artifacts

Create:

- `design/reference-matrix.md`
- `design/design-dna.md`
- `design/tokens/tokens.json`
- `design/screen-manifest.json`
- `design/prompts/master-board.md`
- one prompt file per canonical screen;
- generated PNG/WebP references under `design/generated/`;
- metadata JSON for every generation: model, prompt file, source references, dimensions, date, and output filename;
- `docs/product/visual-qa.md`.

### 30.3 Canonical generated screens

Generate at least these eight coherent 1440×900 desktop references:

1. `01-explore.png`
2. `02-project-channel.png`
3. `03-proposal-detail.png`
4. `04-task-and-pledge.png`
5. `05-live-build-room.png`
6. `06-pull-request-review.png`
7. `07-private-startup.png`
8. `08-build-jam.png`

Also generate:

- one 390×844 mobile project-channel reference;
- one 390×844 mobile Build Room reference;
- one runner desktop reference;
- a marketing hero composition;
- six demo project cover images;
- two Build Jam banners;
- three restrained empty-state illustrations.

### 30.4 Master design-board prompt

Use the following as the foundation, adapting only the named screen content:

```text
Create an original high-fidelity product design reference for a community-first multiplayer software creation network named MULTIPLAYER. The product lets people and local coding agents build public open-source projects, games, Build Jams, or fully private startup projects together.

Visual direction: dark-first, serious developer software with social energy; dense but highly readable; original design language. Structurally combine a narrow project/server rail and contextual project navigation inspired by community chat applications, rigorous code-review information architecture inspired by modern Git platforms, compact keyboard-first task management, and a live agent execution workspace. Do not copy any logo, exact proprietary layout, brand color, icon, wording, or visual asset from an existing product.

Canvas: 1440x900 desktop application. Use a 56px far-left project rail, a 248px project navigation sidebar, a flexible main content surface, and an optional 288px contextual rail. Dark canvas #0b0f14, sidebar #131922, surface #171e28, elevated #1d2632, restrained borders #273241, primary text #f2f5f8, secondary #a7b1bf, original violet accent #7b6df6, cyan secondary accent #38bdf8, green success, amber warning, coral danger. Compact 14px sans typography with monospaced code. 6–8px radius, minimal shadows, no glassmorphism, no excessive gradients, no giant rounded cards.

Show realistic project data for a collaborative open-source science-fiction game called Neon Colony. Humans and agents must be visually distinguishable. Include strong hierarchy, precise spacing, accessible contrast, status badges, avatars, code/build artifacts, and believable controls. The interface should look implementable in React, not like concept art. Avoid illegible tiny text and avoid decorative UI that has no function.

SCREEN-SPECIFIC REQUIREMENTS:
[INSERT SCREEN REQUIREMENTS]
```

### 30.5 Consistency procedure

- Generate the master board and canonical screens first.
- Select one canonical screen as the visual anchor.
- For later screens, provide the anchor image as an image reference/edit input and instruct the model to preserve palette, typography, component geometry, spacing, sidebar, icon style, and density.
- Do not generate every screen in unrelated sessions without visual references.
- Compare generated concepts against the fixed token system; the token system wins when the image is inconsistent.
- Implement actual UI in React/CSS.
- Use generated imagery only for covers, banners, hero art, and empty-state illustration where appropriate.
- Never ship a raster screenshot as an interactive application screen.
- Never rely on generated image text as product copy.

### 30.6 Screen-specific Image Gen requirements

#### Explore

```text
Show the public Explore surface with a slim top search/filter bar, featured sponsored Build Jam banner, a grid/list of active project cards, open-quest indicators, active builder counts, latest releases, technology tags, and a restrained live activity rail. Make joining a project feel immediate and social.
```

#### Project channel

```text
Show the full four-column project workspace. Project rail at far left, Neon Colony channel navigation next, central #current-build conversation with human, agent, task, PR, and build-status messages, and a right member/activity rail. Include a rich message composer and a visible active Build Room entry without copying Discord branding.
```

#### Proposal detail

```text
Show a proposal titled Autonomous Alien Ecosystems. Separate community sentiment, maintainer decision, pledged resources, and execution readiness into clear areas. Include comments, vote options, conditions, resource progress, and linked tasks.
```

#### Task and pledge

```text
Show a compact Linear-like task list behind a detailed task panel. Open a contribution pledge sheet selecting a Personal Runner, Codex capability, 12-hour maximum, two attempts, workspace-write scope, restricted network, no deployment, task revision hash, and Auto-start after acceptance.
```

#### Live Build Room

```text
Show a signature real-time agent run. Header with task, branch, status, elapsed time, pause/cancel. Main tabs Activity, Diff, Preview, Tests, Logs, Checkpoints. Activity contains normalized events and test evidence. Right rail shows humans, agents, runner, limits, permissions, and approvals. Make it feel live, trustworthy, and technically precise.
```

#### Pull request review

```text
Show a Git-platform-quality pull request review integrated into the project shell. Tabs Conversation, Commits, Checks, Files changed, Execution evidence. Include file tree, split diff, inline review thread, task revision, accepted pledge, runner, checkpoints, tests, and draft status.
```

#### Private startup

```text
Show a fully private startup Organization workspace using the same visual language. Include private project portfolio, invited members, sponsored builder slots, project runners, central Treasury/billing account, pending reviews, active Build Slot utilization, and audit/security status. It must not look like build-in-public.
```

#### Build Jam

```text
Show a sponsored Build Jam page with an original sponsor banner, countdown, challenge tracks, capacity grants, teams looking for members, live projects, judges, schedule, prizes handled externally, and a high-quality submission gallery.
```

### 30.7 Visual implementation loop

For each canonical route:

1. Generate or load the design reference.
2. Implement the route using real components and seed data.
3. Capture a Playwright screenshot at the same viewport.
4. Compare structure, density, hierarchy, spacing, and visual language.
5. Fix implementation inconsistencies.
6. Add a visual-regression baseline.
7. Verify accessibility and responsive behavior.

Do not pursue arbitrary pixel matching to generated artifacts when it harms accessibility or functional clarity.

---

## 31. COMPONENT SYSTEM

Build and document reusable components under `packages/ui` and Storybook or an equivalent isolated component environment.

Required component families:

### Foundations

- Button variants.
- Icon button.
- Input, textarea, select, combobox.
- Checkbox, radio, switch.
- Badge/status chip.
- Avatar and avatar stack.
- Tooltip.
- Popover.
- Dropdown/context menu.
- Modal/dialog.
- Drawer/sheet.
- Tabs.
- Segmented control.
- Breadcrumb.
- Skeleton.
- Empty state.
- Error state.
- Toast with restrained use.
- Command palette.
- Keyboard shortcut hint.

### Community

- Project rail item.
- Channel tree item.
- Message.
- Agent message.
- System event message.
- Thread preview.
- Reaction bar.
- Mention picker.
- Rich embed for task/proposal/PR/build/release.
- Composer.
- Member row.
- Presence indicator.

### Project execution

- Task row/card.
- Acceptance-criteria list.
- Task revision badge.
- Build Slot card/meter.
- Pledge card.
- Runner card.
- Agent card.
- Run status header.
- Event timeline.
- Command result.
- Test summary.
- Checkpoint card.
- Permission summary.
- Diff viewer wrapper.
- Preview frame.
- Artifact browser.
- Provider-limit state.

### Governance and resources

- Proposal card.
- Poll option.
- Vote summary.
- Maintainer decision card.
- Resource progress.
- Treasury balance.
- Ledger table.
- Sponsor badge.
- Bounty card.

### Discovery and Jams

- Project discovery card.
- Need chip.
- Release card.
- Build Jam card.
- Track card.
- Submission card.
- Countdown.
- Judge score form.

Every component must include keyboard behavior, ARIA semantics, disabled/loading states, and visual tests.


---

## 32. PERFORMANCE REQUIREMENTS

Set measurable budgets and test them.

### 32.1 Web targets

For representative production-like conditions:

- Public cached route p75 LCP: <= 2.5 seconds on mid-tier mobile.
- Authenticated project shell initial useful render: <= 2.5 seconds on broadband desktop after auth.
- Input response/INP: <= 200 ms p75.
- CLS: <= 0.1.
- Project/channel navigation after data warm-up: perceived <= 300 ms.
- Message send acknowledgement under normal regional latency: p95 <= 750 ms.
- Realtime message fanout: p95 <= 1 second.
- Runner milestone event to viewer: p95 <= 1.5 seconds.
- Command palette open: <= 100 ms.
- Task list interaction: maintain 60 fps for 2,000 rendered/virtualized records.
- PR file list remains usable with 500 files and large diffs through virtualization/lazy loading.

These are engineering targets, not marketing claims. Document measured local/staging results and environment.

### 32.2 Bundle budgets

- Keep the initial public landing JS lean.
- Do not load chat editor, diff renderer, code highlighter, charts, or admin modules on unrelated routes.
- Dynamically import heavy route-specific components.
- Analyze bundles in CI.
- Set route-specific size budgets and fail CI on major unexplained regression.

### 32.3 Database

- Keyset pagination for messages/activity/tasks where order is temporal.
- Avoid N+1 queries.
- Use aggregate tables/materialized projections for expensive public metrics.
- Cache public project pages with tag-based invalidation.
- Private routes default to uncached/no-store unless safely scoped.
- Use connection pooling suitable for serverless workloads.
- Keep RLS predicates index-friendly.
- Use bounded result sets.

### 32.4 Images and storage

- Responsive sizes and modern formats.
- Signed direct upload.
- Lazy load below fold.
- Do not store base64 blobs in Postgres.
- Expire raw run artifacts based on plan.
- Compress text logs before R2 upload.

### 32.5 Realtime

- Batch presence and runner events.
- Do not broadcast full task/project objects when an ID/version change event is sufficient.
- Reconnect with jitter.
- Backfill from durable state after missed events.
- Apply per-room and per-user rate limits.
- Monitor subscription authorization latency.

---

## 33. COST ENGINEERING

The architecture must support a low-cost beta because local execution is the primary model.

### 33.1 Do not pay for user model inference in v1

- Personal Runner uses the user's local Codex authentication or API key.
- Project Runner uses credentials funded/owned by the project and stored locally.
- The platform does not proxy prompts through a central paid model account.
- Image generation is a development/design workflow, not a per-page runtime dependency.

### 33.2 Cost controls

Implement:

- plan-based storage quotas;
- raw log retention;
- attachment size limits;
- direct-to-R2 uploads;
- compressed event chunks;
- batched WebSocket events;
- idle hibernation in Durable Objects;
- email digesting;
- rate limits;
- archive behavior;
- public page caching;
- feature flags for expensive functions;
- project-level cost/usage dashboard;
- platform admin cost indicators.

### 33.3 No hidden unbounded cost paths

Guard against:

- unlimited attachment upload;
- storing every token/event as a database row;
- one email per activity event;
- per-message image generation;
- rendering repository contents through the platform unnecessarily;
- unbounded webhook retries;
- global fanout for private room events;
- expensive offset pagination;
- long-running serverless HTTP requests;
- always-awake WebSocket compute.

### 33.4 Usage meters

Expose honest meters:

- owned active projects;
- external Active Builder projects;
- sponsored slots;
- Active Build Slots;
- concurrent local runs;
- repositories;
- attachment storage;
- retention tier;
- Build Jam temporary grants.

Do not manufacture token usage for a ChatGPT-authenticated Codex run when the provider does not expose an authoritative amount. Show wall-clock duration, attempts, events, and provider-reported usage only when reliably available.

---

## 34. ACCESSIBILITY

Target WCAG 2.2 AA.

Required:

- keyboard-complete project navigation;
- visible focus indicators;
- semantic headings and landmarks;
- correct labels/descriptions;
- screen-reader announcements for new messages and run status without flooding;
- accessible dialogs and menus;
- reduced motion;
- contrast validation;
- non-color status indicators;
- accessible diff additions/deletions;
- captions/alt text for generated illustrative assets;
- skip links;
- touch targets on mobile;
- no drag-only interactions;
- polling/voting usable without pointer;
- charts accompanied by tables or textual summaries.

Run automated axe checks and perform documented manual keyboard tests on critical routes.

---

## 35. INTERNATIONALIZATION

- Default product language: English.
- Implement complete Spanish localization for all v1 user-visible strings.
- Use locale-aware dates, numbers, durations, and currencies.
- Store UTC timestamps.
- Respect user timezone.
- Do not bake copy into database enums.
- Keep user-generated content in the language authored.
- Support project-level preferred language as metadata/filter.
- Ensure layouts tolerate 30–40% text expansion.

---

## 36. ANALYTICS AND OBSERVABILITY

### 36.1 Product analytics

Track a small privacy-conscious event taxonomy:

- account completed onboarding;
- project created;
- project joined/followed;
- builder request accepted;
- proposal created/voted/decided;
- task created/claimed;
- pledge offered/accepted;
- runner paired;
- run started/completed/failed;
- PR opened;
- release shipped;
- Build Jam registered/submitted;
- upgrade started/completed.

Never send private project names, message contents, repository file paths, task text, or secrets to third-party analytics.

Use an `AnalyticsSink` interface. Provide internal event persistence and optional PostHog or equivalent behind configuration.

### 36.2 Operational observability

Implement:

- structured JSON logs;
- trace IDs across web, DB job, edge gateway, runner, and GitHub events;
- Sentry or equivalent error capture behind configuration;
- OpenTelemetry scaffolding;
- health endpoints;
- runner gateway metrics;
- webhook lag/failure metrics;
- outbox backlog metrics;
- RLS authorization latency observation;
- database slow-query logging guidance;
- artifact storage and retention dashboards;
- uptime checks.

Redact:

- authorization headers;
- cookies;
- provider tokens;
- API keys;
- GitHub tokens;
- private message bodies;
- raw code unless explicitly captured in a protected artifact;
- local filesystem paths beyond a safe relative workspace path.

---

## 37. EMAIL AND NOTIFICATION COPY

Create polished transactional templates for:

- magic link;
- project invitation;
- Organization invitation;
- builder request;
- pledge accepted;
- pledge invalidated after task revision;
- runner blocked/offline;
- run completed/failed;
- review requested;
- Build Jam deadline;
- subscription/payment issue;
- capacity threshold.

Keep emails concise and link to the exact route. Never include private task/message content in an email unless the user explicitly opted in and the template is designed for it.

---

## 38. API DESIGN

### 38.1 Boundaries

- Browser-first interactions may use Server Actions and server-rendered queries.
- Runner and desktop clients use `/api/v1/...` HTTP plus versioned WebSocket protocol.
- Webhooks use dedicated endpoints.
- Generate OpenAPI documentation for versioned HTTP endpoints.
- Validate all inputs/outputs with shared schemas.

### 38.2 Representative HTTP endpoints

Implement equivalent endpoints with exact schemas documented:

```text
POST   /api/v1/runner/pairing-codes
POST   /api/v1/runner/pair
POST   /api/v1/runner/heartbeat
GET    /api/v1/runner/leases
POST   /api/v1/runner/leases/:id/claim
POST   /api/v1/runner/leases/:id/reject
POST   /api/v1/runs/:id/events/batch
POST   /api/v1/runs/:id/checkpoints
POST   /api/v1/runs/:id/artifacts/presign
POST   /api/v1/runs/:id/complete
POST   /api/v1/runs/:id/fail
POST   /api/v1/runs/:id/cancel-ack
GET    /api/v1/runs/:id/manifest
GET    /api/v1/config/runner-min-version
POST   /api/webhooks/github
POST   /api/webhooks/lemonsqueezy
```

Sensitive runner endpoints should use the device credential/signature, not an ordinary browser cookie.

### 38.3 Idempotency

Require idempotency keys for:

- message creation;
- pledge submission;
- lease claim;
- run event batch;
- checkpoint upload;
- run completion;
- billing webhook;
- GitHub webhook;
- sponsorship purchase allocation.

### 38.4 Error format

Use a typed machine-readable error format:

```json
{
  "error": {
    "code": "TASK_REVISION_MISMATCH",
    "message": "This pledge was signed for an older task revision.",
    "requestId": "...",
    "details": {
      "expectedRevision": 8,
      "pledgedRevision": 7
    }
  }
}
```

Do not leak private identifiers or internal stack traces.

---

## 39. STATE MACHINES AND DOMAIN RULES

Implement state transitions in `packages/domain`, with pure functions and transactional application. Do not let arbitrary UI updates set status strings.

### 39.1 Proposal transitions

Allowed transitions must account for permissions, revision, vote window, and decision.

Example:

- `DRAFT → DISCUSSION`
- `DISCUSSION → VOTING`
- `VOTING → DECIDED_APPROVED | DECIDED_REJECTED | DEFERRED`
- `DECIDED_APPROVED → IMPLEMENTING`
- `IMPLEMENTING → DELIVERED`
- appropriate states → `SUPERSEDED | CANCELLED`

Closing a vote must persist result projection and exact proposal revision.

### 39.2 Task transitions

- `BACKLOG → READY`
- `READY → CLAIMED`
- `CLAIMED → IN_PROGRESS`
- `IN_PROGRESS ↔ BLOCKED`
- `IN_PROGRESS → IN_REVIEW`
- `IN_REVIEW → DONE | IN_PROGRESS`
- valid states → `CANCELLED`

Task `DONE` requires evidence type appropriate to the task or authorized manual completion reason.

### 39.3 Pledge transitions

- `DRAFT → OFFERED`
- `OFFERED → ACCEPTED | REJECTED | REVOKED | EXPIRED | INVALIDATED`
- `ACCEPTED → LEASED | REVOKED | INVALIDATED`
- `LEASED → RUNNING | BLOCKED | EXPIRED`
- `RUNNING → COMPLETED | FAILED | BLOCKED | REVOKED`

### 39.4 Run transitions

Enforce expected transitions and terminal-state idempotency. A late event cannot revive a terminal run.

### 39.5 Build Slot transitions and quota

Quota check and state update occur in one transaction/advisory lock or equivalent safe mechanism to prevent concurrent over-allocation.

### 39.6 Entitlement invariants

- community membership is not blocked by Builder quota;
- only active builder participation consumes personal external-builder entitlement;
- project-sponsored builder grant bypasses the personal count for that project;
- accepted private invitation never demands personal payment;
- plan downgrade does not delete data;
- archived projects do not consume owner quota;
- active capacity cannot exceed effective entitlement without an explicit grace/overage state.

Use property-based tests for these invariants.

---

## 40. SEED DATA AND DEMO EXPERIENCE

Create realistic, coherent seed data, not lorem ipsum.

### 40.1 Demo users

Seed at least:

- founder/owner;
- maintainer;
- reviewer;
- builder with Personal Runner;
- sponsor;
- observer;
- private startup member;
- platform moderator.

Provide safe development-only login helpers or documented local Supabase accounts.

### 40.2 Demo projects

1. **Neon Colony** — public open-source multiplayer science-fiction browser game.
2. **LocalMind** — public local-first AI memory toolkit.
3. **Autonomous Cyber Range** — public cybersecurity simulation project.
4. **Pixel Commons** — Community Jam collaborative pixel world.
5. **Orbital Maps** — public satellite visualization tool.
6. **Project Aster** — fully private startup project.

Each needs:

- cover art;
- categories;
- members;
- channels/messages;
- proposals;
- tasks;
- Build Slots;
- a runner;
- runs/events;
- PRs/checks in mock mode;
- releases;
- resource pledges;
- contribution evidence.

### 40.3 Demo Build Jam

Create `Agentic Game Jam 2026` with:

- sponsor;
- dates/state;
- three tracks;
- capacity grants;
- rules;
- judges;
- teams/projects;
- submissions;
- sample scoring.

Clearly mark all demo content in development environments.

---

## 41. TESTING STRATEGY

### 41.1 Unit tests

Use Vitest for TypeScript domain/services and Rust tests for runner core.

Test:

- state transitions;
- capability mapping;
- quota resolution;
- entitlement precedence;
- task hashing/canonicalization;
- pledge signatures;
- lease issuance/claim;
- event ordering/deduplication;
- trending score;
- reputation projection;
- retention calculation;
- webhook normalization;
- billing webhook mapping.

### 41.2 Property-based tests

Use `fast-check` or equivalent for:

- entitlement combinations;
- task revision changes always invalidate affected pledge;
- lease token cannot be reused;
- terminal run cannot transition back;
- active Build Slots never exceed entitlement under concurrent commands;
- private project never becomes visible through query combinations;
- ledger balance equals valid append-only entries.

### 41.3 Database integration tests

Run local Supabase/Postgres in CI.

Test:

- migrations from zero;
- rollback strategy/documentation;
- constraints;
- RLS matrices;
- concurrent Build Slot activation;
- webhook idempotency;
- outbox retry;
- keyset pagination;
- search visibility;
- private project non-enumeration.

### 41.4 Runner protocol tests

Create a simulated runner and simulated Codex adapter.

Test:

- pair;
- capability report;
- pledge signing;
- maintainer acceptance;
- lease claim;
- manifest mismatch;
- event streaming;
- disconnect/reconnect;
- duplicate event batch;
- cancellation;
- timeout;
- provider limit;
- checkpoint and resume;
- branch/PR mock completion;
- revoked runner;
- expired lease;
- server replay attempt.

### 41.5 E2E tests

Use Playwright.

Required scenarios:

1. Sign in and complete onboarding.
2. Create a public project.
3. Create an unlisted project.
4. Create a private startup Organization/project.
5. Invite a user who joins without paying.
6. Follow/join more than three public communities socially without paywall.
7. Hit the free external Active Builder limit and receive a clear sponsored/upgrade path.
8. Hit the three-active-owned-project limit.
9. Create proposal, vote, decide, and convert to tasks.
10. Activate five free Build Slots and block the sixth.
11. Apply a Capacity Pass and activate more capacity.
12. Pair simulated Personal Runner.
13. Offer signed pledge.
14. Accept pledge and auto-start simulation.
15. Stream Build Room events.
16. Edit task and prove old pledge/lease invalidation.
17. Complete run and create mock draft PR.
18. Review PR and mark task done through verified evidence.
19. Register a Project Runner for private startup plan.
20. Create and submit to Build Jam.
21. Verify private project cannot be discovered by unauthorized user.
22. Verify downgrade does not destroy data.
23. Report/moderate abusive content.
24. Switch English/Spanish.
25. Exercise mobile project/channel/build flow.

### 41.6 Visual regression

Capture canonical routes at:

- 1440×900;
- 1280×800;
- 768×1024;
- 390×844.

Use stable seed data, disable nondeterministic timestamps/animations, and maintain baselines.

### 41.7 Accessibility tests

Use axe in E2E and documented manual checks for:

- project navigation;
- channel messaging;
- proposal voting;
- task pledge modal;
- Build Room controls;
- PR inline review;
- runner desktop critical controls.

### 41.8 Load tests

Use k6 or equivalent.

Scenarios:

- public Explore reads;
- 1,000 concurrent chat connections in a project distribution;
- 100 active Build Rooms with batched events;
- burst of 100 messages/second across rooms;
- GitHub webhook burst;
- runner reconnect storm;
- task list/search at realistic data volume;
- entitlement/quota concurrent activation.

Document observed bottlenecks and tuning. Do not assert unsupported scale.

---

## 42. CI/CD

Create GitHub Actions workflows for:

- install/cache;
- format check;
- lint;
- TypeScript type check;
- Rust format/clippy/test;
- unit tests;
- database migration and RLS tests;
- integration tests;
- production web build;
- edge worker build;
- runner build matrix;
- Playwright E2E;
- accessibility;
- visual regression on controlled runs;
- dependency review;
- secret scan;
- CodeQL or equivalent;
- container scan where applicable;
- signed release scaffolding for runner.

Use preview environments for pull requests when credentials permit.

Database migrations must be reviewed artifacts. Prevent production application deployment when required migrations are missing or incompatible.

---

## 43. ENVIRONMENT CONFIGURATION

Create a validated `.env.example` with grouped documentation.

Representative variables:

```text
# App
NEXT_PUBLIC_APP_NAME=MULTIPLAYER
NEXT_PUBLIC_APP_URL=
APP_ENV=

# Supabase
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
DATABASE_URL=
DATABASE_POOLER_URL=

# GitHub App
GITHUB_APP_ID=
GITHUB_APP_CLIENT_ID=
GITHUB_APP_CLIENT_SECRET=
GITHUB_APP_PRIVATE_KEY=
GITHUB_WEBHOOK_SECRET=

# Cloudflare
CLOUDFLARE_ACCOUNT_ID=
CLOUDFLARE_API_TOKEN=
R2_BUCKET=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_ENDPOINT=
RUNNER_GATEWAY_URL=
RUNNER_GATEWAY_SIGNING_KEY=

# Billing
LEMONSQUEEZY_API_KEY=
LEMONSQUEEZY_STORE_ID=
LEMONSQUEEZY_WEBHOOK_SECRET=
LEMONSQUEEZY_VARIANT_BUILDER_PLUS=
LEMONSQUEEZY_VARIANT_PROJECT_BOOST=
LEMONSQUEEZY_VARIANT_PROJECT_SCALE=
LEMONSQUEEZY_VARIANT_CAPACITY_PASS=

# Email
RESEND_API_KEY=
EMAIL_FROM=

# Image design workflow
OPENAI_API_KEY=
OPENAI_IMAGE_MODEL=gpt-image-2
IMAGE_GENERATION_ENABLED=false

# Observability
SENTRY_DSN=
NEXT_PUBLIC_SENTRY_DSN=
OTEL_EXPORTER_OTLP_ENDPOINT=
POSTHOG_KEY=
POSTHOG_HOST=

# Security/operations
APP_ENCRYPTION_KEY=
AUDIT_HASH_KEY=
CRON_SECRET=
INTERNAL_API_SECRET=
```

Requirements:

- fail fast on missing required production variables;
- allow local mock mode for optional integrations;
- never expose server secrets with `NEXT_PUBLIC_`;
- redact secrets from diagnostic output;
- document key rotation.

---

## 44. LOCAL DEVELOPMENT

Provide one-command setup as far as practical.

Expected flow:

```bash
pnpm install
pnpm dev:services
pnpm db:reset
pnpm seed
pnpm dev
```

Runner:

```bash
pnpm runner:dev
# or
cargo run -p runner-cli -- pair
```

Include:

- local Supabase configuration;
- local mock GitHub mode;
- local billing webhook fixtures;
- simulated runner and Codex provider;
- deterministic seed;
- R2 local adapter or MinIO-compatible dev mode;
- commands for all tests;
- troubleshooting.

Do not require real paid API access to exercise the complete automated-run UX in development. Use the simulated adapter, while keeping real Codex integration implemented.

---

## 45. DOCUMENTATION DELIVERABLES

Create high-quality documentation:

### Root

- `README.md`
- `CONTRIBUTING.md`
- `SECURITY.md`
- `LICENSE` appropriate to repository intent or clearly request selection if not given.
- `.env.example`

### Product

- `docs/product/product-spec.md`
- `docs/product/roles-capabilities.md`
- `docs/product/entitlements.md`
- `docs/product/state-machines.md`
- `docs/product/visual-qa.md`

### Architecture

- `docs/architecture/overview.md`
- `docs/architecture/data-model.md`
- `docs/architecture/realtime.md`
- `docs/architecture/runner.md`
- `docs/architecture/github.md`
- `docs/architecture/billing.md`
- `docs/architecture/deployment.md`
- Mermaid diagrams that render correctly.

### Security

- `docs/security/threat-model.md`
- `docs/security/runner-security.md`
- `docs/security/rls-policy-matrix.md`
- `docs/security/incident-response.md`
- `docs/security/data-retention.md`

### Operations

- `docs/operations/local-development.md`
- `docs/operations/deployment.md`
- `docs/operations/database-migrations.md`
- `docs/operations/backups.md`
- `docs/operations/runner-releases.md`
- `docs/operations/webhook-reconciliation.md`
- `docs/operations/cost-controls.md`

### ADRs

At minimum:

- Supabase/Postgres and RLS.
- GitHub as code source of truth.
- Supabase Realtime plus separate runner gateway.
- Local-first runner execution.
- Signed task/pledge/lease protocol.
- R2 for artifacts.
- Entitlement-based monetization rather than seats.
- No managed compute in v1.
- Image generation as design reference, not raster UI.

---

## 46. IMPLEMENTATION PHASES

Implement sequentially, but continue through all phases.

### Phase 0 — Repository audit and design

- inspect repository;
- establish monorepo/tooling;
- create ADRs and status document;
- create domain glossary and state machines;
- create Image Gen design artifacts and canonical direction;
- create base design system and Storybook.

### Phase 1 — Identity, database, and tenant security

- Supabase local setup;
- migrations;
- Auth;
- profiles;
- Organizations/projects/memberships;
- RLS and capability system;
- invitations;
- project modes;
- tests.

### Phase 2 — Public network and project shell

- landing;
- Explore/search;
- public profiles/project pages;
- project rail/sidebar;
- channels/messages/threads/reactions/mentions;
- attachments;
- responsive shell;
- notifications basics.

### Phase 3 — Governance and work

- proposals/polls/decisions;
- tasks/quests;
- task revisions/hashes;
- build slots;
- quotas;
- resource pledges;
- project resources views.

### Phase 4 — GitHub

- GitHub App setup;
- repository connection;
- webhooks;
- cache/reconciliation;
- PR/check/release surfaces;
- mock mode and tests.

### Phase 5 — Runner protocol and simulated execution

- edge gateway;
- device pairing;
- runner protocol;
- Rust core/CLI/Tauri shell;
- simulated adapter;
- pledges/manifests/leases;
- Build Room;
- cancellation/checkpoint/reconnect;
- E2E flow.

### Phase 6 — Real Codex adapter

- detect local Codex;
- app-server integration where possible;
- CLI structured-output fallback;
- safe workspace;
- events;
- provider limit handling;
- Git branch/fork/PR completion;
- documentation.

### Phase 7 — Billing and Treasury

- plan definitions;
- entitlement engine;
- quota meters/enforcement;
- Lemon Squeezy adapter/webhooks;
- Capacity Pass;
- sponsorship allocation;
- non-withdrawable ledger;
- billing UI.

### Phase 8 — Private startups and Project Runners

- Organization portfolio;
- private project privacy verification;
- sponsored builder slots;
- Project Runner;
- Organization policies/audit;
- private contribution terms.

### Phase 9 — Build Jams

- Jam directory/detail;
- sponsor management;
- tracks/rules/teams;
- entitlement grants;
- submissions/judging/gallery;
- seed Jam.

### Phase 10 — Trust, polish, and release

- moderation;
- reputation;
- full notification preferences;
- analytics/observability;
- accessibility;
- visual regression;
- load testing;
- security review;
- performance tuning;
- deployment docs;
- final production builds.

After each phase:

- update `docs/implementation-status.md`;
- run relevant tests;
- fix regressions;
- keep a coherent demo path.

---

## 47. REQUIRED ACCEPTANCE SCENARIOS

The product is not complete until these scenarios pass with real persistence and authorization.

### Scenario A — Public open-source contribution

- Alice discovers Neon Colony.
- Alice joins socially for free.
- Alice requests Builder access.
- Maintainer grants it.
- Alice offers a signed 2-hour Codex pledge on a task.
- Maintainer accepts.
- Simulated or real local runner starts automatically.
- Build Room streams events.
- Runner creates a branch/fork and draft PR.
- Reviewer comments and approves.
- Task completes with evidence.
- Alice receives verified contribution history.

### Scenario B — Task bait-and-switch protection

- Alice signs a pledge for task revision 4.
- Maintainer changes an acceptance criterion, creating revision 5.
- Old pledge becomes `INVALIDATED`.
- Existing unused lease cannot be claimed.
- UI explains the change.
- Alice must sign a new pledge.

### Scenario C — Private startup

- Founder creates Organization and private Project Aster.
- Project does not appear in search, public profile, metadata, or unauthorized API response.
- Founder invites 30 users.
- Invitees do not pay to join.
- Project/Organization sponsors builder capacity according to plan.
- Organization registers a Project Runner.
- Private run, PR, messages, audit, Treasury, and billing remain tenant-isolated.

### Scenario D — Free limits and monetization

- Free user creates three active projects.
- Fourth active project is blocked with archive/upgrade options.
- User joins more than three public projects socially without charge.
- User becomes Active Builder in three external projects.
- Fourth unsponsored Active Builder membership is blocked.
- A paid project sponsors the fourth slot and the user proceeds without paying.
- A Free Project activates five Build Slots.
- Sixth is blocked.
- Sponsor buys a Capacity Pass.
- Additional slots activate for 30 days.

### Scenario E — Provider limit

- Runner begins a task.
- Simulated Codex adapter reports provider usage limit.
- Run moves to `BLOCKED_PROVIDER_LIMIT`.
- Checkpoint remains.
- Maintainer can wait, accept another pledge, or request a new execution route.
- System does not bypass provider restrictions.

### Scenario F — Build Jam

- Sponsor creates Jam with temporary capacity.
- Users form team and create Jam project.
- Temporary entitlements apply only for valid dates.
- Team submits release/demo.
- Judges score with rubric.
- Results publish to gallery.
- Temporary grants expire without deleting project data.

### Scenario G — Security

- Unauthorized user cannot enumerate private project.
- Forged GitHub webhook fails.
- Replayed lease fails.
- Runner refuses mismatched manifest.
- Runner refuses prohibited network/filesystem request.
- Revoked runner disconnects and cannot claim new work.
- Dangerous attachment is quarantined/not rendered.
- RLS tests pass.

---

## 48. DEFINITION OF DONE

All of the following are required:

### Product

- Every v1 route exists and is connected through navigation.
- Core workflows use real database state.
- Public, unlisted, and private modes work.
- No user is charged merely to join.
- Quotas and sponsorship rules are enforced.
- Build Room and runner simulation work end to end.
- Real Codex adapter is implemented and documented.
- GitHub App integration is implemented with mock/test mode.
- Billing adapter is implemented with webhook fixtures.
- Build Jam works end to end.

### UI

- Canonical screens follow one coherent design system.
- Image Gen reference workflow and artifacts exist.
- Actual interface is code, accessible, responsive, and interactive.
- No default shadcn appearance.
- No copied logos/assets/trade dress.
- Loading, empty, error, permission, and offline states exist.
- Visual baselines pass.

### Architecture

- Migrations are complete.
- RLS covers tenant tables.
- Domain state machines are centralized.
- Realtime and runner protocols are versioned.
- Credentials remain local.
- Raw logs are stored outside Postgres.
- Outbox/idempotency is implemented.
- Integration adapters are replaceable.

### Quality

- Formatting passes.
- Lint passes.
- Type check passes.
- Rust checks pass.
- Unit tests pass.
- Integration and RLS tests pass.
- E2E acceptance scenarios pass.
- Accessibility checks pass.
- Production builds pass.
- No critical/high dependency vulnerability is knowingly left without documented mitigation.
- No secrets are committed.
- No core-route console errors.

### Documentation

- Setup is reproducible.
- Environment variables are documented.
- Architecture and threat model are current.
- Deployment/runbook exists.
- External setup steps are exact.
- The final completion report is honest.

---

## 49. FINAL ENGINEERING JUDGMENT RULES

When choosing between alternatives, apply this order:

1. Protect user machines and private project data.
2. Preserve exact authorization and auditability.
3. Keep model credentials local.
4. Keep GitHub authoritative for code.
5. Keep joining and community participation free.
6. Monetize parallel project capacity and advanced operation, not seats.
7. Minimize recurring platform compute and storage cost.
8. Preserve a clear path to scale.
9. Favor responsive, keyboard-efficient product UX.
10. Avoid unnecessary vendors and infrastructure.

When a specification detail conflicts with these principles, use the principles and document the decision.

Now execute the complete build. Do not stop after planning, scaffolding, or generating design images. Implement, test, inspect, repair, and deliver the complete working product.
