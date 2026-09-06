# Codex Security audit — 6 September 2026

This standard single-pass audit identified 14 findings: one high, four medium and nine low. The low findings include conditional public-library boundaries; they are not demonstrated hosted compromises. The scan reviewed 172 distinct source/test files across the main trust boundaries. Coverage is partial, and this report makes no exhaustive or production-security claim.

Source: `23cee784fcc69a0debbf17b33288f02f334423e8`, branch `codex/tanduna-remote-20260905`, plus the protected working-tree UI snapshot. The security PR starts from that commit and excludes the unrelated dirty UI work. Codex Security scan: `a6d3a51b-18e8-406d-80f3-b67525ac97ed`.

## Findings and corrections

| Finding | Severity | Correction |
| --- | --- | --- |
| base-1 — Hosted webhook endpoints authenticate with publicly known mock secrets | high | Removed default webhook secrets; missing, blank and known development keys disable ingress before body processing. Explicit independent secrets configure each verifier. |
| base-2 — Password recovery leaves previously issued Tanduna sessions valid | medium | Trusted successful password recovery revokes all prior local session and refresh families. Migration0045 adds actor-bound invalidation and a database-clock fence against already-decided issuance; replacement is atomic. |
| base-3 — Runner pairing sends the one-time pairing credential over unrestricted plaintext HTTP | medium | Plaintext CLI pairing accepts parsed loopback IP literals only and refuses non-2xx gateway responses before local pairing completes. |
| base-4 — One runner can exhaust the shared gateway through unbounded retained events | medium | Gateway event ingestion bounds actual streamed bytes, batch shape/depth, per-event size and cumulative per-run/global storage. Validation is atomic and duplicate retries work at capacity. |
| runner-01 — Runner accepts manifests signed by an attacker-selected key | low | Rust claims accept only the exact simulation delivery generated locally by that engine. Arbitrary external signatures cannot authorize work. |
| runner-02 — Unsigned lease fields allow new execution authority to be manufactured from a valid manifest | low | The same exact-delivery check binds every lease field and token to the local issuer; remote unsigned lease input is refused. |
| runner-03 — Unvalidated run IDs escape the runner directory before sandbox validation | low | Run IDs must contain only ASCII letters, digits, hyphens and underscores before filesystem use. |
| runner-04 — Execution uses an unverified replacement manifest after claiming a lease | low | Execution requires the exact claimed local delivery. TypeScript adapters independently recompute the manifest digest before claim/detection/invocation. |
| runner-05 — Execution can restart a completed or cancelled run without another lease claim | low | Execution requires an active, unpaused, unrevoked, not-yet-executed claimed run; terminal and cancelled runs cannot restart. |
| runner-06 — Rust lease claims ignore claim and execution deadlines | low | Local deliveries enforce their claim deadline and expiration at claim/start. Real remote execution remains unavailable. |
| runner-07 — Real Codex execution does not enforce the accepted sandbox policy | low | The Rust adapter refuses real process execution until accepted sandbox policy can be enforced. Simulated execution remains available. |
| web-login-csrf — Unbound authentication callback permits login CSRF and silent account replacement | medium | Every callback first previews the server-verified account without creating a session. The person explicitly confirms that account before sign-in or recovery password entry. |
| storage-path-containment — Local object keys can escape the configured storage directory | low | Shared object-key validation blocks traversal and metadata collisions; local reads/writes reject existing symlinks and use O_NOFOLLOW for leaves. |
| simulation-lease-authority — Simulation mutations borrow ambient lease authority | low | Removed tokenless web simulation and the process-global PG lease token cache. File/PG runner mutations require explicit lease authority. |

## Evidence

- AUTOMATED PASS: workspace TypeScript checks,18 packages; web production build.
- AUTOMATED PASS:26 focused web callback/webhook tests;10 storage tests;83 edge tests; TypeScript runner adapter tests; Rust workspace tests, including actual CLI rejection and offline simulation.
- AUTOMATED PASS:28 integrated PostgreSQL recovery/session/clock/execution tests on a new disposable database. Independent reviewer additionally reproduced21 PostgreSQL tests on a different fresh database.
- RUNTIME VERIFIED: production-built web app with a local provider fixture. Opening an attacker-account callback preserves the existing cookie until explicit keyboard confirmation. Recovery requires account confirmation; desktop1280×900 and mobile390×844 render without overflow; disabled billing webhook returns503. No page errors.
- Independent frozen-source bypass reviews covered callback/session recovery, webhook trust, storage, simulation authority and Rust execution. The minor known-secret whitespace guard gap found during review was corrected and rechecked.

## Limits and operational effects

- No merge, deployment, production database migration, live provider password change, paid execution or production exploit was performed.
- Password recovery invalidates Tanduna cookies and refresh tokens. It does not claim global Supabase bearer-token revocation. The SQL fence rejects already-decided local issuance; it is not a provider-token generation fence.
- Rust remote leases and real Codex execution now fail closed. Local simulation remains usable. Re-enabling remote work requires one authenticated edge/Rust protocol and an enforced sandbox, including lifetime enforcement through the entire running process; see the hardening portfolio.
- Remote HTTPS CLI pairing is still unavailable. Plain HTTP works only through loopback IPs. The CLI still needs the product transport integration for a successful authenticated gateway pairing.
- Event rejection uses413 when a budget is reached. The runner must retain unacknowledged events. No live events are silently evicted. Retention remains in memory, with finite capacity and no durable archival/reclamation implementation.
- Object-store root and ancestor directories remain trusted host configuration. Existing child symlinks are refused; concurrent hostile local directory replacement is outside this adapter’s supported boundary.
- Migration0045 is additive and was tested on fresh local databases. It intentionally skips0041–0044 reserved by other in-progress tasks. Apply it using the repository migration process before the new recovery code. Roll back application behavior only with explicit acceptance that old-cookie revocation is then absent; do not delete revoked-session evidence.

## Existing check failures

Broader checks are not fully green. The pre-existing file-server scenario D expects a fourth free project to fail despite current beta-free behavior. The RLS matrix reports five failures (18pass), including historical force-RLS and task-visibility expectations. Workspace lint reports the existing escape in `apps/web/tests/conversation-return.test.ts:47`; formatting reports six existing files. Strict Rust clippy reports the existing redundant `Ok(...?)` in runner-core pairing. These are disclosed rather than suppressed; no acceptance condition was weakened.

## Scan artifacts

The sealed coverage artifact retains two early candidate aliases: `default-mock-webhooks` is the same issue validated as `base-1`, and `EDGE-01` is the same issue validated as `base-4`. Both are corrected in this PR; their original pending wording is retained in the immutable scan history and does not represent two additional unfixed findings.

The adjacent `findings.json`, `coverage.json`, `scan-manifest.json` and `report.md` are the completed Codex Security artifacts. `hardening/` contains a derived architectural proposal, not additional implemented functionality.
