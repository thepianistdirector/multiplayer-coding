# runner-core

Local MULTIPLAYER runner state machine for pairing, lease claims, policy checks, checkpoints, cancellation and execution. The CLI currently exposes deterministic offline simulation. It does not enroll with the hosted gateway or execute hosted tasks.

## Local pairing and recovery

```bash
cargo run -p runner-cli -- --help
cargo run -p runner-cli -- --home /tmp/multiplayer-runner-demo pair --offline
cargo run -p runner-cli -- --home /tmp/multiplayer-runner-demo run --simulate
cargo run -p runner-cli -- --home /tmp/multiplayer-runner-demo pause
cargo run -p runner-cli -- --home /tmp/multiplayer-runner-demo resume
```

Choose a separate runner home for your fixture. `pair` requires explicit `--offline`; any `--gateway` argument fails before network access or state creation. The legacy `--code` argument is accepted for local fixture compatibility but is not sent or redeemed. An offline `ONLINE` status describes local simulation availability, not a gateway connection.

The generated private key is stored in `runner.ed25519` and identity metadata in `identity.json` under the runner home. The implementation attempts to set both files to mode `0600` on Unix; OS keychain storage is not implemented.

`pause` and `kill` persist the paused flag across process restarts. CLI `resume` and the desktop command layer's `resume` method clear that flag through the existing core policy checks. Resume permits new work; it does not restore an interrupted run or restart a cancelled one. Status does not clear a pause, and a revoked runner remains blocked.

## Planned gateway pairing

The intended integration exchanges a short-lived pairing code and device public key for a validated, revocable identity credential, then uses an outbound connection for heartbeats, leases, events and cancellation. This CLI does not implement that enrollment or connection. Hosted identity validation and scoped credential persistence must be integrated before gateway pairing can be enabled.

## Local credentials and execution

- ChatGPT cookies, Codex tokens, SSH keys and GitHub credentials are not fields in the outbound protocol types. No provider credentials are needed for `run --simulate`.
- The core hashes lease tokens with SHA-256 (`lease:<token>`) before persisting them.
- Capability reports use coarse device information and adapter labels, excluding usernames, home paths, environment variables and credentials.
- The separate Codex adapter can detect a local `codex` binary, but its real execution path currently refuses execution until sandbox policy is enforced. The CLI supports only `run --simulate`.

The product's intended successful result is a dedicated branch, commit, required checks and a draft pull request. Simulation emits local results for that shape; it does not create a remote pull request, merge or deployment.

The core checks manifest and lease policy, rejects auto-merge and auto-deploy, and blocks claims for revoked, paused, offline, busy or `UPDATE_REQUIRED` runners. These local checks do not establish a complete web/edge/Rust execution integration.

Runner availability: `PAIRING | ONLINE | BUSY | DEGRADED | OFFLINE | REVOKED | UPDATE_REQUIRED`.

## Tests

```bash
cargo test --workspace --locked --offline
```

The default workspace suite covers the CLI and desktop command layer. It does not launch the optional Tauri GUI or verify macOS/Windows artifacts or hosted execution.
