# Security Hardening Proposal: Enforced local runner execution

## Decision

We should keep real execution unavailable until a local component can enforce the accepted policy on the process that performs the work. I recommend a broker boundary that owns process creation, workspace authority, network access, resource limits and cleanup. A policy object passed beside an ordinary child process cannot establish those properties.

## Executive Recommendation

The choices are **Option 1: Keep real execution disabled**, and **Option 2: Add a fail-closed local execution broker**. Option 1 is the current tactical destination and remains appropriate while platform support and provider authentication are unresolved. Option 2 is a proposed enabling architecture, conditional on the canonical authenticated grant described in the [runner authority proposal](runner-authority.md).

We can preserve local simulation and policy unit tests while building the broker. We should treat those tests as useful design checks, not evidence that task tools cannot read host credentials or reach the network.

## Evidence

I inspected the original Rust adapter subprocess path and the policy construction around it, then independently tested the frozen patch's real-mode rejection. The original code removes three named environment variables but otherwise starts an ordinary process in a supplied workspace. I found no OS enforcement boundary applied by that path.

| Evidence | Source | What it establishes |
| --- | --- | --- |
| ambient-execution | Ordinary Codex subprocess, `crates/codex-adapter/src/lib.rs:203-221` | The original process inherits ambient environment and host authority without applying the sandbox policy. |
| policy-data | Policy checks, `crates/sandbox/src/lib.rs:73-106` | Policy construction and path validation are library operations, not demonstrated process isolation. |
| deadline-data | Execution timeout, `crates/runner-core/src/engine.rs:339-370` | A pre-start check and fresh adapter timeout do not establish one remaining budget across every phase. |

The refreshed canonical draft records **runner-07 — Unenforced real-adapter sandbox** as a low-severity library finding. It does not establish a shipped remote compromise path.

These are observed source properties; the inference is that enforcement needs a single owner at process creation. The original CLI and desktop entry points expose simulation, and no deployed remote path into this subprocess was established. We should therefore describe the original weakness as a library boundary and integration hazard, not claim demonstrated remote compromise of a user's device.

The independently reviewed tactical patch removes the real subprocess implementation and rejects non-simulation engine execution. That removes the current sink. It does not make the policy data enforceable, which is why future enablement needs a distinct design decision.

## Current Design And Failure Mode

The runner constructs a workspace and a SandboxPolicy, validates selected paths, then hands a request to the adapter. In the original implementation the adapter owns an ordinary process spawn. We can see how that split invites drift: a new adapter may accept the policy as descriptive data while still inheriting the host's environment, filesystem access and network.

The timeout is similarly dispersed. Setup happens before the adapter timeout, and the timeout receives the full manifest budget after work has already been admitted. The now-disabled real path drains process output as another part of that lifecycle. We should give one component ownership of the remaining deadline and descendants rather than expecting each phase to remember the original limit.

## Desired Invariants

- Every real tool process and descendant receives only the accepted workspace, network and environment authority.
- Unsupported policy or platform enforcement fails before process creation.
- Untrusted task tools cannot read provider credentials, runner signing keys, browser stores or unrelated home files.
- Provider authentication remains local and does not cross the hosted protocol.
- One remaining monotonic deadline bounds setup, execution, output drain, cleanup and result publication.
- Output, process counts, descriptors and temporary storage are bounded, and unsupported or interrupted work cannot be reported as a successful provider result.

## Constraints And Non-Goals

We retain the personal/local runner product model and GitHub's authority over commits, checks and pull requests. We do not upload local credentials, turn a signed task into unlimited host permission, or assume that an installed container runtime proves an acceptable sandbox.

This proposal does not choose a new runtime dependency or claim one sandbox implementation works on every desktop OS. We must select and validate supported profiles explicitly. No performance or memory budget was supplied. We also have not established how the official provider client can authenticate through a sufficiently narrow local interface; that feasibility question is a gate to real execution.

## Before Architecture

The diagram separates the library policy checks from actual process authority. The dashed connection shows the missing enforcement relationship.

```mermaid
flowchart LR
  Core["Rust runner core"] --> Policy["Sandbox policy data"]
  Core --> Adapter["Codex adapter"]
  Adapter -->|"Ambient subprocess"| Process["Codex process"]
  Process --> Host["Host filesystem and environment"]
  Process --> Network["Network"]
  Policy -. "Checks not OS enforcement" .- Process
```

Changing the workspace directory or removing a few environment variables does not create an OS boundary. We need to constrain what the process can access even when task content intentionally asks it to exceed the accepted scope.

## Options

### Option 1: Keep real execution disabled

