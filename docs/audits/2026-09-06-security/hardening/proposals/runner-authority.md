# Security Hardening Proposal: One authenticated runner grant

## Decision

We need to decide how remote work becomes local execution authority before we connect the edge gateway to the Rust runner. I recommend a canonical, authenticated grant with a consumed execution handle. Until that boundary is demonstrated, we should preserve the local-only simulation gate.

## Executive Recommendation

Our options are **Option 1: Keep local simulation and strengthen edge limits**, and **Option 2: Introduce a canonical authenticated grant and consumed handle**. Option 1 is a useful shipping posture when reliable online execution is not yet available. Option 2 is the proposed integration design; it is not permission to turn on real execution without the separate sandbox prerequisite.

We can make this migration incremental without accepting legacy unsigned authority. We can test the new representation and claim protocol while remote admission remains disabled, then enable only an explicitly supported version. We should never interpret a network failure or unknown protocol as permission to fall back to weaker verification.

## Evidence

I inspected the original runner claim and execution functions, signature verification, edge authorization and lease code, and the focused runner patch in an independent clone. The distinction that most influences this proposal is that the edge checks authoritative stored leases, while the original Rust API interprets a supplied envelope without contacting that authority. The scan does not establish a deployed remote route into that API.

| Evidence | Finding or source | What it establishes |
| --- | --- | --- |
| base-3 | Plaintext runner pairing | The original client accepts non-loopback HTTP destinations; `crates/runner-cli/src/main.rs:134-174`. |
| base-4 | Shared gateway event exhaustion | Unique event payloads accumulate without retention limits; `apps/edge/src/events.ts:51-104` and `apps/edge/src/index.ts:26-33`. |
| authority-source | Self-described Rust delivery | Original `crates/runner-core/src/engine.rs:252-318` verifies the supplied manifest key and compares unsigned lease fields before local mutation. |
| edge-authority-source | Stored edge authorization | `apps/edge/src/auth.ts:99-184` separates platform/runner authority; edge lease operations consult stored bindings. |

The refreshed canonical draft also records the following low-severity, conditional library findings. We keep their exposure calibration: shipped entry points simulate, and a remote ingestion path was not established.

| Finding | Meaning |
| --- | --- |
| runner-01 — Attacker-selected signing key | Independently provisioned signing authority is required. |
| runner-02 — Unsigned lease authority | All authority fields require an authenticated canonical grant. |
| runner-03 — Run identifier traversal | Strict identifiers and owned workspace construction are required. |
| runner-04 — Execution payload substitution | Adapters must consume accepted immutable bytes. |
| runner-05 — Completed or cancelled run restart | Execution handles must be consumed with durable state checks. |
| runner-06 — Ignored lease deadlines | Claim and execution admission must enforce authenticated deadlines. |

These are observed source properties. We infer that independently owned representations make it easy to preserve a signature check while losing the authority it is supposed to establish. A valid signature proves that a key signed bytes; it does not establish that the platform accepted the task or issued this particular execution opportunity.

The independently reviewed tactical patch replaces external Rust admission with equality against a private, locally issued simulation delivery. That is a containment measure. It is deliberately not the canonical remote protocol we propose here.

## Current Design And Failure Mode

We currently have separate useful pieces: edge pairing and stored lease authorization, Rust signatures and local replay records, and adapter interfaces that accept execution data. They have not been demonstrated as one end-to-end production authority chain. The original pairing client also exposes its one-time code over plaintext outside loopback. Repairing that transport alone would leave the lease representation and signer provenance unresolved.

Event traffic deserves a boundary in the same design. The original gateway routes pairing, leases and retained run events through one globally named object. Even a correctly authenticated runner can abuse allowed event input. We therefore need both authority checks and bounded consumption; neither substitutes for the other.

## Desired Invariants

- We accept remote work only when independently provisioned platform authority binds the runner, run, pledge, task revision, permissions, token hash, nonce and deadlines.
- We consume a grant once in durable authority state; a lost reply can recover that claim, but cannot create a second execution.
- We pass an immutable consumed handle to the adapter, rather than allowing it to receive replacement work after verification.
- We send pairing credentials only over authenticated confidential transport outside explicit loopback development.
- We bound event requests, per-run retention and total retention, and keep their failure domain away from unrelated lease authority.

## Constraints And Non-Goals

We retain GitHub as source-control authority and the edge/Rust canonical protocol commitment. We do not add a third protocol or move personal credentials into hosted systems. No latency, retained-memory or availability budget was supplied, so we use a balanced profile and leave enablement thresholds to measured design acceptance.

This work does not itself sandbox a correctly authorized malicious task. We also do not broaden the authority of browser identities or GitHub OAuth tokens to implement runner repository access.

## Before Architecture

The dotted edge matters: we have related components, not a proven integrated delivery path.

```mermaid
flowchart LR
  Caller["Platform caller"] --> Edge["Edge lease authority"]
  Runner["Runner client"] -->|"Pairing over handwritten HTTP"| Edge
  Edge --> Events["Shared event retention"]
  Supplier["Delivery supplier"] --> Core["Rust runner core"]
  Core -->|"Self-described signature and lease"| Adapter["Adapter boundary"]
  Edge -. "Integration not wired" .- Core
```

