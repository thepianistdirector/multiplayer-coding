# Hardening evidence context

Analysis ID: hardening_final
Scan ID: a6d3a51b-18e8-406d-80f3-b67525ac97ed
Target revision: 23cee784fcc69a0debbf17b33288f02f334423e8
Authoritative target snapshot: codex-security-snapshot/v1:sha256:2113898b989794bc5d17751eebed23e93a61c71f91794adb6aea8737150ce39e
Canonical source state: unsealed, incomplete scan; refreshed draft has 14 findings and partial coverage.
Source audit copy: /home/codex/tanduna-work/security-audit-20260906
Frozen tactical review input: /tmp/tanduna-security-runner-review.patch
Independent tactical clone: /home/codex/tanduna-work/security-runner-review-20260906
Review evidence: /tmp/tanduna-security-runner-review-result.md
Source drift: unknown at whole-dirty-tree level; authoritative snapshot identity came from get_codex_security_scan_context. Relevant original runner source was inspected in the preserved audit copy. Tactical candidate was reviewed only from the frozen patch, never from moving root source. No sealed integrity claim is made.

## Evidence registry

- Canonical scan-manifest.json: target, threat model, scope and state; read-only.
- Canonical findings.json: refreshed 14-finding draft; read-only. base-3 is plaintext pairing, base-4 is shared event exhaustion. runner-01 through runner-06 cover signer, unsigned lease, ID traversal, execution substitution, reentry and deadline authority. runner-07 covers unenforced real-adapter sandbox.
- Canonical coverage.json: partial coverage and earlier deferred source observations; read-only. Fresh finding classification takes precedence over stale deferred labels.
- authority-source: original Rust claim/execute and Signed verification; crates/runner-core/src/engine.rs:252-370 and crates/runner-protocol/src/crypto.rs:106-119.
- edge-authority-source: apps/edge/src/auth.ts:99-184 and apps/edge/src/leases.ts.
- ambient-execution: crates/codex-adapter/src/lib.rs:203-221 in original audit source.
- policy-data: crates/sandbox/src/lib.rs:73-106.
- deadline-data: original crates/runner-core/src/engine.rs:339-370.
- Tactical patch experiment: 21 core + 3 adapter tests; 3 independent Rust tests; 2 original TypeScript tests + 1 independent mismatch test pass. No process/provider/network or sandbox performance measurements were performed.

No canonical evidence or source was changed by hardening. Proposal claims are future design choices; tactical tests do not validate those designs.
