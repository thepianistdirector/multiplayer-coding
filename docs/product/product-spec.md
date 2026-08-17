<!-- generated-by: gsd-doc-writer -->
# Product Specification

**Product name:** MULTIPLAYER (configurable via `NEXT_PUBLIC_APP_NAME`)
**Promise:** Join a project. Bring your skills or your agents. Build something real together.
**Secondary copy:** Build wild things together. / People join for free. Agents run locally. Projects pay only when they need more capacity.

## 1. What MULTIPLAYER is

A community-first multiplayer network where people create public, unlisted, or private projects; coordinate conversations, proposals, tasks, code review, releases, and Build Jams; and contribute human work, local agents, compute, or project funding to build real software, games, open-source tools, research projects, and private startups together.

The primary object is a **living project**, not a company workspace, chat server, or repository.

A project may contain:

- a public or private community
- channels, threads, announcements, and presence
- one or many connected GitHub repositories
- proposals and polls
- maintainer decisions
- quests/tasks and dependencies
- Active Build Slots (parallel workstreams)
- human contributors
- project agents and personal agents
- local Personal Runners and organization-owned Project Runners
- immutable task revisions and execution approvals
- live Build Rooms
- diffs, checks, previews, pull requests, and releases
- resource pledges
- a non-withdrawable project credit ledger (Treasury)
- contribution history and reputation
- optional participation in sponsored Build Jams

## 2. Non-negotiable principles

1. **Community-first, private-capable.** Public discovery drives growth. The same engine supports fully private startups without exposing their existence.
2. **Joining is free.** Never charge merely to follow, join, read, chat, vote, test, or accept an invitation.
3. **Local-first agent execution.** The host coordinates. The contributor device or project-owned machine executes. Provider credentials stay local.
4. **Approval-native automation.** Execution requires an immutable task revision, acceptance criteria, signed pledge, exact manifest hash, maintainer acceptance, single-use expiring lease, and a permitting runner policy.
5. **GitHub remains the code source of truth.** No native Git hosting in v1.
6. **No automatic merge or production deployment.** Default agent result is a branch, commit, checks, and a draft PR.
7. **No investment product.** Sponsorships, donations, non-withdrawable Build Credits, and bounties are allowed. Equity, tokens, yield, tradable balances, and cash withdrawal are not.
8. **Measure accepted outcomes**, not message volume or raw PR count.

## 3. Membership layers

| Layer | What it is | Cost |
|-------|------------|------|
| Community membership | Follow, join, read, chat, vote, accept invites | Free, unlimited under anti-abuse limits |
| Active Builder | Take tasks, connect a runner, execute agents, submit changes, review protected work | Personal or project-sponsored entitlements |
| Project ownership | Create and operate active projects | Owner entitlements |

A paid project or Organization may sponsor a user's builder slot. Sponsored participation does not consume the user's external-builder quota. Archived projects do not consume ownership quota.

## 4. Project modes

### Public

Discoverable in Explore, search, categories, profiles, and Build Jam galleries. Public overview, activity, releases, open quests, needs, and selected channels. Anyone may follow or request/join community membership. Maintainers control builder privileges, task acceptance, runner execution, repository access, and merging.

### Unlisted Crew

Not indexed or shown in Explore. Accessible by invite link or explicit approval. Suitable for friends, hackathons, prototypes, and school groups. May later become public or private with warnings.

### Private

Invisible outside authorized members. Not discoverable by name, member list, activity count, repository metadata, or URL previews. Access only through explicit invitation. A private project may belong to an Organization that is the billing and policy owner.

## 5. Project kinds

| Kind | Requirements |
|------|----------------|
| Open Source | SPDX license before external code contributions; contribution rules; optional CLA; public provenance; maintainer gates |
| Community Jam | Time-bounded; simplified onboarding; event rules, dates, tracks, teams, release submission; still declares licensing |
| Private Commercial | Invite-only by default; owner-defined contributor terms; explicit ownership/assignment acknowledgement before code submit; templates labeled for legal review — the product does not give legal advice |

## 6. Core flows

### 6.1 Public discovery to accepted contribution

1. Visitor opens Explore and a public project page.
2. Visitor follows or joins the community for free.
3. Visitor requests or receives Builder capability.
4. Visitor chooses **Contribute with my runner**, selects a Personal Runner, local Codex capability, limits, and auto-start.
5. Runner signs the exact task revision hash.
6. Maintainer accepts the pledge. Platform issues a single-use Execution Lease.
7. Runner starts if online and policy-compliant. Build Room streams actions, summaries, commands, diffs, tests, checkpoints.
8. Runner creates a branch or fork, commits, and opens a draft PR.
9. Humans review. Contribution is accepted, rejected, or sent back.
10. Reputation updates only after verified outcomes.

### 6.2 Proposal, poll, and resources

