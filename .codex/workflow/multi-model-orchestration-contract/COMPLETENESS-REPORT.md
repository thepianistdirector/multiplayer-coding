# MULTIPLAYER orchestration transfer — completeness report

Status date: 2026-08-23

## Outcome

The Paper AI multi-model operating contract has been translated to MULTIPLAYER's product, repository, authority, verification, and GitHub boundaries. The orchestration documentation and bounded provider setup are implemented. Read-only transport exists on Cursor and GrokBot, and the global Grok Build home is authenticated; the strict counted execution pipeline is **not activated**. Wave 2 Round-17 baseline recovery is automated-green, but the queued product findings remain open and Wave 2 product mutation did not resume.

## Implemented artifacts

- Root `AGENTS.md`: MULTIPLAYER mission, module map, security and Git invariants, verification gates, strict routing/cardinalities, exact-subject review rules, and fail-closed provider/integration requirements.
- `PROVIDER-RUNBOOK.md`: observed Grok Build, Cursor Agent, Grok Bot desktop, and Grok Bot GitHub states plus their activation gates.
- `MULTIPLAYER-ORCHESTRATOR-LAUNCH-PROMPT.md`: one bounded continuation order for recovering and closing Wave 2.
- `grok-build-isolated-config.toml`: a task-home profile that disables inherited Claude/Cursor/Paper AI rules, skills, agents, hooks, MCP servers, workflows, and sessions.
- `docs/adr/0011-github-v1-authority-and-portability.md`: GitHub remains v1 code authority; Wave 4 owns a minimal portability seam; native forge work remains outside v1.
- `.planning/PROJECT.md`: the GitHub authority decision now points to accepted ADR 0011.

## Review and correction evidence

Three independent Codex subagent reviews were supplemental and do **not** fill the contract's Grok, Terra, or Sol seats:

- orchestration fidelity: `REVISE AND RESUBMIT`;
- orchestration adversarial: `FAIL AND REVISE`;
- GitHub ADR: `GO — APPROVE WITH CONDITIONS`.

The revised artifacts now:

- keep orchestration lightweight: bounded prompts, owned paths, ordinary diffs, focused tests, and runtime evidence instead of packet schemas, hashes, lease files, or receipt ledgers;
- separate write ownership from exact read-only dependency context and complete candidate-tree review;
- require full-cohort QA after material/high-risk remediation rather than allowing a two-seat delta shortcut;
- distinguish local process evidence from remote GrokBot job/cancellation evidence;
- require runtime model attestation, bounded inference egress, and OS-enforced Cursor isolation;
- add stale-write, replay, compare-and-swap, and immutable repository identity controls to any future GitHub write protocol;
- preserve the invalid first Cursor attempt while recording the later valid read-only pilot, and keep all routes unavailable for counted work until their remaining gates pass;
- correct the launch path and GitHub decision registry;
- phrase portability as a Wave 4 obligation rather than a current implementation claim and cite the specific GitHub incident.

## Provider evidence and nonclaims

