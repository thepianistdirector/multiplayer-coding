# runner-core

Local MULTIPLAYER runner state machine. This crate is the security boundary for pairing, lease claim, policy checks, checkpoints, cancellation, and execution.

## Pairing

1. The web app creates a short-lived, single-use pairing code. The server stores only the hash of that code.
2. The runner generates an Ed25519 keypair on the device (`pair` in the CLI or desktop shell).
3. The public key and coarse device metadata are registered with the edge gateway.
4. The gateway returns a revocable runner identity credential.
5. The private key stays in `runner.ed25519` under the runner home (mode `0600` on Unix). A later release can move it into the OS keychain; the interface already treats the key as device-local.

After pairing the runner opens an **outbound-only** connection to the Cloudflare gateway for heartbeats, lease delivery, event batches, and cancellation.

## Credentials never leave the device

- ChatGPT cookies, Codex tokens, SSH keys, and GitHub credentials are not part of any outbound protocol type.
- Lease tokens arrive once, are hashed with SHA-256 (`lease:<token>`), and only the hash is persisted.
- Capability reports include OS/arch, version, coarse disk/memory classes, and adapter labels. They do not include usernames, home paths, environment variables, repository contents, or tokens.
- The Codex adapter talks to a local `codex` binary when present. It does not extract or upload that tool's login state. If Codex is missing, execution uses the deterministic simulated adapter.

## Execution contract

Default successful result is:

- a dedicated branch
- a clean commit
- required checks
- a **draft** pull request

The core refuses auto-merge, auto-deploy, production secrets, destructive commands, and unrestricted network unless an explicit (non-default) policy allows the network mode. A revoked, paused, offline, busy, or `UPDATE_REQUIRED` runner cannot claim a lease. Provider usage limits set the run to `BLOCKED_PROVIDER_LIMIT` and the runner to `DEGRADED`.

## States

Runner availability: `PAIRING | ONLINE | BUSY | DEGRADED | OFFLINE | REVOKED | UPDATE_REQUIRED`.

## Tests

```bash
cargo test -p runner-protocol -p runner-core -p sandbox -p codex-adapter
```