We should avoid filling that gap with a thin HTTP client that trusts the existing envelope. Such a client would make reachability easier without repairing the underlying authority representation.

## Options

### Option 1: Keep local simulation and strengthen edge limits

We can retain the tactical containment posture: reject external Rust deliveries, match a locally generated simulation delivery exactly, reject non-loopback plaintext pairing, and enforce bounded edge event input and retention. This preserves deterministic local development and gives us time to specify the real protocol without allowing partially authenticated work.

The strongest argument for this option is its small trusted surface. We add no online execution hop, key-distribution system or cross-platform transport dependency. Exact local delivery matching can bind all current fields without pretending that a publicly known development signing key is platform authority. Its cost is functional: remote execution remains unavailable, and an outstanding local delivery is intentionally process-owned rather than resumable after restart.

We should make that cost visible in capability reporting. A detected Codex binary is not an executable product capability when the adapter is disabled. Edge quotas also need explicit rejection and retry semantics so a full event buffer cannot masquerade as successful upload. Local simulation and bounded logging can be tested cheaply, but those results say little about future network performance.

```mermaid
flowchart LR
  Caller["Platform caller"] --> Edge["Edge lease authority"]
  Runner["Runner client"] -->|"Loopback only; remote disabled"| Edge
  Edge --> Events["Bounded event retention"]
  Supplier["Delivery supplier"] --> Reject["Reject external deliveries"]
  Local["Local simulation issuer"] -->|"Exact in-process delivery"| Core["Rust runner core"]
  Core --> Adapter["Simulation adapter only"]
```

| Change | Before | After | Security consequence | Cost |
| --- | --- | --- | --- | --- |
| Rust admission | Independently supplied lease | Exact private local delivery | External fields cannot manufacture authority | No online execution |
| Pairing | Arbitrary plaintext destination | Loopback-only development | No remote plaintext credential transmission | Remote pairing unavailable |
| Events | Unbounded shared retention | Bounded request/run/total state | Limits authenticated resource abuse | Explicit rejection and expiry behavior |

We can deploy these controls independently and roll back experimental integration by remaining in this mode. We should not roll back by reopening the old admission path or discarding replay state.

### Option 2: Introduce a canonical authenticated grant and consumed handle

We can define one versioned canonical grant shared by edge and Rust. Its signed bytes would include every security-relevant lease field, including the task-revision digest and exact execution policy. The runner would verify against keys provisioned independently of the delivery, with explicit key IDs, version rules and revocation behavior. Pairing would use certificate-validating HTTPS plus the gateway's required authorization, and bind the local runner identity before issuing a credential.

The edge would atomically claim that grant and return a verifiable, idempotent result. We should define the uncertain-reply case first: if the runner loses a successful response, retrying must recover the same claim, not mint another lease or execute without confirmation. On the local side, a private consumed handle would carry the accepted immutable manifest and deadline. Rust ownership can prevent reuse of that handle; the TypeScript seam should snapshot verified input and avoid exposing a mutable replacement object across asynchronous callbacks.

The attractive part is that authority becomes an explicit API product. Downstream adapters no longer have to remember which digest, token or caller field was checked earlier. The new trusted surface is key provisioning and the claim service itself, so we need rotation and revocation exercises, not just happy-path signature vectors. We should include key/algorithm/version confusion, field omissions, different timestamp forms, canonicalization differences and duplicate-message handling in the shared conformance suite.

We also propose run-scoped, bounded event retention separate from pairing/lease authority. Partitioning limits the effect of one busy runner; it does not remove the need for request, batch and cumulative quotas. More partitions may cost platform memory and increase operational overhead. We have not measured that cost, and a workload with many mostly idle runs could favor a bounded shared implementation until measurements justify partitioning.

```mermaid
flowchart LR
  Caller["Platform caller"] --> Edge["Edge lease authority"]
  Runner["Runner client"] -->|"HTTPS and runner proof"| Edge
  Edge -->|"Signed versioned execution grant"| Core["Rust runner core"]
  Core -->|"Pinned authority; durable claim"| Handle["Consumed execution handle"]
  Handle --> Adapter["Adapter boundary"]
  Runner -->|"Run-scoped bounded events"| Events["Isolated event retention"]
  Supplier["Delivery supplier"] -->|"No independent authority"| Core
```

| Change | Before | After | Security consequence | Cost |
| --- | --- | --- | --- | --- |
| Trust anchor | Key accompanies delivery | Independently provisioned platform key | Delivery cannot appoint its own authority | Key lifecycle and revocation |
| Claim | Separate local interpretation | Durable authoritative idempotent claim | One grant cannot create repeated execution | Online claim latency |
| Adapter input | Replacement payload accepted | Immutable consumed handle | Accepted work cannot be substituted | API migration |
| Events | Global control-plane retention | Run-scoped bounded retention | Smaller availability failure domain | Partition overhead |

