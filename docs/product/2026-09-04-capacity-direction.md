# Tanduna: project capacity and automatic execution

**September 6 beta correction:** [Unlimited project creation during beta](./2026-09-06-unlimited-beta.md) supersedes the beta campaign cap and ordinary private-project creation pause below. Everyone may create unlimited public/private projects for free during beta. Existing after-beta pricing and public grandfathering remain unchanged; the earlier direction below is retained as history.

**Current priority changed on 2026-09-05:** [Public crowdfunding direction](./2026-09-05-public-crowdfunding-direction.md) supersedes the commercial and private-project priority below. Private work is paused. Free creators may publish one active campaign; $25/month includes three, with $10/month per additional active campaign. The historical decisions below remain context, not current pricing or dispatch authority.

Owner decisions recovered and confirmed on 2026-09-04. This document records the current product direction; it does not certify implementation or provider eligibility.

## Continuation decisions — web platform and project governance

Lucas's latest direction on 2026-09-04 binds the platform to **Vercel**, **Supabase**, **Lemon Squeezy** for payments, and **PostHog** for analytics. These are provider choices, not evidence of configured or deployed integration. GitHub remains source-code authority. Existing code and data must be recovered before adapting them to the selected stack; Supabase selection alone does not authorize discarding the current authentication implementation or migrating production data.

The complete product is used through the web. Lucas clarified that personal computers connect through a small installable connector with a simple interface. Pairing, runner status, and local pause/stop controls belong there; project collaboration, governance and work management remain on the web. A full desktop product is excluded from current scope.

Open-source projects pay nothing for Tanduna's platform services; contributors supply inference and runtime capacity. Only projects that need to be private are paid. This supersedes charging public projects for coordination or concurrency in the earlier commercial hypothesis. On 2026-09-05 Lucas proposed a hybrid $25 account, included private-project participation, sponsored collaborators, consumed-inference fee and hosted-concurrency pricing model. Its [proposal and economic assessment](./2026-09-05-private-pricing-proposal.md) supersede the earlier no-seat pricing alternatives; final valuation and runtime-budget choices remain pending.

For open-source communities, the product must support contributed agent capacity allocated to initiatives and democratic project steering. Voting power can take account of contributed capacity, time associated with the project, and project roles. Lucas selected project-configurable weights with caps and a fixed snapshot when a poll opens. AI recommendations remain advisory. Implementation must make the formula, eligibility, snapshot and each weight component inspectable; exact defaults and contribution-verification rules still need definition and testing, not silent inference from account spending.

For private projects, teams use Tanduna to organize work, decide where to allocate AI spending and developer time, and compare alternatives. Both public and private projects require strong polling: options, AI-assisted recommendations, estimated token consumption, risks, and supporting explanations. Estimates must be identified as estimates, measured usage must retain its provenance, and a recommendation must not be represented as a completed vote or authorization to execute.

Lucas subsequently selected Linear as the visual reference for the entire landing and product interface. While Fable 5.1 included capacity is unavailable, he authorized Codex and Astra High subagents to implement frontend work and save a Markdown handoff for Fable to later rebuild/refine it. Fable remains the intended follow-up design owner. The [frontend handoff](../design/FABLE-UI-REBUILD-HANDOFF.md) records that work.

Before a poll opens for voting, its author and project maintainers may save updated estimates and recommendations. AI spending estimates represent expected provider charges, excluding Tanduna platform fees. Developer-time estimates represent human effort; they must remain distinct from AI token estimates, provider charges and elapsed calendar time.

Public open-source discovery should borrow the engaging campaign experience of Kickstarter and open-source funding platforms: browse visually distinct projects, understand the product story and goals, and explore what a chosen amount of agent capacity could theoretically support. The workspace retains the Linear direction. Discovery should put projects and browsing controls near the top, with expressive project covers, concrete feature previews and an interactive capacity scenario. Saved proposal alternatives remain alternative choices, not a promised cumulative roadmap. Unknown estimates stay unknown; scenario coverage must not look like money received, tokens already pledged, completed work or a guaranteed delivery speed. Actual contribution and roadmap records must support those claims before the interface makes them.

## Product objective

Tanduna connects people, projects, and coding agents so that contributors can dedicate execution capacity to work they want to support. The living project remains the primary object. Public discovery and private collaboration use the same core model.

Lucas selected **Tanduna** as the public project name on 2026-09-04, replacing MULTIPLAYER / Multiplayer Coding. The lead tagline is **Give your ideas a team.** Vercel CLI verified Lucas's subsequent purchase of `tanduna.com`, registered through 2027-09-04. At the first check current nameservers were unresolved; deployment and domain binding have not yet been verified. Existing package names, protocol identifiers, and historical documents retain their technical names until a deliberate compatibility review; they do not define the public brand.

The initial product must support open-source projects, startups, large companies, indie builders, communities, and people developing an idea. These audiences need different project visibility, membership, policy, and runner ownership settings; they do not require separate products. Enterprise suitability still requires evidence for enterprise-specific controls.

Codex and Claude Code are the initial agent targets. GitHub remains authoritative for source code, branches, pull requests, checks, reviews, and releases.

