# MULTIPLAYER multi-model provider runbook

Status date: 2026-08-23

This file records observed route truth and the activation procedure for the strict orchestration contract in `AGENTS.md`. A provider being installed or technically capable does not make it authorized or countable.

The strict pipeline is not operationally ready at this baseline because no external route currently fills a counted seat. Lucas authorized bounded necessary files from this private repository to traverse Cursor/Grok inference transport on 2026-08-22; never include secrets or unrelated repository content. Documentation is not activation evidence.

## Status vocabulary

- `UNAVAILABLE`: cannot satisfy authentication, quota, identity, isolation, collection, or authority gates.
- `READ_ONLY`: may perform the named non-mutating probe or review class only.
- `WRITE_AUTHORIZED`: may perform one exact bounded write class under a current packet and protocol. It is never standing product or GitHub authority.

## Current route matrix

| Route | Observed state | Counted work | Evidence and blocker |
| --- | --- | --- | --- |
| Grok Build CLI | `UNAVAILABLE` for counted work | None | `/Users/lsantana/.grok/bin/grok`, version `1.0.4`; the global home is authenticated through grok.com and `grok models` exposes exact selector `grok-4.6`. Official xAI documentation says Grok 4.6 powers Grok Build, and prior machine metadata selected `current_model_id=grok-4.6` with `xhigh` while the backend response labelled the runtime `grok-4.6-build`. That is strong alias evidence, but the literal suffix mapping is not explicitly documented, so exact identity remains inferred rather than contract-verified. An isolated one-turn attempt used an independent clone, a task-specific `GROK_HOME`, and the strict sandbox described below, but exited before inference with `Not signed in`; it produced no model result or counted work. Authentication delivery and exact alias mapping remain blockers. |
| Cursor Agent CLI | `READ_ONLY` | Not yet counted | `/Users/lsantana/.local/bin/cursor-agent`, version `2026.08.11-e8db854`; authenticated and exposes `cursor-grok-4.6-xhigh`, `gpt-5.6-sol-xhigh`, and `gpt-5.6-terra-high`. A later 2026-08-22 headless pilot superseded the earlier invalid interactive attempt: `--print --output-format json --mode ask --sandbox enabled --trust` ran only in a root-prepared disposable clone, selected `cursor-grok-4.6-xhigh`, returned the expected README heading and `NO FINDINGS`, exited finitely, left the clone unchanged, and left no descendant. The remaining counted-seat gate is stronger runtime identity and tool/credential/network containment; write work is unavailable. |
| SuperGrok quota boundary | Included-only state observed | Applies to Grok Build | SuperGrok Heavy showed weekly usage at 10%, with Imagine 7%, Chat 1%, Grok Build 1%, and App Builder 1%. Extra usage credits were zero and auto top-up was inactive. A CLI `total_cost_usd` telemetry field is not evidence of an external charge and is no longer a billing blocker. Re-check immediately before every batch; percentages are dated observations, not reserved capacity. |
| Cursor quota boundary | Hard stop observed | Applies to Cursor Agent and Grok Bot account | Cursor Settings showed plan Pro and On-Demand Usage `Off`. The Aug 17–23 view showed 10.2M total tokens, all `Included` and zero `On-demand`; prior Grok, Terra, and Sol rows were marked `Free`. Re-check at every batch; usage is a dated observation, not reserved capacity. |
| Grok Bot desktop | `READ_ONLY` for bounded probes | Not counted | `/Applications/Grok Bot.app`, bundle `com.anysphere.sand`, version `0.24.0`; authenticated to the same Cursor account. Distinct `MULTIPLAYER Implementer` and `MULTIPLAYER Researcher` identities were created and confirmed their bounded roles. Paper AI bots remain separate and prohibited. Exact runtime model identity, revision binding, and finite provider job collection are still unproven. |
| Grok Bot GitHub | `READ_ONLY` | Not counted | Private repository `thepianistdirector/multiplayer-coding` exists, local `origin` points to it, and the remote is empty. The Researcher connector returned `visibility="private"`, `private=true`, `full_name`, an empty branch list, and the provider's HTTP 409 `Git Repository is empty`; this matched an independent `gh` check. It first falsely inferred that `main` existed, then withdrew the claim after exact-output recheck. No GitHub write authority exists. |

