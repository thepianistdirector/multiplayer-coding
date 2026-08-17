<!-- generated-by: gsd-doc-writer -->
# Runner Releases

Artifacts: headless `runner-cli` and optional `runner-desktop` (Tauri) for macOS, Windows, and Linux. They share `crates/runner-core`.

## Versioning

- Runner reports a version in the capability snapshot.
- Platform exposes `GET /api/v1/config/runner-min-version`.
- Runners below min-version move to `UPDATE_REQUIRED` and cannot claim new leases.
- Protocol version lives on the event envelope (`protocolVersion`). Gateways must ignore unknown future event types.

## Build

```bash
pnpm rust:check
cargo build -p runner-cli --release
# desktop (when the Tauri app exists)
# pnpm --filter @multiplayer/runner-desktop build
```

CI build matrix: Linux x86_64, macOS aarch64/x86_64, Windows x86_64. Do not treat a Linux binary as evidence about a macOS artifact.

## Signing and updates

v1 ships **signed-update scaffolding**:

- Release checksums published with the GitHub Release
- Signature verification hook in the updater (fail closed when a signature is present)
- No silent downgrade of sandbox mode after an update

<!-- VERIFY: code-signing certificates (Apple Developer, Windows Authenticode) and update base URL -->

Compromised update channel is threat T-15. Rotate signing keys and bump min-version if a bad artifact shipped.

## Rollout

1. Publish binaries and checksums.
2. Deploy gateway + web that understand the new protocol (backward compatible).
3. Lower `runner-min-version` only after the new build is available for all supported OS/arch pairs you require.
4. Revoke specific runner IDs if a build is malicious; do not wait for min-version.

## Pairing after upgrade

Identity keys live in the OS keychain and survive upgrades. If the identity credential format changes, require re-pair. Document that in the release notes.

## Local development builds

```bash
pnpm runner:dev
cargo run -p runner-cli -- pair
```

Development builds talk to the local gateway and use the simulated adapter unless configured otherwise. They must refuse production pairing codes (code issuer + gateway audience checks).