## What a contributor offers

A contributor authorizes a project to use a bounded amount of agent capacity. A token ceiling represents permitted consumption through the account configured on the executing runner. It is not a transfer of provider credits, a transferable balance, cryptocurrency, or ownership in the project.

The product needs two distinct authorizations:

1. A project-level capacity allowance: permitted project, provider/agent, execution environment, usage and time limits, allowed scope, expiry, and revocation.
2. A task-specific execution authorization: an immutable revision, acceptance criteria, concrete permissions, reserved capacity, and a single-use expiring lease derived within the allowance.

Maintainers may dispatch eligible work automatically after the contributor grants the allowance. The contributor does not have to approve each launch again. Changing execution-relevant task fields invalidates the corresponding task authorization. It does not silently broaden the contributor's standing allowance.

The two-hour investor preview illustrates one task dispatched from an allowance. Its in-memory state is not a production grant, cryptographic pledge, lease, or authoritative usage meter.

## Execution locations

| Location | Intended behavior | Credential boundary |
| --- | --- | --- |
| Personal computer | Work queues while the selected runner is offline; eligible work starts when it reconnects. | Existing provider authentication remains in the contributor-controlled environment. |
| Team runner | A team allocates its own execution machines to projects under organization policy. | The team controls provider access and repository permissions. |
| Dedicated hosted runner | Tanduna offers an isolated execution environment for contributors who need continuous availability. | Authentication is configured in that execution environment; eligibility, custody, isolation, rotation, and deletion require a provider-specific design and proof. |

Hosted runners and automatic dispatch are explicit new owner requirements. The hosted requirement expands the earlier no-managed-compute v1 direction in ADR 0008 and the master prompt. No hosted service has been provisioned, and no credentials have been collected as part of this sprint.

Unattended execution is supported by the underlying tools: [Codex non-interactive mode](https://developers.openai.com/codex/noninteractive/) documents scheduled/CI execution, and the [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview) supports programmable execution and CLI subprocesses. This is different from permission to offer a third-party subscription login. Anthropic's SDK documentation requires prior approval for third-party products to offer claude.ai login or rate limits and directs developers to API-key authentication otherwise. The proposed hosted lane should therefore validate API/service identities or explicitly federated organization access first; importing personal subscription sessions is not the default design.

Continuity must not mean silently moving personal credentials to another machine. A different runner requires an explicitly authorized environment. A lost connection must not be treated as proof that execution stopped or that its reservation can be safely spent again.

## Outputs and control

Agents produce reviewable changes, checks, execution evidence, and a draft pull request. Maintainers accept or request changes. Acceptance of a contribution is distinct from merging code or deploying software. Automatic execution does not authorize automatic protected-branch merges or production deployments.

Production must enforce limits at the runner and scheduling boundaries, not only in the UI. Token measurements vary by provider and authentication mode. Where authoritative consumption is unavailable, do not advertise a hard token ceiling as already enforceable; validate an alternative enforceable usage/time/spend policy before enabling that mode.

## Commercial direction

All Tanduna platform services remain free for open-source projects with contributor-supplied compute. Private participation is now governed by the proposed account, included-collaborator and sponsored-seat model described in the [2026-09-05 pricing proposal](./2026-09-05-private-pricing-proposal.md); the earlier blanket no-seat/free-private-participation hypothesis is superseded. Passive sponsors remain distinct from active collaborators. The proposal is under owner review and has not enabled billing, validated margins or provisioned hosted runtime.

Direct token gifts are not part of the initial mechanism. Current provider terms distinguish execution through an authorized account from transfer of its credits: [OpenAI service-credit terms](https://openai.com/policies/service-credit-terms/), [Anthropic credit terms](https://www.anthropic.com/legal/credit-terms), and [Google paid-credit terms](https://cloud.google.com/terms/supplemental-paid-credit). These sources do not by themselves approve Tanduna's hosted or unattended execution model.

## Implementation sequence after the investor preview

1. Reconcile existing unfinished authentication, tenancy, and runner integration against current source and focused runtime tests.
2. Specify and implement project allowances, task reservations, immutable authorization, expiry/revocation, idempotent dispatch, and authoritative usage accounting.
3. Prove one personal-runner task-to-draft-PR flow, including offline queuing, reconnect, duplicate delivery, failed execution, and review.
4. Validate Codex and Claude Code authentication and unattended-operation eligibility for personal, team, and hosted environments separately.
5. Prove organization isolation and policies, then provision and adversarially test the hosted runtime under a separately approved infrastructure and credential plan.

The pilot should measure accepted contributions, maintainer review effort, repeat project use, contributor retention, delivery reliability, and attributable resource consumption. These are proposed success measures, not existing results.

## Sprint scope and evidence

Lucas approved replacing the historical large Grok/Terra/Sol panels for this two-hour sprint with Fable 5.1 XHigh for UI, one Codex implementation owner per workstream, independent review, and real tests before integration. This exception does not authorize deployment, purchases, credential changes, commits, or external publication.

The investor landing and interactive preview are local presentation artifacts. Existing production-source changes from Wave 2 are protected in-progress work. Validation of the preview must not be reported as validation of the integrated platform.
