# Security Hardening Review: Tanduna runner boundaries

We can preserve the current local simulation experience while designing the authority and isolation required for real online execution. I recommend two compatible structural changes, with explicit disablement retained until both are verified. These proposals do not claim that remote execution, a sandbox, or any deployment is ready.

## Evidence Basis

We used the current unsealed scan draft at revision `23cee784fcc69a0debbf17b33288f02f334423e8`, its partial coverage, the preserved audit source, and a separately frozen tactical runner patch. The refreshed draft contains 14 findings; runner library findings are calibrated low because shipped entry points simulate and no remote Rust ingestion path was established.

I inspected the relevant claim, signature, adapter, policy and edge authority code. Independent tests of the frozen tactical patch passed: 21 core and 3 adapter tests, 3 additional Rust bypass tests, and 3 TypeScript tests including a new pre-invocation substitution check. This supports the local-only mitigation review, not a benchmark or proof of the proposed designs. The [evidence context](context.md) distinguishes canonical source from the tactical candidate.

## Constraints

We retain GitHub's source-control authority, one canonical edge/Rust protocol, local provider authentication, immutable accepted work, and single-use expiring leases. Hosted systems must not receive personal provider credentials or host filesystem authority. We assume balanced engineering priorities; no measured latency, memory or availability budgets were supplied. New runtime dependencies and broad implementation remain unselected.

## Opportunity Portfolio

| Opportunity | Evidence | Options | Recommendation | Proposal |
| --- | --- | --- | --- | --- |
| Authenticated execution grant | Plaintext pairing; shared event exhaustion; signer, lease, path, substitution, replay and deadline library findings | Option 1: local gates and bounded events. Option 2: canonical grant and consumed handle. | Option 2 before online execution; retain Option 1 meanwhile | [Runner authority](proposals/runner-authority.md) |
| Enforced local execution | Unenforced real-adapter sandbox and dispersed process lifetime controls | Option 1: no real process. Option 2: local execution broker. | Option 2 only after a supported profile and provider boundary are demonstrated | [Runner sandbox](proposals/runner-sandbox.md) |

## Recommendation Summary

We should not wire remote delivery into the legacy Rust envelope and assume TLS completes authorization. We need independently provisioned signer authority, a grant that binds every execution-relevant field, durable claim semantics, and a consumed immutable handle. Bounded event retention remains necessary even with correct authentication.

We also should not re-enable the old subprocess path merely because it accepts a policy object. A local broker must own enforcement, descendants, output and the remaining deadline. Provider authentication is a gating design question: if we cannot keep reusable credentials outside untrusted tools, real execution should stay disabled.

The tactical runner patch deliberately takes a smaller step. It permits only the exact locally issued simulation delivery and removes real subprocess execution. We retain that posture throughout migration. Webhook, session recovery, login CSRF, storage and simulation-authority findings still need their separate focused fixes; these proposals do not replace them.

## Next Decisions

We can select the canonical grant and broker as target designs without authorizing runtime enablement. Before implementation selection, we need a verifier-key provisioning/rotation approach, one supported OS/runtime isolation profile, a viable local provider-authentication boundary, and agreed resource budgets. If those commitments are premature, retaining the two baseline options is a valid decision.

No implementation directory is produced because neither structural option has been selected for implementation. The proposal work packages and acceptance criteria are available for that decision.