No active Grok Build or Cursor Agent pilot process remained after collection. Their disposable locations were unchanged for the surfaces each pilot could touch, and no known descendant remained. Grok Bot stays installed as a desktop service but has no active MULTIPLAYER job after the connector probes.

## Preflight required before every generative batch

Record only non-secret evidence.

1. Verify repository root, branch, HEAD, dirty inventory, active processes, and packet snapshot.
2. Verify the exact account's on-demand or overage spending remains disabled. If the provider cannot prove a hard stop, mark it `UNAVAILABLE`.
3. Verify the exact runtime model and reasoning tier from provider metadata when available; reject observed fallback. Do not create a receipt system for this.
4. Verify the session policy denies filesystem mutation for reviewers, model-initiated network egress, browser/GitHub writes, MCP mutation, credential access, and nested agent delegation. The sole allowed egress is the named provider inference transport for the bounded source packet authorized by Lucas.
5. Start a minimal frozen non-secret read-only pilot and require a collectable session ID, parseable complete result, exact source identity, and unchanged snapshot.
6. Retain the route, selected/runtime model evidence, bounded prompt, useful output, and exit status in the active task notes. Do not create hashes or a receipt ledger.
7. Stop new dispatches on auth refresh, model fallback, missing selector, quota-limit, paid-continuation, tool-init, snapshot-drift, or collection failure.

Availability probes do not fill QA, audit, or adversarial cardinality.

## Grok Build activation

Read-only probe commands:

```bash
grok --version
grok models
```

Activation gates:

1. Authentication remains valid without exposing or copying credentials. This passed on 2026-08-23 through `grok models`.
2. `grok models` completes without configuration or auth warnings and lists exact `grok-4.6`. This passed on 2026-08-23 after removal of the obsolete non-secret `[privacy]` acknowledgement.
3. Account billing proves included-only hard stop and no paid continuation. This passed on 2026-08-23: weekly usage was 10%, extra usage credits were zero, and auto top-up was inactive. The CLI's `total_cost_usd` telemetry is not itself external-charge evidence.
4. The provider documents or machine metadata establish whether the observed `grok-4.6-build` runtime label is the expected backend identity for selected `grok-4.6`; do not infer equivalence.
5. A root-owned wrapper creates a task-specific `GROK_HOME`, seeds `grok-build-isolated-config.toml`, supplies authentication without copying credentials into the worker surface, and proves `grok inspect` marks Claude/Cursor rules, skills, agents, hooks, MCP servers, and sessions disabled. The 2026-08-23 attempt proved the clean home and sandbox state: zero hooks, external skills, or MCP servers; only three built-in agents; and disabled Claude, Cursor, and Codex compatibility cells. A one-use access-token broker was prepared without copying the global authentication file or a refresh credential, but the clean home did not invoke it and exited `Not signed in` before inference. Running `grok login` or pre-populating credentials requires Lucas's explicit approval.
6. A frozen review snapshot passes this collectable shape:

```bash
GROK_HOME=<isolated-home> grok --output-format json \
  --cwd <immutable-snapshot> \
  --model grok-4.6 \
  --reasoning-effort xhigh \
  --max-turns 1 \
  --permission-mode plan \
  --disable-web-search \
  --no-memory \
  --no-subagents \
  --disallowed-tools "Agent,Task,Bash,Edit,Write,MultiEdit,WebSearch,WebFetch" \
  --single "<bounded review packet>"
```

7. Postflight proves exact HEAD, independent gitdir, unchanged snapshot, no child processes, and a valid complete finding set.

Grok Build remains unavailable for write work until the independent-clone wrapper, credential denial, approval bridge, process containment, and atomic artifact-copy protocol are exercised end to end.

## Cursor Agent activation

Read-only probe commands:

```bash
cursor-agent status
cursor-agent --list-models
```

Non-counting experimental review shape:

```bash
cursor-agent --print \
  --output-format json \
  --mode ask \
  --sandbox enabled \
  --workspace <immutable-snapshot> \
  --model <exact-selector> \
  "<bounded review packet>"
```

