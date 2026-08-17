<!-- generated-by: gsd-doc-writer -->
# ADR 0004 — Local-First Runner Execution

- **Status:** Accepted
- **Date:** 2026-08-16

## Context

Agent execution is the product's signature loop. Hosting model inference would make the platform pay per user, require custody of provider credentials, and conflict with "people join for free."

## Decision

v1 execution is **local-first**.

- **Personal Runner** on the contributor device (Rust core, CLI, optional Tauri shell).
- **Project Runner** on an organization-owned machine for eligible plans.
- Codex adapter plus a deterministic simulated adapter.
- Hosted platform coordinates pairing, pledges, manifests, leases, and evidence.
- The host must not store ChatGPT cookies, Codex tokens, Personal Runner API keys, SSH keys, local GitHub credentials, or browser credentials.

If a requested secure sandbox mode is unavailable, block. Do not silently downgrade.

Managed cloud agents are out of scope (ADR 0008) but `RunnerExecutionBackend` remains an interface.

## Consequences

- Users must install a runner to execute agents. The web app still works fully for community participation.
- Demo and CI use the simulated adapter (`pnpm runner:dev`).
- Reliability depends on the user's machine being online before lease expiry.
- Cost of inference stays with the user or Organization, not the platform.
