# Auditor 17 — Security

**Area:** Security  
**Overall:** Partly implemented. Application-level visibility and lease replay checks exist, but Postgres RLS is a stub, the edge gateway can skip device auth, billing webhooks are replayable, and the host persists plaintext passwords. SEC-01 and SEC-02 are not met.

Read-only audit. No exploit steps.

Authoritative claims: master prompt §22 / §13.4 / Scenario G, `docs/security/*`. Runtime system of record is **not** Postgres. Hosted app is in-memory / `.data/app.json`. No Supabase client and no service-role usage in application code.

SEC-01 and SEC-02 still Pending. Threat-model dispositions say “Mitigate,” but many mitigations are documentation only.

## Control matrix (section 22)

### 22.2 Hosted application

| Control | Status | Evidence |
| --- | --- | --- |
| Strict RLS on every tenant-bearing public table | PARTIAL | RLS on 5 of 13 tables; 1 SELECT policy. No RLS on profiles (includes `is_platform_admin`), orgs, slots, runners, leases, grants, credits |
| RLS helper functions (13.4) | PARTIAL | Only `is_project_member`. No REVOKE PUBLIC execute |
| Automated RLS matrix + private non-enumeration | PARTIAL | TS predicate + file-store hide. No Postgres role-matrix tests |
| Capability authorization on mutations | PARTIAL | `requireCap` used widely. Gaps: `applyPlan`, `creditTreasury`, `createJam`, unverified pledge signature, unscoped channel read |
| CSP with nonces | MISSING | No `headers()` in next.config |
| Safe markdown rendering | MISSING | No sanitizer. Chat renders raw text |
| Secure cookies | PARTIAL | httpOnly + sameSite lax. Missing secure, prefix, rotation. Token plaintext in JSON DB |
| CSRF / origin validation | PARTIAL / MISSING | Sign-in POST has no origin check. Edge CORS `*` |
| Webhook HMAC | PARTIAL | GitHub verify-and-drop. Billing HMAC applied then grants pushed |
| Idempotency and replay windows | MISSING (webhooks) | Billing replay injects entitlements. GitHub deliveryId invented from body |
| Rate limits (hosted) | MISSING | Pairing only on edge |
| Secure headers | MISSING | No CSP, frame-ancestors, nosniff, referrer, permissions-policy, HSTS |
| Server-only secrets / env validation | PARTIAL | `assertProductionConfig` unused. Dev defaults embed secrets |
| Audit logs | PARTIAL | 5 actions only. Audit page does not render events |
| Secret redaction | PARTIAL | Key-name redaction. `persistDatabase` writes entire DB including `passwordHash` and session tokens |
| Dependency and secret scanning | MISSING | CI is unit/integration/web build + cargo continue-on-error |
| Backup/restore docs | IMPLEMENTED (docs only) | No restore-drill; RLS-after-restore cannot pass |

### 22.3 Runner

| Control | Status |
| --- | --- |
| Local kill switch | IMPLEMENTED |
| Exact manifest verification | IMPLEMENTED (Rust/edge) / PARTIAL (TS host string equality; host does not platform-sign) |
| Platform signature verification | PARTIAL — default key is RFC8032 mock seed |
| Runner policy + sandbox deny deploy/auto-merge | IMPLEMENTED |
| Task hash validation | IMPLEMENTED |
| Hard wall-clock timeout | IMPLEMENTED |
| Process-tree termination | PARTIAL — `kill_on_drop` on Codex child only |
| Workspace isolation | PARTIAL — lexical/policy, not container |
| Network deny-by-default | IMPLEMENTED (Rust conservative) |
| Secret pattern redaction | PARTIAL — prefixes + forbidden keys |
| Update signature scaffolding | MISSING — no `runner-min-version` route |
| Private key in OS keychain | MISSING — file `runner.ed25519` |
| Pairing codes hashed, single-use, short-lived | IMPLEMENTED (edge) |

### 22.5 Privacy

App-level search hide and page 404s implemented. Profile lists public owned projects only. No per-project OG. Distinct `PRIVATE_PROJECT` code. No analytics implementation (vacuous). No autocomplete API (vacuous).

### 22.6 Audit

5 events. No append-only SQL table. No hash chain. `AUDIT_HASH_KEY` unused.

### SEC-01 / SEC-02 / Scenario G

| ID | Status |
| --- | --- |
| SEC-01 | PARTIAL — not met |
| SEC-02 | PARTIAL — HMAC exists; idempotency, rate limits, CSP, sanitize missing |
| Scenario G | PARTIAL — private hide + forged GH + lease replay + revoked runner. Missing attachment quarantine and SQL RLS |

### Local-first credential isolation

PARTIAL. Outbound denylist and Codex env strip exist. Host stores plaintext demo passwords (`local:${password}`) and session tokens in `.data/app.json`. Invite tokens plaintext. Edge can return raw lease tokens. Encrypted lease-secret type exists; always `[]`.

## Dangerous gaps (P0)

1. Tenant isolation is not in the database. If `0001_init.sql` is applied with default grants, several tables have no RLS.
2. Host credential store is reversible (`hashPassword` prefixes the password).
3. Edge device authentication is optional; heartbeat can return raw lease tokens; `POST /v1/leases` unauthenticated; CORS `*`.
4. Billing webhook replay injects entitlements.
5. GitHub webhook is verify-and-drop.
6. `applyPlan`, `creditTreasury`, `createJam` unguarded.
7. Channel read is not project-scoped (IDOR).
8. Pledge/lease crypto is split (sha256(token) vs sha256("lease:"+token)); host never verifies Ed25519; mock signing seed.
9. No anti-abuse on authentication.
10. XSS/CSP/attachment/SSRF controls required by SEC-02 are absent.

## Docs vs threat-model drift

`threat-model.md` states controls as requirements. Code contradicts T-01/T-02 (RLS), T-07/T-14 (idempotency), T-05 (credentials), T-09 (CSP/markdown), T-11 (attachments), T-13 (every mutation), T-15 (signed update), T-16 (redaction / full DB dump). Webhook paths and runner HTTP paths in docs do not match code. Private schema is empty. Keychain is a file. No Drizzle.

## Gaps for plan

1. SEC-01 / 13.4: RLS on every tenant table; helpers; SQL role-matrix including private non-enumeration and billing-admin ≠ chat. Do not connect a Supabase anon key until this is done.
2. Stop file-DB secrets: real KDF; session hashes only; never persist invite/lease plaintext; `assertProductionConfig` at boot.
3. Edge auth fail-closed; never return raw lease tokens after issue; drop CORS `*`.
4. SEC-02 webhooks: persist delivery IDs; verify before parse; idempotent no-op on replay; stale timestamps.
5. SEC-02 browser: CSP nonces; secure headers; Secure cookies; markdown + diff sanitizer.
6. Anti-abuse rate limits on sign-in, create, invite, message, vote, pair.
7. Capability completeness + integration test billing-admin cannot read private chat.
8. Unify pledge/lease crypto; verify Ed25519; non-mock platform key.
9. Audit 22.6: append-only schema, hash chain, full event set, `audit.view`.
10. T-11/T-10/T-15: attachment quarantine; preview URL allowlist; min-version + update signature; process-group kill; keychain; stale-run reconciler.
11. CI: secret scan + dependency review; rust hard-fail; Scenario G attachment + SQL RLS jobs.
12. Doc honesty: change threat-model dispositions from Mitigate to Open until proven; fix path drift.