We can introduce this option behind disabled remote admission, validate it with deterministic vectors and a disposable integration environment, and enable one supported version only after both language implementations agree. If deployment or key rotation fails, the safe rollback is to stop new remote claims and retain tombstones while returning to Option 1. We must not revive old grants or silently downgrade verification.

## Comparison

These directions are unmeasured unless described as source-derived. The detailed structured comparison records confidence and validation plans per dimension.

| Dimension | Option 1: local gates | Option 2: canonical grant |
| --- | --- | --- |
| Security | Source-derived reduction by disabling remote admission | Stronger explicit authority; new trusted key/claim lifecycle |
| Performance | No new remote hop | Claim round trip and durable write; measure latency percentiles |
| Memory | Finite shared retention and one pending delivery | Partition/index overhead unknown; measure active and idle workloads |
| Reliability | Predictable rejection; local restart loses pending grant | Recoverable idempotent claims; network failures must fail closed |
| Operations | Existing process model | Versioning, key rotation, revocation and partition diagnostics |
| Migration | Preserves simulations | Coordinated edge/Rust/adapter changes |
| Ergonomics | Duplicated representations remain | Handle API centralizes security ownership |
| Rollback | Stay disabled | Stop issuance, drain or terminate bounded work, retain tombstones |

We should not choose Option 2 for an assumed performance gain. We choose it because remote work needs an authority chain that the current structure does not supply. If online execution is deferred, Option 1 is proportionate and easier to operate.

## Recommendation

I recommend Option 2 as the integration design, with Option 1 retained until all authority and sandbox gates pass. We should reconsider partitioning if measured platform overhead exceeds the agreed budget and bounded shared retention already meets isolation goals. We should not reconsider the independently provisioned signer or immutable execution binding merely to reduce integration effort.

## Evidence Coverage And Residual Risk

| Evidence | Option 1 | Option 2 | Tactical protection |
| --- | --- | --- | --- |
| base-3 — Plaintext pairing | Addresses by refusing remote plaintext | Addresses with authenticated HTTPS | Keep transport guard throughout migration |
| base-4 — Shared event exhaustion | Mitigates with finite quotas | Mitigates with quotas and isolation | Quotas/expiry remain necessary |
| authority-source — Self-described delivery | Mitigates by refusing remote work | Addresses through authenticated grant/claim | Keep disablement until conformance passes |
| runner-01 — Attacker-selected signing key | Mitigates at the local-only boundary | Addresses through grant, handle and deadline enforcement | Retain tactical admission/state/path checks |
| runner-02 — Unsigned lease authority | Mitigates at the local-only boundary | Addresses through grant, handle and deadline enforcement | Retain tactical admission/state/path checks |
| runner-03 — Run identifier traversal | Mitigates at the local-only boundary | Addresses through grant, handle and deadline enforcement | Retain tactical admission/state/path checks |
| runner-04 — Execution payload substitution | Mitigates at the local-only boundary | Addresses through grant, handle and deadline enforcement | Retain tactical admission/state/path checks |
| runner-05 — Completed or cancelled run restart | Mitigates at the local-only boundary | Addresses through grant, handle and deadline enforcement | Retain tactical admission/state/path checks |
| runner-06 — Ignored lease deadlines | Mitigates at the local-only boundary | Addresses through grant, handle and deadline enforcement | Retain tactical admission/state/path checks |

Both options leave host credential protection, process isolation and truthful provider-result reporting to other boundaries. Unrelated webhook and browser-session findings still require their local fixes.

## Migration And Rollout

We can specify and test canonical bytes before wiring production transport. Next we can exercise key provisioning and uncertain claim replies in a disposable environment. Only then should we introduce the consumed-handle adapter API and separately bounded event path. Remote execution stays disabled until the sandbox proposal's supported profile also passes.

We preserve used-grant tombstones across upgrades and rollback for at least the maximum relevant grant lifetime. We stop issuance before incompatible rollout changes and expose a clear unavailable state rather than weakening policy.

## Validation Plan

We should use shared Rust/TypeScript vectors for every signed field, canonical representation and rejected version. We should replay captured test claims across restarts, lost replies, clocks at deadline boundaries and key rotations. Any second authorized execution, unsigned field change or unsupported downgrade is a release blocker.

For resources, we should compare bounded shared and partitioned event implementations under representative active-run counts, large valid batches and many idle runs. Measure retained heap, CPU and pairing/claim latency percentiles. We must agree budgets before enablement; the current source offers no measured threshold to quote.

## Implementation Work Packages

We can prepare a grant/claim specification and conformance fixtures, implement authenticated pairing and durable claim semantics, migrate adapters to consumed handles, and validate bounded event ownership. These are proposed packages, not selected implementation work. Each package must retain the previous tactical protections until its acceptance tests pass.

## Open Questions

We need to choose how platform verifier keys are provisioned and revoked, what offline behavior is permitted after a confirmed claim, and which clock-skew rule can be enforced without extending authority. We also need workload budgets for event retention and an explicit capability contract for unsupported clients. None of these unknowns justifies accepting an unverified grant.
