<!-- generated-by: gsd-doc-writer -->
# ADR 0005 — Signed Pledge, Immutable Manifest, Single-Use Lease

- **Status:** Accepted
- **Date:** 2026-08-16

## Context

A public message, poll, or mutable task description is not safe executable authority. Attackers (or well-meaning maintainers) can change a task after a contributor agrees to run it (bait-and-switch). Leases that can be replayed turn a runner into an unauthenticated remote shell.

## Decision

Automatic execution is allowed only when all of the following exist:

1. An immutable **task revision** with a canonical hash
2. Acceptance criteria
3. A **signed pledge** from the contributor's runner (Ed25519 over pledge identity, runner, contributor, hash, limits, permissions, expiry, nonce)
4. An exact **execution manifest** (canonical JSON, SHA-256 digest, platform signature)
5. An authorized maintainer acceptance
6. A **single-use, expiring, hashed, runner-bound lease**
7. A runner policy that permits the requested scope

Changing any execution-relevant field increments `task_revision`, recalculates the hash, and invalidates pending pledges and unused leases.

Replayed leases fail (`LEASE_REPLAY`). Mismatched manifests fail (`MANIFEST_MISMATCH`).

Auto-start is opt-in on the pledge and still subject to the checks above.

## Consequences

- UX must show the revision hash and explain re-approval after edits.
- Domain state machines in `packages/domain` are the only legal transition path.
- Protocol tests (pair, sign, accept, claim, replay, mismatch, cancel, timeout) are mandatory.
- Chat and votes remain socially useful but never start runs.
