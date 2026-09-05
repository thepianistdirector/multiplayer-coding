# Security work deferred

## Deferred poll follow-up — 2026-09-04

A UI critic reported that ballot controls may disagree with the current member state if a role or membership changes after voting opens. This was excluded from the active product review; root did not reproduce it, and no related control change or test was performed. Inspect that feedback path only after Lucas resumes this category of work. The current poll evidence covers unchanged actors.

On 2026-09-04 Lucas directed: “all the things that are about security leave them in a .md future things to do or to check but do not do anything about security.” Security investigation, audits, tests, and remediation are paused. Existing controls and completed changes remain intact. This document records already-known items; it does not accept the risks or establish release readiness.

Mutable execution status remains in `.planning/STATE.md`. These items are future work only, to resume when Lucas requests it.

## Frozen Edge and Rust candidate

The unintegrated candidate is preserved under `/var/folders/jd/z5w1xcgd2w784phsvr42qw5w0000gn/T/tanduna-gauntlet-mh0t464e/lease-builder`; the independent review snapshot is `lease-critic` beside it. The original recovered patches remain in `.codex/handoff/tanduna-2026-09-04/`. No further security work or integration of this candidate is scheduled.

- **Reproduced by the independent critic, HIGH:** Edge `claimLease` accepted a delivery after its signed-lease signature was replaced and its signed-manifest task revision was substituted. The critic observed HTTP 200, claimed state, and the substituted revision persisted. Future work: verify both signed envelopes and their immutable bindings at claim and retry, then reproduce the rejection path. Root has not independently rerun the probe.
- **Evidence incomplete:** the saved Edge fixture traversed Rust Engine claim acceptance, persistence, and replay checks, but not the complete execute path. Its fixed expiry prevents a present-time execution proof. Future work: an appropriate deterministic-clock fixture path and restart/repeated-execution evidence. Successful unit counts do not close this gap.
- **Source-inspected concern, unverified on Windows:** `load_or_init` checks whether `state.json` exists before calling the backup recovery inside `PersistedState::load`. A crash between Windows replacement renames could leave only the backup and cause initialization instead of recovery. Future work: reproduce crash recovery and preservation of prior execution history on Windows.
- **Source-inspected concern, not reproduced:** a reused run ID may overwrite an existing run manifest before state persistence; failure cleanup may then remove that manifest. Future work: test collision and failed-save recovery without losing previous run evidence.
- **Not tested:** Rust clippy was unavailable on this host; Windows crash durability and parent-directory persistence were not established.

## Existing application and execution boundaries

These are inherited source observations, not new security review results:

- Governance database policies and application checks have different breadth. Future work should assess proposal updates, ballot eligibility, option validity, and poll snapshot enforcement together.
- `applyPlan` remains exposed through `AppContract`; an owner can grant a paid plan without a provider billing event. Future billing work must distinguish ordinary commercial behavior from proof of entitlement enforcement.
- Server, Edge, and Rust currently have different manifest/token-digest paths. Pledge verification, gateway identity retention, pinning, revocation, replay, and restart behavior require future end-to-end security acceptance before unattended execution can be claimed dependable.
- Historical Wave 2 authentication, tenancy, RLS, and shared-role identity concerns remain in the existing review documents. Their old status has not been re-audited during this pause.
- The unchanged development CSP blocks Next's eval-based development bundle. Production builds render locally without a CSP change. Any development-policy change is deferred.

Security acceptance for hosted runners, credentials, external provider connections, payments, and release remains unverified. Product functionality and local UI work can continue without describing these boundaries as verified.
