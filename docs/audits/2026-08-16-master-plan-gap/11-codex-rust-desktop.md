# Auditor 11 — Codex adapter / Rust runner / desktop

**Area:** Codex adapter / Rust runner / desktop  
**Overall:** Phase 6 is a protocol-and-policy surface, not a real execution backend. Local Codex is discovered on PATH without reading credentials. Missing secure mode does **not** block — it silently becomes Simulated. Git/PR completion is fabricated. The Tauri desktop app has no frontend. Provider-limit mapping exists; the checkpoint does not survive restart.

Planning still marks EXEC-04/05 and GHUB-03 Pending. `docs/implementation-status.md` marks Phase 6 done.

## Crate-by-crate

Compile/test: tests are present at the counts claimed in the completion report. This audit did not re-run `cargo test`. CI `continue-on-error: true`. Status still says “compile still being hardened.”

| Crate / app | Tests present | Reality vs 20.8–20.11 |
| --- | --- | --- |
| `crates/runner-protocol` | 9 | Types exist. Success artifact helper is fake |
| `crates/runner-core` | 18 | Policy/lease machine is real. Workspace is `mkdir`. No git worktree, no OS sandbox, no resume |
| `crates/sandbox` | 4 | Library only. Never wraps the Codex process. No Docker backend |
| `crates/codex-adapter` | 3 | PATH detect, no credential read. Real CLI success still returns `simulate_completion` |
| `crates/runner-cli` | 0 | `pair` / `status` / `pause` / `kill` / `run --simulate`. Real run refused |
| `apps/runner-desktop` | 1 | Backend stub. No UI. Exits 2 without `--features desktop` |
| `apps/runner-cli` (Node) | 0 own | `pair`/`status` print JSON; `simulate` loads file DB. No `run` |
| `packages/runner-protocol` | 2 vitest | Detects `which codex`. Missing Codex → silent simulate |

## Verify results

### Discover local Codex without extracting credentials — PASS (narrow)

`CodexAdapter::detect()` walks PATH for a `codex` file. Never reads `~/.codex`, cookies, or tokens. Spawn strips `CODEX_API_KEY` / `OPENAI_API_KEY` / `CHATGPT_SESSION`. No official app-server (20.9).

### Missing secure mode BLOCKS — FAIL

No Codex binary → `AdapterMode::Simulated`. `start()` force-simulates. TS `executeCodexAdapter` falls through to `executeSimulatedRun`. `BLOCKED_POLICY` has zero call sites for missing Docker/sandbox. `SandboxPolicy` is never applied to the child. `prepare_workspace` is `create_dir_all` + a marker file.

### Provider limit + checkpoint — PARTIAL

Detect + map to `BlockedProviderLimit` + tests exist. No account-rotation. `PersistedState` stores `current_run_id` only; `load_or_init` drops `current_run`. 20.10 resume after restart unimplemented. No 30-minute checkpoint timer.

### Success path git/gh draft PR — FAIL success / PASS failure (server)

After a real `codex exec` exit 0, adapter still returns `simulate_completion` — fabricated branch, commit SHA, fake PR URL. Only `git --version` and `gh auth status` are invoked. Required tests are copied into the prompt string and never executed.

GHUB-03 is vacuously true: the platform never receives a local GitHub token because the runner never uses local git/gh for completion. The requirement is not met.

Failure does not mark the task DONE on the server. `completeSimulatedRun` → `IN_REVIEW`. `DONE` only on PR approve. Rust success marks the **run** Completed with fake artifacts.

### CLI — SPLIT / incomplete

Rust: `run` without `--simulate` errors. Documented `cargo run -p runner-cli -- pair` fails clap (`--code` required). Pair with no `--gateway` always `pair_offline`. No outbound WebSocket.

Node (`pnpm runner:dev`): detection stub. No pairing, no run.

### Desktop vs 29.19 — STUB

Five Tauri files. No `package.json`, no `index.html`, no React/CSS, no `dist/`. `tauri.conf.json` points at missing `../dist`. Zero of the 29.19 screens exist as UI. Pause/kill exist as commands only.

## Credential isolation

Isolated: detect path never opens credential stores; outbound key denylist; lease `token_hash` only; capability report has no token; Unix 0600 on identity files (not keychain); pairing body is public key + device metadata.

Not isolated: spawned `codex` can read `~/.codex` itself; policy is not an OS jail; `redact_line` only truncates known prefixes; JSONL can still carry reasoning.

## Gaps for plan

1. Secure-mode gate (20.8) — missing binary/Docker/sandbox → `BLOCKED_POLICY`. Simulate only with explicit `--simulate` / EXEC-06.
2. Real Git completion (20.11, EXEC-05, GHUB-03) — worktree, `base_sha`, required tests, push, `gh pr create --draft`. Delete `simulate_completion` as the real-path return.
3. App-server + structured CLI (20.9). Stream events concurrently. Filter hidden reasoning.
4. Provider-limit checkpoint durability (EXEC-04, 20.10). Persist `current_run`.
5. Actual sandbox — apply jail / Codex sandbox flags / ephemeral container for Project Runner.
6. Failure must not emit `draft_pr_created` or `RunStatus::Completed`.
7. One CLI — wrap or drop the Node stub. Implement pair/status/run + logs/revoke.
8. Desktop 29.19 frontend + wire `desktop` feature and a real `dist`.
9. Honesty in status docs. Fail CI if `cargo test --workspace` fails.
10. Pairing/runtime: keychain, outbound gateway WS, persist runner token.

**Not a gap:** simulated adapter as a **named** demo path; lease replay/manifest mismatch/deploy-deny tests; protocol denylist for credential field names.
