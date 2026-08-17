<!-- generated-by: gsd-doc-writer -->
# Runner Security

The runner is a remote-execution surface that users install on their own machines. Treat every project, task, and manifest as potentially hostile.

## Network posture

- Outbound-only encrypted WebSocket to the runner gateway
- No inbound ports
- Local kill switch and emergency pause
- Revocation polling / event handling
- Stale-run reconciliation

## What the platform never receives

- ChatGPT session cookies
- Codex authentication tokens
- API keys belonging to a Personal Runner
- SSH private keys
- local GitHub credentials
- browser credentials
- unrestricted filesystem access
- hidden model reasoning / chain-of-thought

Project Runner organization credentials stay on the organization machine. A short-lived GitHub App installation token may be delivered inside an encrypted lease, held only in memory, redacted from logs, and expired promptly.

## Manifest and lease verification

Before any workspace mutation the runner must:

1. Verify the platform signature on the execution manifest
2. Compare the task revision hash to the pledged hash
3. Enforce runner policy (project, repo, network, duration, adapter)
4. Refuse mismatched manifests (`MANIFEST_MISMATCH`)
5. Claim the lease once; refuse replays
6. Acknowledge the lease with the runner's signature

If the task changed after the pledge, the pledge is `INVALIDATED` and unused leases cannot be claimed.

## Sandbox and filesystem

Filesystem modes: `READ_ONLY`, `WORKSPACE_WRITE`, `SELECTED_PATHS_WRITE`.

Network modes: `NO_NETWORK`, `DEPENDENCY_REGISTRIES_ONLY`, `ALLOWLISTED_DOMAINS`, `UNRESTRICTED_WITH_MANUAL_CONFIRMATION`.

Command categories: safe read; build/test; dependency install; Git write; external network; system modification; destructive.

**Destructive and system-modification commands are denied in v1 runner automation.**

Additional controls:

- no default home-directory access
- no browser-cookie access
- no default SSH-agent access
- no production secret access
- network deny-by-default or explicit restricted modes
- hard wall-clock timeout and process-tree termination
- command event capture with secret-pattern redaction
- no direct push to a protected default branch
- no auto-merge
- explicit unsafe-mode warnings if an optional local development bypass exists

If the requested secure mode is unavailable, block. Do not silently downgrade.

## Workspace rules

Dedicated directory, verified repository identity and base SHA, new worktree or isolated clone, deterministic branch, no unrelated uncommitted changes, immutable manifest written to a read-only metadata location.

Never run in the user's primary working tree by default.

Project Runner containers: no host socket mounts, no host home mount, no SSH agent forwarding by default, destroy after completion.

## Pairing and keys

- Ed25519 keypair generated on device
- Private key in OS keychain / secure store
- Pairing codes hashed, single-use, short-lived, rate-limited
- Capability reports exclude usernames, home paths, env vars, tokens, repo contents

## Provider limits

When Codex/provider usage is unavailable: set `BLOCKED_PROVIDER_LIMIT`, preserve checkpoint, show a safe error summary, allow wait/retry after renewal, allow another pledge, or a new adapter via a **new** pledge. Never bypass limits or rotate accounts automatically.

## Updates

- `GET /api/v1/config/runner-min-version`
- Signature verification scaffolding for updates
- `UPDATE_REQUIRED` runner status
- Compromised or obsolete runners are revoked and cannot claim new leases

## Desktop UX requirements

Overview must show online/offline/paused, current task, exact project, elapsed/maximum time, sandbox mode, network permission, pause and kill, and a statement that local credentials remain local.

See [ADR 0004](../adr/0004-local-first-runner.md) and [ADR 0005](../adr/0005-signed-pledge-lease-protocol.md).