- Grok Build `1.0.4`: the global home is authenticated through grok.com and exact selector `grok-4.6` is visible. SuperGrok Heavy showed weekly usage at 10%, including Grok Build at 1%; extra usage credits were zero and auto top-up was inactive. A CLI `total_cost_usd` field is telemetry, not evidence of an external charge, so billing is no longer the blocker. Official xAI documentation says Grok 4.6 powers Grok Build, while prior machine metadata selected `current_model_id=grok-4.6` with `xhigh` and the backend response labelled the runtime `grok-4.6-build`. The literal suffix mapping remains inferred rather than explicitly documented under the exact-identity contract.
- A new isolated Grok attempt used a root-created independent clone at the same HEAD with no remote and distinct file identities, an exact candidate copy, a task-specific `GROK_HOME`, and a strict sandbox. Inspection showed zero hooks, external skills, or MCP servers; only three built-in agents; and disabled Claude, Cursor, and Codex compatibility cells. A one-use access-token broker was prepared without copying the global authentication file or a refresh credential, but the clean home did not invoke it. The attempt exited `Not signed in` before inference, produced no model result or counted work, and made no login or credential mutation. Grok Build remains `UNAVAILABLE` for counted work because isolated authentication delivery and exact alias mapping remain open. Running `grok login` or pre-populating credentials requires Lucas's explicit approval.
- Cursor Agent `2026.08.11-e8db854`: authenticated and exposing `cursor-grok-4.6-xhigh`, `gpt-5.6-sol-xhigh`, and `gpt-5.6-terra-high`. Cursor showed plan Pro, On-Demand Usage `Off`, and 10.2M total tokens for Aug 17–23, all `Included` and zero `On-demand`; prior Grok, Terra, and Sol rows were marked `Free`. The earlier interactive attempt was invalid, but a later disposable-clone `--print` pilot selected `cursor-grok-4.6-xhigh`, returned the expected heading plus `NO FINDINGS`, exited finitely, left the clone unchanged, and left no descendant. The route is `READ_ONLY`, not yet counted, and unavailable for writes because exact runtime identity and containment remain unclosed.
- Grok Bot `0.24.0`: `MULTIPLAYER Implementer` and `MULTIPLAYER Researcher` were created and kept separate from Paper AI. The Researcher verified private read connector access and exact empty-repository behavior after withdrawing one false default-branch inference. The route is `READ_ONLY`, not counted, and has no GitHub write authority.
- Private repository `thepianistdirector/multiplayer-coding` exists and is configured as local `origin`. It has no branch or pushed content. Repository creation, local remote configuration, bot creation, and read-only connector probes were explicitly authorized; no commit, push, PR, issue, Action, setting change, or code publication occurred.

Lucas authorized bounded necessary private-repository source transmission and selected activation of all three routes. Authentication state changed only through the existing provider account, one obsolete non-secret Grok configuration key was removed, and the provider UIs now verify included-only use with paid continuation disabled. No secret was copied into the isolated Grok surface, and no login, credential mutation, commit, push, pull request, product edit, counted provider result, or Wave 2 completion is claimed by this transfer.

## Wave 2 recovery evidence

- The repository/source baseline remained on `main` at HEAD `d9299a946ec243cf2de1f1c2c103e05a2f72ab40` with the same tracked dirty diff and untracked inventory throughout validation.
- The Round-17 focused in-memory gate passed: **41/41** tests covering the applied refresh/public-copy/hydration/completion corrections.
- The complete in-memory server gate passed: **126 passed / 105 Postgres-only skipped**.
- The complete non-Postgres gate passed: unit packages, lint, Prettier, 7 web files / **24/24** tests, production web build, 7 edge files / **45/45** tests, and `git diff --check`. An initial root typecheck overlapped the next build and transiently failed while `.next/types` disappeared; the final sequential rerun passed **18/18**, confirming a harness-concurrency artifact rather than a source failure.
- The first isolated Postgres attempt used a bundled local server without `pgcrypto`; 101 tests failed at migration bootstrap for that one infrastructure reason. It is not product evidence.
- The repository's intended Postgres 18 Docker service migrated fresh task-specific databases through all 26 migration files ending at `0025_wave2_grant_and_definer_sweep.sql`. A focused fresh-Postgres run passed **78/78**. Two separate fresh-Postgres full runs each passed **26 files / 231 tests**, in **92.34 seconds** and **92.35 seconds**.
- The primary checkout retained the same HEAD, ordinary diff, and untracked inventory; no Wave 2 source byte changed during recovery validation.
- `.planning/STATE.md` still describes Wave 1 and is stale relative to the dirty Wave 2 work. Per the Wave 2 spec, it remains a wave-close update rather than being rewritten during this recovery-only packet.

## Remaining activation gates

1. Preserve the verified included-only hard stops, resolve Grok Build's selected/runtime identity mapping, and prove isolated authentication without exposing or pre-populating credentials.
2. Prove exact runtime identity and finite revision binding for Cursor and GrokBot, then validate enough exact Grok/Terra/Sol seats to satisfy the selected strict cardinalities without overage spending.
3. Only then resume the queued Wave 2 product mutations: OAuth atomicity, local entitlement healing, SQLSTATE `25P03`, grants/DEFINER hardening, proof-clearing, the join-link revoke race, private-project non-enumeration, and the named test-integrity fixes. Use normal Git status/diffs, disposable copies for external agents, focused tests, and runtime evidence—no workflow hashes or receipt machinery.

Until these gates close, the accurate status is: **orchestration contract adapted; current Wave 2 baseline automated-green; strict remediation/review blocked; Wave 2 incomplete**.