Four dimensions stay separate:

1. Community sentiment — votes and comments
2. Maintainer decision — approved, rejected, approved with conditions, or deferred
3. Resource commitments — hours, agent runs, compute, sponsorship, Build Credits
4. Execution readiness — specification, acceptance criteria, risk, repository scope, required reviewers

> Votes determine attention. Pledges demonstrate commitment. Maintainers determine acceptance.

A popular poll never directly triggers a run or merge.

### 6.3 Private startup

Founder creates an Organization and a Private Commercial project. Organization owns billing, policies, repositories, Project Runners, and Treasury. Invitees join without buying personal subscriptions. Organization may sponsor builder slots. Data remains invisible outside the tenant.

### 6.4 Sponsored Build Jam

Platform admin or approved sponsor creates a Jam with dates, tracks, rules, branding, capacity grants, rubric, and prize information. Users form teams for free. Jam projects receive temporary entitlements. Submissions point to a release, demo, repository, and activity record. Judges score the rubric. Prize fulfillment is recorded but paid outside the v1 Treasury.

### 6.5 Task mutation invalidates automation

When any execution-relevant field changes, increment `task_revision`, recalculate `task_revision_hash`, and invalidate pending accepted pledges and unused leases.

Execution-relevant fields: title or normalized goal, body, acceptance criteria, repository, base SHA, allowed/prohibited paths, required commands/tests, network policy, secret scope, maximum execution permissions, expected artifact type.

## 7. v1 surface area

Authentication and profiles; Explore and search; public/unlisted/private projects; Organizations and invitations; memberships, roles, sponsored builder slots; Discord-like project shell; proposals and decisions; tasks, Build Slots, quotas; Personal and Project Runners; Codex local adapter; signed pledges; immutable manifests and leases; live Build Rooms; GitHub App; Treasury; plans and Capacity Passes; Build Jams; notifications; reputation; moderation; responsive web; local runner CLI/desktop; production documentation and tests.

## 8. Out of scope for v1

Native Git hosting; native video/voice; meeting recording or transcription; autonomous meeting-to-task interpretation; managed cloud agents; Claude subscription automation; resale of personal AI quotas; equity; revenue-sharing tokens; cryptocurrency; withdrawable wallets; open compute marketplace; production auto-deploy; auto-merge; full browser IDE; native mobile apps.

Clean interfaces exist for future agent providers and managed compute. All v1 execution is local-first.

## 9. Routes

### Public marketing and discovery

`/`, `/explore`, `/search`, `/projects/[projectSlug]`, `/projects/[projectSlug]/releases/[releaseId]`, `/jams`, `/jams/[jamSlug]`, `/jams/[jamSlug]/submissions`, `/u/[username]`, `/pricing`, `/security`, `/auth/sign-in`, `/auth/callback`, `/onboarding`

### Authenticated home

`/app`, `/app/inbox`, `/app/projects/new`, `/app/organizations/new`, `/app/runners`, `/app/settings/profile`, `/app/settings/account`, `/app/settings/sessions`, `/app/settings/notifications`, `/app/settings/billing`, `/app/settings/appearance`

### Project workspace

`/p/[projectSlug]` and nested `channels`, `threads`, `proposals`, `tasks`, `builds`, `runs`, `agents`, `runners`, `repositories`, `pulls`, `previews`, `releases`, `resources`, `treasury`, `members`, `audit`, and `settings/*`.

### Organization, Jam management, admin

`/o/[orgSlug]/*`, `/app/jams/new`, `/manage/jams/[jamSlug]/*`, `/admin/*` (platform-admin capabilities only).

## 10. Seed narrative

Development seed data is coherent, not lorem ipsum.

| Project | Mode | Purpose |
|---------|------|---------|
| Neon Colony | Public open-source | Multiplayer science-fiction browser game |
| LocalMind | Public | Local-first AI memory toolkit |
| Autonomous Cyber Range | Public | Cybersecurity simulation |
| Pixel Commons | Community Jam | Collaborative pixel world |
| Orbital Maps | Public | Satellite visualization |
| Project Aster | Private commercial | Organization-owned startup |

Demo Build Jam: **Agentic Game Jam 2026**.

Documented local accounts (after `pnpm seed`):

| Email | Password | Role |
|-------|----------|------|
| alice@local.test | password123 | Builder |
| bob@local.test | password123 | Maintainer of Neon Colony |
| founder@local.test | password123 | Project Aster org owner |
| sponsor@local.test | password123 | Sponsor |
| moderator@local.test | password123 | Platform moderator |

## 11. Related documents

- [Roles and capabilities](roles-capabilities.md)
- [Entitlements](entitlements.md)
- [State machines](state-machines.md)
- [Visual QA](visual-qa.md)
- [Architecture overview](../architecture/overview.md)