We can leave the adapter's real path as an explicit error and allow only local simulation. This is the strongest immediate reduction of the identified subprocess risk because there is no real child process to escape. It also keeps the development loop simple: local state transitions, lease binding and result shapes remain testable.

The tradeoff is visible product capability. We cannot describe a detected binary or a simulated draft-PR result as real coding execution. We should make unavailable status explicit in capability reports and propagate the adapter error instead of silently converting a failed real request into success. A caller can intentionally choose simulation, but that is a different result class.

We pay no new isolation startup or broker memory cost. We also gain no information about how a real workload behaves under policy. If the goal is to repair the library boundary while online execution remains deferred, this is a reasonable stopping point rather than an incomplete sandbox implementation.

```mermaid
flowchart LR
  Core["Rust runner core"] --> Policy["Sandbox policy data"]
  Core --> Adapter["Codex adapter"]
  Adapter -->|"Real request rejected"| Stop["No subprocess"]
  Adapter --> Sim["Local simulation events"]
  Host["Host filesystem and environment"]
  Network["Network"]
```

| Change | Before | After | Security consequence | Cost |
| --- | --- | --- | --- | --- |
| Real adapter | Ordinary process spawn | Explicit unavailable error | Current subprocess sink is removed | No real coding execution |
| Simulation | Development path | Explicit local result class | No implied provider confirmation | UI/API distinction required |
| Policy | Descriptive checks | Still descriptive | No false enforcement claim | Future broker remains necessary |

We can introduce this option with direct adapter tests that configure a sentinel executable and prove it never starts. The safe rollback for any later broker problem is to return here. We should not restore the ambient subprocess merely to keep a feature available.

### Option 2: Add a fail-closed local execution broker

We can move all real process creation into a local broker that receives the consumed immutable execution handle from the authority design. The broker would translate a supported policy into OS-enforced filesystem, process and network restrictions, create a dedicated worktree, and refuse unsupported combinations before starting tools. Adapters would request operations through that boundary instead of spawning arbitrary children themselves.

We should keep provider authentication outside the untrusted tool authority. A trusted local provider component may use the user's official login, but task tools must not receive its home directory, environment or reusable secrets. The permitted interface should expose the narrow provider operation needed for the accepted work. If the provider integration cannot support that separation, we should not quietly mount the entire authenticated home into the tool sandbox; that would invalidate a central invariant of this option.

This broker is an explicit trusted component, not a magic security layer. It needs a small, auditable request schema and ownership of all descendants, egress and output. We can start with a deny-network profile and add named network capabilities only after enforcement tests. Denied writes need to hold for aliases, symlinks and descendants, not just the initial command string. An allowed build command can execute project-controlled scripts, so command-name allowlists are not a substitute for resource isolation.

The broker should derive a remaining deadline at admission and preserve it through setup and process execution. It must concurrently drain bounded output, terminate the whole process tree on cancellation or timeout, and clean up without claiming completion. We should distinguish a tool's assertion that tests passed from authoritative check results and distinguish local artifacts from a GitHub-confirmed write.

The material engineering cost is platform support. We would own an enforcement profile and adversarial integration suite for each enabled OS/runtime. Startup and IPC add latency, and process accounting plus output buffers add memory. Those costs are likely acceptable only if ordinary compile/test work remains within a dedicated workspace without excessive broker round trips. We have not measured them, so the initial implementation should include resource measurements before committing to a broad support promise.

```mermaid
flowchart LR
  Core["Rust runner core"] -->|"Consumed grant and policy"| Broker["Local execution broker"]
  Broker -->|"OS-enforced workspace and process limits"| Process["Untrusted tools"]
  Process --> Workspace["Dedicated worktree"]
  Process -->|"Deny or policy allowlist"| Proxy["Local egress enforcement"]
  Proxy --> Network["Approved destinations"]
  Provider["Local provider authentication"] -->|"Narrow provider operation"| Broker
  Broker -->|"Bounded sanitized events"| Core
  Host["Other host files and credentials"] -. "Denied to tools" .- Process
```

| Change | Before | After | Security consequence | Cost |
| --- | --- | --- | --- | --- |
| Process ownership | Adapter spawns directly | Broker-only launch | Enforcement cannot be omitted by an adapter | API and platform implementation |
| Credentials | Ambient host inheritance | Separate local provider authority | Tools cannot read reusable credentials | Provider integration feasibility |
| Files/network | Advisory policy | Tested OS and egress enforcement | Task behavior is constrained by resources | Profile support and diagnostics |
| Lifetime | Phase-specific checks | Remaining deadline and process-tree owner | Setup/output/descendants cannot escape budget | Cancellation and cleanup complexity |

