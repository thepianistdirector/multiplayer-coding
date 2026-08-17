<!-- generated-by: gsd-doc-writer -->
# Runner Architecture

The hosted platform coordinates work. Execution happens on a **Personal Runner** (contributor device) or a **Project Runner** (organization-owned machine). v1 does not run user model inference in the cloud.

```mermaid
sequenceDiagram
    participant Web
    participant API
    participant GW as Edge gateway
    participant Runner
    participant Git as Local git/gh
    Web->>API: Pairing code
    Runner->>API: Pair (code + public key)
    API-->>Runner: Runner identity
    Runner->>GW: Outbound WebSocket
    Web->>API: Signed pledge
    Web->>API: Maintainer accepts
    API->>GW: Lease + manifest digest
    GW->>Runner: Lease
    Runner->>Runner: Validate hash, policy, sandbox
    Runner->>Git: Branch / commit / draft PR
    Runner->>GW: Batched events
    GW->>Web: Build Room fanout
```

## Deliverables

- Rust `runner-core` daemon / state machine (`crates/runner-core`)
- Headless CLI: install, pair, inspect, run, logs, pause, revoke, update (`crates/runner-cli`)
- Tauri desktop shell using the same core (`apps/runner-desktop`)
- macOS, Windows, and Linux build configuration
- Signed release / update scaffolding
- Deterministic simulated-provider adapter for tests and demos
- Codex adapter for real local execution

Project Runners do not require the Tauri shell.

Local commands:

```bash
pnpm runner:dev
cargo run -p runner-cli -- pair
```

## Pairing

1. User installs and launches the runner.
2. Web app generates a short-lived one-time pairing code or deep link.
3. Runner authenticates the user in the browser or accepts the code.
4. Runner generates an Ed25519 keypair locally.
5. Private key is stored in the OS keychain / secure credential store.
6. Public key and device metadata are registered.
7. Server issues a revocable runner identity credential.
8. Runner opens an outbound WebSocket to the gateway.
9. Web app displays the runner and capabilities.

Pairing codes are single-use, short-lived, rate-limited, and stored as hashes.

## Capability report

Report only non-sensitive data: OS and architecture, runner version, disk/memory **classes**, Docker availability, Git version, `gh` authenticated yes/no without the token, installed adapters, adapter-reported model labels, schedules, concurrency, sandbox modes, project allow/deny policy.

Do not report local usernames, absolute home paths, environment variables, repository contents, provider tokens, or unrelated process data.

## Policies

The owner (personal or Organization) controls: allowed projects, public-project allow/deny, max concurrent jobs, hours/schedule, max duration, allowed adapters, allowed repositories, network mode, auto-start, always-confirm, resource caps, emergency pause, automatic updates.

Default policy is conservative. Project Runner credentials belong to the Organization and remain on that machine.

## Local states

`UNPAIRED`, `PAIRING`, `IDLE`, `LEASE_RECEIVED`, `VALIDATING`, `PREPARING_WORKSPACE`, `RUNNING`, `CHECKPOINTING`, `PUSHING_RESULT`, `WAITING_REVIEW`, `PAUSED`, `BLOCKED_PROVIDER_LIMIT`, `CANCELLING`, `COMPLETED`, `FAILED`, `REVOKED`.

Persist non-secret run state in an embedded database. Encrypt sensitive local metadata.

## Workspace preparation

For every run:

- dedicated directory
- verify repository identity
- fetch safely and verify expected base SHA
- new Git worktree or isolated clone
- deterministic branch name
- no unrelated uncommitted changes
- write the immutable manifest to a read-only metadata location
- configure allowed/prohibited paths and sandbox policy
- begin the event stream
- clean up according to retention after completion

Never run in the user's primary working tree by default.

## Execution backends

### Native Codex sandbox (Personal Runner)

Use the most restrictive sandbox compatible with the task. Writable paths limited to the worktree. Approve or deny commands outside manifest policy. Stream structured events through Codex app-server or JSONL CLI output. Keep provider authentication entirely local.

### Containerized API / project execution (Project Runner)

When organization-controlled API credentials exist and Docker is available: ephemeral container, read-only base plus writable worktree, resource limits, explicit environment allowlist, explicit network policy, no host socket mounts, no host home mount, no SSH agent forwarding by default, destroy container after completion.

If the requested secure mode is unavailable, **do not silently downgrade**. Block and explain.

## Codex adapter

Prefer the official Codex app-server interface. Fall back to non-interactive CLI structured output when app-server is unavailable.

The adapter must: discover local Codex; not extract or upload credentials; start from manifest-derived instructions; stream normalized events; support cancellation; detect provider limits and auth failures; checkpoint; return a concise user-visible summary; never transmit hidden chain-of-thought; expose model names dynamically.

A simulated adapter is required so `pnpm runner:dev` works without paid credentials.

## Checkpoints

Default: every **30 minutes** and at every major phase transition.

Content: current phase, task summary, files changed, Git status, test status, blockers, remaining plan, safe local commit if appropriate, resumable adapter metadata **without** provider credentials.

Long runs resume from the latest valid checkpoint after a runner restart where technically possible.

## Completion

On success: run required tests, collect summary, create clean commits, push branch/fork, open or update a draft PR, publish checks/evidence, link PR to task/run/pledge/build slot, mark run completed, preserve normalized evidence, schedule raw artifact cleanup.

On failure: preserve useful checkpoint and logs, classify the failure, avoid infinite retries, show next action, release concurrency, **never mark the task done**.

## Pledge, manifest, lease

The runner signs: pledge ID, runner ID, contributor ID, task revision hash, selected capability, maximum limits, permissions, expiry, nonce. Server verifies with the registered public key.

Lease properties: opaque random token, hashed server-side, one pledge/run, one runner, short claim window, single use, revocable, includes manifest ID/digest and encrypted ephemeral secrets if any, acknowledged with runner signature, idempotent claim.

Auto-start rules and invalidation on task mutation: [state machines](../product/state-machines.md).

## HTTP surface (device credential, not browser cookie)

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
```

See [ADR 0004](../adr/0004-local-first-runner.md) and [ADR 0005](../adr/0005-signed-pledge-lease-protocol.md).
