# Runner Releases

The repository contains the headless `runner-cli` and an optional Tauri desktop shell, sharing `crates/runner-core`. The current CLI supports local offline simulation. Hosted enrollment, continuous gateway connections, signed release distribution and automatic updates are planned integration work, not established release capabilities.

## Local build and checks

```bash
pnpm rust:check
cargo build -p runner-cli --release
cargo run -p runner-cli -- --help
```

The default Rust workspace checks include the desktop command layer without its `desktop` feature. Building or launching the Tauri shell requires its platform dependencies and a separate check with `--features desktop`. A Linux CLI test or build does not verify the GUI or a macOS/Windows artifact.

## Local simulation and recovery

Run these commands from the repository root, choosing a separate fixture directory:

```bash
cargo run -p runner-cli -- --home /tmp/multiplayer-runner-demo pair --offline
cargo run -p runner-cli -- --home /tmp/multiplayer-runner-demo status
cargo run -p runner-cli -- --home /tmp/multiplayer-runner-demo run --simulate
cargo run -p runner-cli -- --home /tmp/multiplayer-runner-demo pause
cargo run -p runner-cli -- --home /tmp/multiplayer-runner-demo resume
cargo run -p runner-cli -- --home /tmp/multiplayer-runner-demo run --simulate
```

The existing `pnpm runner:dev` script starts the CLI, which requires a subcommand; it is not a background runner service. The direct Cargo commands above supply those arguments explicitly.

`pair` without `--offline` fails. Supplying `--gateway` also fails, including alongside `--offline`, before contacting a gateway or changing runner state. The optional legacy `--code` value is unused by offline simulation. Do not supply a real pairing code: no code is redeemed by this build. Its local `ONLINE` status does not mean hosted enrollment or an active heartbeat connection.

Both `pause` and `kill` persist a pause across restarts. Use `resume` to permit new local work; it does not restart a cancelled run or recover an interrupted execution. The optional desktop command layer also exposes resume, but this does not establish a rendered GUI control.

## Identity storage

The generated private key lives in `runner.ed25519`, with metadata in `identity.json`, under the selected runner home. The code attempts mode `0600` on Unix. OS keychain storage is not implemented. Reusing that directory preserves the local identity across CLI rebuilds. Do not delete it as an upgrade or recovery step.

## Planned release requirements

Before offering a hosted runner release, verify the following against the exact candidate and target platforms:

- Validated gateway enrollment, identity binding and local scoped credential persistence.
- Outbound heartbeat, lease delivery, event and cancellation transport, with compatible protocol versions.
- Minimum-version configuration connected to the core's `UPDATE_REQUIRED` state and claim refusal.
- Platform builds for required Linux, macOS and Windows architectures, with target runtime proof.
- Published artifacts and checksums, platform code signing, authenticated update verification and an explicit rollback/revocation procedure.

These are release acceptance requirements. This guide does not claim that the release matrix, keychain, updater, minimum-version endpoint or hosted transport is implemented or deployed. Changes to credential format must document any required re-pairing; a minimum-version increase must wait until supported replacement artifacts are available.
