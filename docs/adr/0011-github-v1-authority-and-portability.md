# ADR 0011 — GitHub v1 authority with an explicit portability seam

- **Status:** Accepted
- **Date:** 2026-08-22
- **Owner decision:** Keep GitHub authoritative for v1; do not add native Git hosting to the current build.
- **Supersedes:** Nothing. This narrows the revisit path left open by ADR 0002.

## Context

MULTIPLAYER is already designed to replace the fragmented social and coordination experience around software projects: discovery, community, channels, proposals, tasks, build slots, agent pledges, local runners, live build rooms, and accepted-outcome reputation. It is not yet a production forge.

GitHub is currently a central dependency for repositories, branches, commits, pull requests, checks, and releases. Recent official status history supports treating that dependency as an availability and control risk: Actions, webhooks, API requests, and AI surfaces have had disruptions. GitHub's 2026-08-06 Actions incident states that some push and pull-request events were not processed, could not be replayed automatically, and might need to be repeated. GitHub's uptime surface was also observed on 2026-08-22; that snapshot did not support a claim that Git repository hosting itself was collapsing. The evidence supports resilience and portability work, not an emergency forge rewrite.

Building a first-party forge in v1 would add Git smart HTTP/SSH, repository storage, access control, branch protection, pull/merge requests, diffs, checks, releases, LFS, search, backups, abuse controls, observability, migrations, and high-availability operations. That would compete directly with the product's differentiated community-and-agent loop while identity, tenancy, chat, governance, and runners remain incomplete.

Forgejo is a credible future substrate or interoperability reference because it supports repository migration and pull/push mirrors. ForgeFed is directionally aligned with decentralized collaboration but its own specification still describes itself as under construction, so it is not a v1 foundation commitment.

Primary evidence:

- GitHub incident history: <https://www.githubstatus.com/history>
- GitHub Actions incident, 2026-08-06: <https://www.githubstatus.com/incidents/qcvjkzcs7j74>
- GitHub uptime history: <https://www.githubstatus.com/uptime>
- GitHub repository limits: <https://docs.github.com/en/repositories/creating-and-managing-repositories/repository-limits>
- Forgejo repository mirrors: <https://forgejo.org/docs/latest/user/repo-mirror/>
- ForgeFed specification: <https://forgefed.org/spec/>

## Decision

1. **GitHub remains authoritative in v1** for repositories, branches, commits, pull requests, reviews, checks, and releases.
2. **MULTIPLAYER remains authoritative** for project identity and visibility, memberships, conversations, proposals, task revisions, Build Slots, resource pledges, execution manifests and leases, runner events, entitlements, credits, moderation, notifications, and reputation.
3. **Native Git hosting remains out of v1.** Do not install or embed Forgejo, implement Git transport, or claim federation as part of current acceptance.
4. **Create an explicit portability seam in Wave 4.** The current code does not yet meet this obligation: GitHub types leak through `AppContract`, and persistence lacks provider/host qualification. Wave 4 must keep GitHub-specific payloads and operations behind `@multiplayer/github` and source-control adapter boundaries, and minimally represent an internal ID plus provider, host, and provider object ID. Do not design a generalized forge API until a second provider or bounded spike requires it.
5. **Build degraded-mode resilience in the owning waves.** Webhook ingestion is durable and idempotent; reconciliation can repair missed deliveries; UI distinguishes cached state from provider-confirmed state; failed remote mutations remain pending or failed rather than locally successful.
6. **Preserve user exit paths.** Git repository history remains ordinary Git and can be mirrored or moved with standard remotes. Before launch, document an authenticated export contract/runbook for MULTIPLAYER-owned project identity, membership, conversation, proposal/task, Build Slot/pledge, runner-event, entitlement/credit, moderation, notification, and reputation records. This ADR does not expand the master plan's runtime-export acceptance; the owning wave must state and verify the implemented level. Personal Runner credentials stay local.
7. **Research, do not pre-commit, the future forge.** A later bounded spike may compare Forgejo integration, an external provider-neutral adapter, and first-party hosting. It must not silently become the v1 critical path.

## Required design consequences

- Rename provider-neutral concepts at domain boundaries where doing so does not create speculative abstraction. For example, internal repository link IDs and review references should not require GitHub-shaped identity outside the adapter.
- Keep GitHub OAuth identity separate from repository authorization. A user may authenticate by magic link while a project connects repositories through a GitHub App installation.
- Do not store broad user GitHub tokens on the host. Personal Runner Git uses local `git`/`gh`; Project Runner access uses exact short-lived installation credentials in memory.
- Reconciliation must cover webhook delivery gaps and stale caches. Remote writes are not confirmed until GitHub confirms them.
- No automatic merge to a protected default branch and no automatic production deployment.

## Revisit triggers

Open a new ADR and a bounded technical/product spike when at least one trigger has evidence:

- repeated GitHub availability incidents materially block accepted contributions despite reconciliation and local-runner fallback;
- target users require self-hosting, regional data control, or a non-GitHub provider to adopt the product;
- provider fees or limits materially break the business model;
- a meaningful cohort cannot or will not use GitHub;
- the provider-neutral boundary and core MULTIPLAYER loop are runtime-verified, so a forge spike will not displace the differentiator;
- an integration substrate such as Forgejo or a federation protocol satisfies the required security, migration, review, and operations acceptance at lower total cost than building from scratch.

## Future spike acceptance, not v1 acceptance

A future spike must prove import and mirror behavior, permission mapping, provider degradation, webhook/reconciliation semantics, branch/PR/check/release mapping, LFS/artifact boundaries, backups and restore, secret isolation, and a complete user exit. It must compare build-versus-integrate operating cost and define a cut order before any product roadmap change.

## Consequences

- The current Wave 2 identity/tenancy work remains the first milestone; this ADR does not interrupt it.
- Wave 4 continues to implement the GitHub App and mock adapter defined by ADR 0002.
- MULTIPLAYER can become a practical alternative to the GitHub-centered collaboration experience before it becomes a GitHub-hosting replacement.
- Provider concentration risk remains explicit and mitigated through portability, reconciliation, local execution, and a future evidence-gated forge decision.