We can introduce one supported deny-network profile while real execution remains gated, then test attacks and ordinary workloads in a disposable local environment. After that profile passes, we can enable it for explicit users and record capability truth. Unsupported platforms stay on Option 1. Rollback should stop new launches, terminate bounded active process trees and preserve reviewable artifacts; it should never switch to unrestricted execution.

We considered recommending a universal container or VM wrapper immediately. That would hide a real decision: which platform, credential boundary, filesystem sharing and process lifecycle are actually enforced. Such a runtime may become an implementation of the broker, especially for Project Runners, but we should choose it through the same profile evidence rather than assuming the wrapper itself supplies the required guarantees.

## Comparison

The table highlights mechanisms, not measured scores. The structured analysis records confidence and validation plans for each dimension.

| Dimension | Option 1: no process | Option 2: local broker |
| --- | --- | --- |
| Security | Removes the current real-process sink | Constrains permitted real work; broker/OS become trusted |
| Performance | Simulation only; no real-work baseline | Startup, IPC and egress costs; measure cold/warm builds |
| Memory | No child process or real output buffer | Explicit per-run process/output accounting |
| Reliability | Deterministic unavailable result | Bounded descendants and cleanup, with broker-crash cases |
| Operations | Small support surface | Per-platform capability and denial diagnostics |
| Migration | Keep local fixtures | Adapter API, provider integration and OS profile work |
| Ergonomics | Simple but cannot test real provider work | Central enforcement API; explicit unsupported policies |
| Rollback | Stay disabled | Stop launches and return to simulation-only |

We should choose Option 1 whenever provider authentication or OS containment cannot yet satisfy the invariants. Option 2 becomes worthwhile when the product needs real local coding and we can prove a supported profile end to end. Better benchmark numbers do not compensate for credential exposure or a process that survives its deadline.

## Recommendation

I recommend the local broker as the enabling design, but I would keep the shipping behavior on Option 1 until the canonical grant and one supported isolation profile pass. We should reconsider the proposed provider split if an inspected official integration requires a different secure boundary; we should not weaken the invariant simply to reuse the old spawn call.

## Evidence Coverage And Residual Risk

| Evidence | Option 1 | Option 2 | Tactical protection |
| --- | --- | --- | --- |
| runner-07 — Unenforced real-adapter sandbox | Addresses by removing the sink | Addresses through enforced broker launch | Keep no-process gate until profile validation |
| ambient-execution — Ordinary subprocess | Addresses by removing the sink | Addresses through broker-only enforced launch | Keep no-process gate until profile validation |
| policy-data — Advisory policy | Mitigates by refusing real work | Addresses by translating policy into enforcement | Do not advertise untested modes |
| deadline-data — Dispersed lifetime checks | Mitigates because no real process runs | Addresses through one remaining deadline | Keep real execution disabled meanwhile |

A legitimately authorized task can still misuse resources that policy permits. Broker/OS bugs remain part of the trusted computing base. Neither option fixes unrelated webhook, browser-session or storage findings, and neither should claim that a proposal itself has remediated a vulnerability.

## Migration And Rollout

We should first define the supported policy matrix, credential separation and result semantics. We can then build broker-only launch in a disposable environment, migrate adapters to consumed handles, and validate one host profile before enabling it. Additional platforms require their own evidence.

We should retain the direct no-spawn regression even after adding the broker: bypassing the broker must continue to fail. Emergency disablement should be testable without a code rollback, while its use never permits existing children to escape resource limits.

## Validation Plan

We should test arbitrary task scripts attempting home reads, credential/environment access, symlink escapes, writes outside the worktree, child-process escape, denied egress, redirects, output floods and process storms. Timeout, cancellation, broker crash and setup failure must terminate descendants and leave an explicit non-success result. Every unsupported profile must prove zero process creation.

We should measure cold-start time, warm build/test time, peak RSS, descriptors, child count, output-buffer size and cleanup duration for representative tasks. We need agreed resource thresholds before enablement. Any forbidden access, surviving descendant or fabricated provider success is a blocker regardless of performance.

## Implementation Work Packages

We can prepare the profile/provider design, implement broker-only process creation and lifecycle ownership, add adversarial per-platform integration tests, then stage capability enablement. These packages describe the proposed work and acceptance boundaries; no runtime dependency or broad migration has been selected or installed.

## Open Questions

We need a supported provider-authentication interface that keeps reusable credentials outside task tools, a first supported OS/runtime profile, and agreed resource budgets. We also need to decide how local artifacts survive cancellation without becoming an automatic retry authorization. Until those answers are source- and runtime-backed, real execution should remain unavailable.
