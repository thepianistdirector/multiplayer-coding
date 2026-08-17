# Auditor 10 — Runner protocol / pledges / leases / Build Room

**Area:** Runner protocol / pledges / leases / Build Room  
**Overall:** Two disconnected stacks. Domain tests cover bait-and-switch, replay, and simulated draft-PR in-memory. The live path (signed pledges, keychain pairing, JWT gateway, streamed Build Room) is not wired. Edge Durable Objects exist but are unauthenticated and do not share pairing/lease state.

Docs mark Phase 5 done; the live protocol does not.

## Two incompatible protocols

| Layer | Manifest / lease shape | Token hash |
| --- | --- | --- |
| `@multiplayer/domain` + server + web | `version`, `repositoryIdentity` string, `maxWallClockMs` | `sha256(token)` |
| `apps/edge` + `crates/runner-protocol` | `protocolVersion`, `repository` object, `maxWallClockSeconds` | `sha256("lease:{token}")` |

A lease issued by `MultiplayerApp.acceptPledge` cannot be claimed on the edge or by `runner-core`. A Rust-signed pledge cannot be verified by the TypeScript server.

Required HTTP surface `POST /api/v1/runner/*` is missing on Next.js. Edge uses `/v1/pair/*`, `/v1/runners/:id/heartbeat`, `/v1/leases`, `/v1/runs/:id/events|cancel`.

## Pairing (RUNR-01)

Edge pairing primitives are real: 8-char codes, hashed storage, 10-minute TTL, single-use, rate limits. Tests cover hash-only storage, replay CONFLICT, expiry.

Web pairing is a stub: `publicKey: 'pk-'+user.id`, no code, inserts ONLINE immediately.

Private key is not in the OS keychain. Rust writes Ed25519 seed to `runner.ed25519` mode 0600. `pnpm runner:dev` is a Node stub that prints JSON.

Rust CLI `pair` without `--gateway` is offline and ignores the code. HTTP client is plaintext `http://` only. Completing pairing keeps the **local** identity, not the server’s.

## Capability report / policies

Rust `CapabilityReport` is the right shape and calls `assert_outbound_safe`. **It is never sent to the platform.** Forbidden-field checks are key-name only.

Rust default policy is conservative (`allow_auto_start: false`). TypeScript has no runner policy object. `canAutoStart` is defined and never called. Acceptance always issues a lease. Default web checkbox is auto-start **on**.

## Signed pledges

Rust can canonicalize and Ed25519-sign. Server never verifies a signature. Web signs with `` `sig:${user.id}:${taskId}` ``. Pledge form missing most 21.1 fields.

## Leases (EXEC-01 / EXEC-02)

Domain lease (tested, in-process): opaque 32-byte token, SHA-256 hash stored, 15-minute TTL, single-use, runner-bound, `revokedAt`, timing-safe compare.

Edge lease (tested, in-process): hash-only, 300s claim window, replay/mismatch. **Not timing-safe.** `POST /v1/leases` is **unauthenticated**. Raw tokens retained in `MemoryStore.leaseTokens`; heartbeat returns `{ lease, token, signedManifest }`.

Scenario B works in the domain harness. `RUNNING` pledges are not invalidated. Edge has no revision/invalidation path.

## Hidden reasoning / provider limit / completion

No filter for reasoning / CoT. Build Room renders `event.body` with no denylist.

Provider limit: domain + rust map to `BLOCKED_PROVIDER_LIMIT` + checkpoint. Not wired through web UI.

`completeSimulatedRun` creates a mock draft PR, does not auto-merge, moves task to `IN_REVIEW`. Reviewer approve marks `DONE`.

## Edge gateway

DOs declared: PairingHub, RunnerGateway, RunRoom.

**Split-brain:** PairingHub persists **only pairings**. Runners and leases live in that DO’s MemoryStore and die on eviction. RunnerGateway loads its own empty store. A paired runner’s WebSocket cannot see its leases.

WS upgrade accepted with no auth. `requireRunner` verifies Bearer **only if present**. Cancel and GET events have no auth. CORS is `*`. Mock platform seed is the RFC 8032 test vector in `wrangler.toml`.

15.2 almost all unmet: JWT before WS, outbound connections, batched events, authorized fan-out, hibernation, persist to Postgres, R2 logs, sequence resume.

## Simulated E2E: tested vs runnable

Tested in-memory: A, B, E, G slices; domain unit; TS adapter; rust engine; edge unit tests (no Wrangler/DO/WS).

Human demo: offer fake-signed pledge → accept → Build Room → “Start simulated runner”. That button can **skip the lease** if no token. Accept redirect does not pass the token.

`pnpm runner:dev` does not talk to the gateway. `cargo run -p runner-cli -- run --simulate` is local-only. Tauri has no UI; `desktop` feature off by default.

`packages/runner-protocol` is an in-process adapter over `MultiplayerApp`, not a protocol crate.

## UI

Build Room: title, status, branch, tabs, cancel, draft PR link, simulated start. Missing live stream, reconnect, checkpoint action, provider-limit recovery, hidden-reasoning redaction. Diff/preview are static copy. Zero WebSocket/EventSource in `apps/web`.

Project/org runner pages are titles only.

## Compile / hardening

Interop will not compile into one path. CI rust `continue-on-error`. Two binaries named `multiplayer-runner`. Optional runner auth. Unauthenticated lease mint/cancel/WS. PairingHub drop of runners/leases. Edge token compare not timing-safe. Mock signing seed in repo. Identity on disk as hex seed. `executeCodexAdapter` falls back to simulated if Codex missing.

## Gaps for plan

1. Unify one protocol (canonical manifest, `lease:` hash prefix, signed pledge) across domain, edge, Rust.
2. Wire live path: web pairing-code → edge complete → persist runner in Postgres → Rust CLI stores server credential → outbound WS.
3. OS keychain for the private key.
4. Verify Ed25519 pledges; complete 21.1 form; call `canAutoStart`; default auto-start off.
5. Gateway hardening: required JWT/bearer; authenticate lease issue; timing-safe compare; deliver token once over authenticated socket; persist runners+leases; revoke/reject; hibernation.
6. Build Room client: authorized WS, sequence resume, filter hidden reasoning, persist milestones, R2 chunks.
7. Close the sim bypass: must claim a real lease.
8. Invalidate unused leases on the gateway when task hash changes.
9. SQL: pairing codes, capability snapshots, policies, manifests, run events/checkpoints, RLS.
10. Replace `pnpm runner:dev` stub with Rust CLI against local Wrangler.
11. Policy + workspace: isolated git worktree + base SHA; no silent Codex→sim fallback.
12. Desktop shell or drop the Phase 5 checkbox.
13. Correct implementation-status Phase 5/6.

**Verdict:** Domain rules for bait-and-switch, single-use hashed leases, and simulated draft-PR are real and tested. The pledged execution protocol is not end-to-end. Treat Phase 5 as **not done**.
