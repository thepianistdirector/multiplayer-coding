# Tanduna — presenter notes

Private preparation notes, 2026-09-04. The public-facing page presents the product being built. The interactive preview uses example data and performs no real agent execution, payment, authentication, or infrastructure provisioning.

## Three-minute story

Tanduna gives your ideas a team. It is a project network where people and their coding agents build software together, designed for open-source communities, startups, large companies, indie builders, and people with ideas.

The contribution is agent capacity. Someone who wants to help a project can dedicate their Codex or Claude Code runtime to it, with a clear usage ceiling, time limit, and permission scope. A company can allocate its own team runners. Someone who needs continuous availability can choose an isolated hosted runner.

This is not the transfer of a provider's token balance. It is authorization to use an agent within a project-specific allowance. A million-token ceiling means a limit on permitted consumption, subject to the provider and execution mode; it is not a guaranteed amount of useful software.

The contributor authorizes the allowance once. Project maintainers then dispatch eligible tasks automatically. Each task has a concrete revision, acceptance conditions, permissions, and a bounded execution authorization. If the personal machine is offline, work waits. If the allowance is revoked before the task starts, the queued task cannot run.

The result is code that people can review. Agents deliver changes, checks, evidence, and draft pull requests. Maintainers accept or request changes; they keep the merge and deployment decisions.

Public and private projects share that mechanism. Public projects use discovery, community participation, and contribution history. Companies use memberships, controlled runners, policies, and private work. GitHub remains the source of truth for code.

Our business hypotheses are project coordination and concurrency capacity, organization controls, and separately priced hosted runtime. Participation remains free. We have not fixed prices or claimed validated unit economics.

The next proof is an integrated pilot: contributors return, maintainers accept useful work, review effort is manageable, private work stays private, and consumption can be attributed to the right task. Those are measures we intend to validate, not results we already have.

## Local demonstration

1. Open the investor landing and select **Explore the product**.
2. Explain the private example project as one use case of the same public/private project model.
3. Choose Codex or Claude Code, the execution location, and a capacity ceiling. Commit the allowance.
4. Act as the maintainer and dispatch the task. Execution starts automatically in the preview.
5. Show the illustrative delivered work, then accept it or request changes. Explain that accepting a contribution is not merging or deploying it.
6. Reset. Take the runner offline, commit capacity, and dispatch again. Show queued work, then reconnect to show automatic dispatch. A separate replay can revoke the queued commitment before reconnecting.

The example result requires 42,000 tokens and 12 minutes in the deterministic preview. This is sample data, not a benchmark or real provider usage. A lower allowance must not produce a successful sample result.

## Likely investor questions

**Why not GitHub plus chat?** Tanduna adds resource commitments, automatic dispatch authority, runner coordination, evidence, and contribution history around a living project. It complements repository hosting.

**Why would people contribute?** Impact, community participation, recognition, and advancing shared projects are hypotheses. Repeat contribution and maintainer acceptance must prove the behavior.

**Can a maintainer take over the contributor's machine?** That is not the intended permission model. The preview illustrates capacity limits, task-revision binding, runner availability, and revocation. Production must additionally enforce project, path/tool/network, runtime, usage, and expiry boundaries locally on the runner; the preview does not prove sandbox security.

**What does hosted execution change?** It provides a selected runtime independent of a contributor's laptop. It also adds infrastructure cost, isolation, secret lifecycle, recovery, and provider-eligibility obligations. No hosted service is currently provisioned by this sprint.

**Can existing subscriptions power it?** Codex and Claude tooling support non-interactive operation, but authentication and third-party product eligibility differ. API/service identities are the proposed first hosted path. We should not promise that any personal subscription can be imported into Tanduna hosting.

**What is already built?** The repository contains an early web experience and domain, server, tenancy, gateway, and runner components. They still need integrated validation. This investor preview is a separate local presentation artifact, not proof of a production platform.

## Decisions not invented for this presentation

Fundraising amount and instrument; legal entity/team biographies/contact; paid plan prices; hosted runtime economics; provider commercial approvals; production token-metering guarantees; pilot dates and commitments. The page omits missing commercial facts instead of filling them with fictional values.

The current product direction and next integration sequence are recorded in [capacity direction](../docs/product/2026-09-04-capacity-direction.md).
