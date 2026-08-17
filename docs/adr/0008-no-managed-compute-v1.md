<!-- generated-by: gsd-doc-writer -->
# ADR 0008 — No Managed Compute in v1

- **Status:** Accepted
- **Date:** 2026-08-16

## Context

Managed cloud agents would make the platform pay for tokens, store provider credentials, and invite "rent someone else's ChatGPT quota" abuse. That conflicts with local-first security and low-cost beta economics.

## Decision

**Do not ship managed cloud agents, Claude subscription automation, or transfer/resale of personal AI subscription quotas in v1.**

Keep clean interfaces:

- `AgentAdapter` (Codex first, simulated adapter for tests)
- `RunnerExecutionBackend` (native sandbox; Docker for Project Runners)

Future reserved API/managed-compute credits may appear in the Treasury UI as **unavailable** unless a feature flag is on.

## Consequences

- Execution requires a live Personal or Project Runner.
- Always-on Organization work uses a Project Runner machine the Organization operates.
- Cost engineering stays focused on storage, realtime, and webhooks — not GPU/token spend.
- Product marketing must not imply hosted agents in v1.