Do not add `--force`, `--yolo`, `--auto-review`, `--approve-mcps`, or an unreviewed plugin directory. `--trust` is allowed only for a root-prepared disposable clone whose contents, remotes, credentials, and write boundaries were verified before launch; never use it on the dirty primary or unknown content.

Before counting a seat, the pilot must prove that `ask` mode and the active configuration deny edits, shell writes, MCP approval, external communication, and Task/Agent/subagent dispatch. Selector presence alone is insufficient.

Because the live CLI advertises tool access in `--print`, a counted reviewer additionally requires an isolated configuration/home, a read-only candidate copy, no keychain or credential access, denial of command execution and model-initiated egress, and focused probes for writes, home reads, MCP, nested agents, and network access. Workspace trust must be established without weakening these controls, and the session must return a finite machine-parseable result with usable runtime-model evidence.

Cursor Agent is unavailable for write work until a tested wrapper independently clones the exact packet baseline, denies nested agents and credentials, approves each mutation, contains all descendants, and copies out only the owned delta.

## Grok Bot topology and activation

The configured project-specific bots use these exact names:

### MULTIPLAYER Implementer

- Purpose: bounded implementation, remediation, focused tests, and evidence collection from Codex packets.
- Required packet: objective, owned paths, protected surfaces, base revision, acceptance checks, required evidence, prohibited actions, and finite completion artifact.
- No repository or GitHub write until the exact transport is separately activated.

### MULTIPLAYER Researcher

- Purpose: bounded source verification, architecture research, product evidence, and independent read-only review.
- Default authority: read-only. It never edits product code or mutates GitHub.
- Output distinguishes source-confirmed facts, live observations, inferences, and unknowns.

Desktop activation gates:

1. Lucas creates or approves the two project bot identities. Completed on 2026-08-23.
2. Codex verifies the bots are distinct from Paper AI and the general account bots. Completed on 2026-08-23.
3. The same account hard stop remains enabled.
4. Each bot returns a trusted exact runtime model identity compatible with the requested seat.
5. One frozen revision-bound read-only pilot returns a collectable finite artifact and makes no cloud-computer, plugin, network, or filesystem mutation outside the named read surface.
6. The normal completion/polling protocol ties the result to the named branch/commit and reviewed diff and prevents self-triggered follow-up work.
7. Remote completion evidence includes event/job identity, provider-side terminal state, cancellation acknowledgement on timeout, non-resumability or lease expiry, and proof that any remote write credential expired.

GitHub activation additionally requires:

1. a Lucas-named non-public repository and non-default branch pattern; the private repository exists, while a future write branch pattern remains unapproved;
2. an installed connector whose live account and exact repository visibility are verified without enumerating unrelated repositories; read visibility passed on 2026-08-23;
3. a least-privilege token or app configuration that technically denies default-branch writes, Actions dispatch, secrets, environments, settings, unrelated repositories, and unrelated communications;
4. one revision-bound read-only pilot;
5. a Lucas-approved versioned write protocol with immutable repository node ID, event, exact base SHA, expected target SHA or null, unique branch, target paths, payload, idempotency key, compare-and-swap semantics, volume, expiry, revocation, polling, cancellation acknowledgement, completion artifact, permission, and consumer allowlists;
6. a live preflight immediately before any initiating write.

Creating the remote, connecting the read surface, or proving repository visibility does not authorize a job. No further GitHub mutation is currently authorized for MULTIPLAYER.

## Collection and failure rules

- Every counted seat has one purpose, ordinal, session, prompt artifact, raw output artifact, and exact snapshot. Reuse cannot fill another seat.
- A complete non-empty finding set is valid without `NO FINDINGS`. An empty set must state `NO FINDINGS` explicitly.
- Invalid or incomplete sessions produce no integrable artifact. Quarantine their outputs and replace the ordinal at most once in a fresh snapshot.
- Do not expose email addresses, tokens, account internals, private repository content, or billing details beyond the minimum non-secret availability evidence required by the contract.
- Update this runbook after every material provider, account, quota, model, connector, or protocol change. Do not upgrade a route's state from memory.
