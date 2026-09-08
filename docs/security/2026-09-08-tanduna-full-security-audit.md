# Tanduna full security audit — 8 September 2026

## Executive result

This assessment did not validate an unresolved Critical or High vulnerability in the reviewed source or in the bounded production probes. It validated eight Medium and twelve Low findings. The remediation branch fixes two Medium findings, fully fixes five Low findings, and narrows one Medium billing finding. Six Medium and seven Low findings or release controls remain unresolved.

**Merge status: BLOCKED.** Passing local tests and the absence of a validated Critical or High issue do not make this candidate merge-ready. The provider, database-role, billing reconciliation, CI supply-chain, repository branch authority, Edge durability, desktop, and operational prerequisites in the merge checklist must be completed or explicitly accepted by Lucas before merge. No production deploy, provider mutation, production database mutation, real runner execution, purchase, email, or merge was performed.

The review was performed as twelve sequential Daybreak Blue self-review passes. These are repeated reviews by the same security model, not independent-model review. Previously interrupted reviewer output was discarded and was not used as evidence.

| Severity | Validated | Fixed | Partially fixed | Unresolved |
| --- | ---: | ---: | ---: | ---: |
| Critical | 0 | 0 | 0 | 0 |
| High | 0 | 0 | 0 | 0 |
| Medium | 8 | 2 | 1 | 5 |
| Low | 12 | 5 | 0 | 7 |

## Source revision, scope, and environment

- Frozen discovery baseline: `1cca5c8e65168d7bdcd6ad299238a8c620625225`.
- Current-main remediation base: `416cc4e12d411fe654ab6cc383b389b63ac9c6e2`.
- Remediated executable-source revision: `1a7a7735c92724f807a87ec4dcc8af1152f733e2`.
- Branch: `codex/tanduna-security-audit-20260908`.
- Audit date: 2026-09-08, America/Montevideo.
- Local host: macOS 26.6.2 (25G83), arm64.
- Local JavaScript toolchain: Node 26.0.0 and pnpm 10.0.0. The repository declares Node 22.x, so every local pnpm run emitted an engine warning; CI uses Node 22.
- Rust verification toolchain: rustc/cargo 1.96.1.
- PostgreSQL: isolated local Docker instance on loopback, using audit-only databases. No other local or remote database was reset or modified.
- Production target: `https://tanduna.com`, limited to low-volume, non-destructive HTTP and existing-session checks authorized by Lucas.

The reviewed scope included the Next.js web application and server actions, MCP endpoint, file and PostgreSQL server backends, migrations and RLS, Edge runner gateway, Rust runner/protocol/sandbox/Codex adapter, GitHub App and OAuth adapters, Lemon Squeezy billing adapter, PostHog analytics, Resend/Svix contact flow, media/storage, configuration, CI, lockfiles, security documentation, and bounded production behavior.

The original dirty checkout and the product director's checkout were not modified. GitHub repository security settings were inspected read-only through the approved GitHub tooling; other production/provider configuration was not inspected through credentials. No secret, cookie, access token, private key, production credential, or another user's private data was read into this report.

During the final drift pass, `origin/main` advanced from `5dc5f572d95686460e7c46361895f4ad795c4193` to `416cc4e12d411fe654ab6cc383b389b63ac9c6e2` through PR #35. That change clarified explicit no-fallback and no-required-skill task-planning semantics. Its source changes were reviewed for prompt-injection, validation, authorization, and overlap risk; it did not touch the security remediation paths. The original security commit was preserved on a backup local branch and cherry-picked onto a new exact-name branch rooted at `416cc4e`; no merge, rebase, reset, stash, or user-work rewrite was used.

## Threat model

### Protected assets

- Account identity, password-recovery authority, session and refresh families.
- Private and unlisted project existence, membership, chat, task, proposal, media, runner, and audit data.
- PostgreSQL actor identity, service-write authority, entitlement grants, webhook idempotency, and RLS invariants.
- GitHub OAuth identity, GitHub App installation authority, repository selection, installation tokens, PR/check/release facts.
- Billing plan, subject, lifecycle, and entitlement state.
- Pairing codes, runner credentials, signed manifests, lease tokens, cancellation state, execution evidence, local secrets, worktrees, and sandbox policy.
- Contact/feedback content, analytics payloads, uploaded objects, logs, backups, and incident evidence.

### Trust boundaries

| Boundary | Trusted side | Untrusted or separately trusted side | Required invariant |
| --- | --- | --- | --- |
| Browser → Next.js | Server-side session and application authorization | Browser, extensions, origin/header/body input | CSRF/origin checks, bounded parsing, secure cookies, no private cache |
| Next.js → PostgreSQL | Actor-scoped app role and separately scoped service role | Request-selected identifiers and concurrent transactions | Capability check plus RLS; no user-controlled service authority |
| Next.js → Supabase Auth | Fixed HTTPS provider base and verified provider identity | Provider responses, recovery/OAuth lifecycle, abuse traffic | No account replacement, bounded provider behavior, generic public errors |
| Next.js → GitHub | Separate OAuth identity and App installation authority | OAuth callbacks, provider pagination/data, repository identifiers | State/PKCE, origin confinement, installation scope, no token redirect |
| Next.js → Lemon Squeezy | Independently configured webhook verifier | Signed but semantically untrusted provider payload | Signature, idempotency, plan/variant/subject reconciliation |
| Next.js → PostHog/Resend | Fixed provider configuration and minimized payload | Provider availability and response/content data | TLS, timeouts, bounds, no secret/private-content leakage |
| Platform → Edge | Platform bearer and signing key | Public HTTP, runner requests, Durable Object lifecycle | Bounded bodies, runner/lease binding, durable revocation/cancellation |
| Edge → local runner | Stored signed manifest and single-use lease | Runner/device/network and project content | Canonical signature/digest, expiry/replay, sandbox, secret isolation |
| Repository → CI/release | Reviewed immutable source and lockfiles | Pull-request content and mutable third-party action, toolchain, and service-image references | Least privilege, immutable CI dependencies, no untrusted-secret execution |

### Attacker capabilities considered

- Anonymous remote user controlling methods, origins, headers, content types, body length declarations, JSON/form bodies, URL parameters, identifiers, and timing at ordinary low volume.
- Authenticated member, non-member, project member with a lesser role, runner owner, and compromised runner attempting IDOR, cross-project access, role escalation, replay, substitution, or evidence forgery.
- Sender of inbound email or signed provider content whose content is not automatically trustworthy.
- Compromised or malicious upstream provider response, redirect, or pagination header.
- Repository contributor able to alter pull-request source but not protected repository settings or secrets.
- Operator/configuration error involving published defaults, provider URLs, CI permissions, retention, or backup assumptions.

Excluded attacker powers were possession of an uncompromised provider signing secret, a production database owner credential, a host-level compromise, or destructive/high-volume production activity. Findings that require those conditions say so explicitly.

## Attack surface and method

The audit used source tracing from every route/server-action ingress through authorization, persistence, and adapters; sibling-route comparison; RLS catalog and grant inspection; fresh PostgreSQL authorization and concurrency tests; bounded malformed/oversized request probes; dependency/license/secret review; Rust protocol and persistence review; local build/tests; and low-volume production DAST. All candidate findings were challenged against effective controls and downgraded or rejected when prerequisites or current code did not support the original claim.

The twelve sequential passes were:

1. Architecture and trust-boundary mapping.
2. Open-ended baseline discovery.
3. Authentication and session review.
4. Authorization, tenancy, grants, definers, and RLS review.
5. Web/API/upload/webhook/SSRF review.
6. Runner/lease/signature/replay/sandbox review.
7. Provider/secrets/CI/dependency/operations review.
8. Validation of every candidate finding.
9. Adversarial counterevidence and severity review.
10. Remediation review.
11. Stable-diff security review; this caught and removed a request-clone stream branch in the first remediation draft.
12. Current-main drift review before PR publication.

A Deep Security Scan could not start because the environment did not expose the required managed read-only filesystem profile. It was not repeatedly retried and no completion was fabricated. Standard scan `16e48772-0995-43ec-ae5a-c4886b940b6c` remained on the frozen baseline in its threat-model phase with no accepted findings or coverage; it was left untouched. The complete assessment below comes from the local sequential review and reproduced evidence.

## Findings

### Critical

No Critical finding was validated. The threat model treats unrestricted runner execution and credential exfiltration as Critical impact classes, but current Rust real execution fails closed and no hosted-to-local credential path was demonstrated.

### High

No High finding was validated. In particular, the historical claim that an Edge client could substitute a signed manifest/task revision during claim is not reproducible in current source: the claim route supplies only the URL lease ID, authenticated runner ID, raw token, and manifest digest to `claimLease` (`apps/edge/src/api.ts:239-258`); `claimLease` reads the signed manifest from server-side state and checks runner, token, digest, claim window, and expiry (`apps/edge/src/leases.ts:128-189`). A new regression sends extra substituted revision/manifest/signature fields and proves that the stored signed manifest is unchanged (`apps/edge/test/worker.test.ts:228-290`). This closes the historical claim, not the separate Edge durability and protocol-convergence blockers below.

### Medium

#### M-01 — Unbounded or malformed request bodies reached parsing paths

| Field | Assessment |
| --- | --- |
| CWE | CWE-400 (Uncontrolled Resource Consumption), CWE-20 (Improper Input Validation) |
| Confidence | High; direct source trace and safe malformed/oversized streamed reproductions. |
| Attacker/prerequisites | Anonymous or authenticated remote caller able to reach an affected route. No credential was required for public auth/webhook ingress; protected routes still authenticate before body processing where designed. |
| Violated invariant | Network bodies must have a real decoded-byte ceiling and malformed input must produce a bounded 400/413 without loading or mutating application state. |
| Source-to-sink path | Auth, GitHub connection, MCP, billing/GitHub webhook, and Edge handlers used `json()`, `text()`, or `formData()` without a source-enforced byte ceiling; same-origin malformed sign-in reached a production 500. |
| Impact | Memory/CPU pressure per request, inconsistent 500 behavior, and avoidable load on auth/provider/application state. This was not exercised at denial-of-service volume. |
| Evidence | Shared web reader enforces declared and actual bytes (`apps/web/lib/request-body.ts:1-114`); auth uses 64 KiB (`apps/web/lib/sign-in.ts:15-59`, `apps/web/lib/supabase-auth-handlers.ts:54-55`); MCP and webhooks use 1 MiB (`apps/web/lib/mcp-handler.ts:78-86`, `apps/web/app/api/v1/billing/webhook/route.ts:8-36`, `apps/web/app/api/v1/github/webhook/route.ts:8-36`). Edge has an independent 1 MiB reader (`apps/edge/src/request-body.ts:1-68`) and routes use it after required header/runner authentication (`apps/edge/src/api.ts:80-98`, `apps/edge/src/api.ts:204-258`). |
| Counterevidence | Media, contact, feedback, and Edge event ingestion were already bounded; Next server actions already declare 2 MiB. Authentication/origin checks were not weakened. |
| Safe reproduction | Tests use streamed bodies one byte above the limit with a dishonest `Content-Length: 1`, plus malformed JSON, and assert 413/400 and zero downstream calls. The first remediation draft's cloned selection request was removed; the route now receives the validated slug from the one bounded parse (`apps/web/app/api/v1/github/connections/select/route.ts:6-19`). |
| Remediation/status | **FIXED, automated pass.** No release claim until CI runs on Node 22 and the code is deployed. |

#### M-02 — Authenticated GitHub connection responses were publicly cacheable

| Field | Assessment |
| --- | --- |
| CWE | CWE-524 (Use of Cache Containing Sensitive Information) |
| Confidence | High; authenticated production responses returned `Cache-Control: public, max-age=0, must-revalidate`. |
| Attacker/prerequisites | Shared/intermediary cache behavior plus a previously authenticated response. Direct cross-account cache reuse was not attempted because it could expose private data. |
| Violated invariant | Identity, installation candidate, and project-connection responses must never be stored as public cache entries. |
| Source-to-sink path | Authenticated GitHub connection handlers returned framework JSON responses without an explicit private/no-store policy; the deployed platform assigned public revalidation caching. |
| Impact | A cache implementation or future CDN rule could retain or mis-serve repository identity/candidate metadata. No actual cross-user disclosure was observed. |
| Evidence | Production checks observed public caching on identity, project connection, candidate, and verify-error responses. All handler success/error/redirect responses now use `Cache-Control: private, no-store` (`apps/web/lib/github-connection-handlers.ts:9-20`, `apps/web/lib/github-connection-handlers.ts:231-398`). |
| Counterevidence | Application authorization and non-enumeration remained in place; `/app`, inbox, runners, and media responses already used private/no-store. No shared-cache hit or victim data was sought. |
| Safe reproduction | Existing signed-in session, same-origin GETs only, plus one impossible non-existent candidate verification that returned 400 without a mutation. Unit tests assert cache headers on authenticated and unauthenticated paths. |
| Remediation/status | **FIXED IN SOURCE, authenticated production still shows pre-fix behavior until deployment.** |

#### M-03 — Billing entitlement semantics are not reconciled to provider variant and subject state

| Field | Assessment |
| --- | --- |
| CWE | CWE-345 (Insufficient Verification of Data Authenticity) |
| Confidence | High for source behavior; Medium for exploitability because a valid webhook signature or provider-side custom-data manipulation is required. |
| Attacker/prerequisites | Compromised/misconfigured billing provider, leaked webhook secret, or a provider flow that permits signed custom data to diverge from server-created checkout metadata. A public caller without the verifier secret cannot pass HMAC. |
| Violated invariant | Paid entitlements must be derived from independently reconciled provider product/variant, lifecycle, customer, and server-owned subject binding—not merely signed echoed metadata. |
| Source-to-sink path | `meta.custom_data` selects plan/subject and `variant_id` is recorded but not mapped against an authoritative server configuration; accepted events drive privileged grants in `packages/server/src/pg/economy.ts`. |
| Impact | Under the prerequisites, an incorrect paid plan or wrong user/project/organization could receive or retain capacity. |
| Evidence | Parser now requires valid JSON, exact supported events, known plan keys, known subject types, and non-empty subject IDs (`packages/billing/src/index.ts:93-118`, `packages/billing/src/index.ts:143-200`). Signature and delivery idempotency remain effective. Variant-to-plan/customer/subject reconciliation is still absent. Production configuration rejects `BILLING_MODE=live` (`packages/config/src/index.ts:48-56`), limiting current hosted prerequisites but also proving live-sales acceptance is not established. |
| Counterevidence | Checkout custom data is composed server-side; HMAC is timing-safe; duplicate deliveries do not stack grants; current live billing mode is fail-closed. No customer-controlled variant substitution was demonstrated. |
| Safe reproduction | Unit fixtures show that malformed JSON, unknown events/plans, invalid subject types, and empty subject IDs are rejected rather than defaulted. No live provider event was sent. |
| Remediation/status | **PARTIALLY FIXED / BLOCKED.** Product director must define and implement authoritative variant/product/customer/subject reconciliation and lifecycle coverage, then verify it against Lemon Squeezy test mode. Provider settings must not be changed from this PR. |

#### M-04 — Published database-role defaults can become hosted credentials

| Field | Assessment |
| --- | --- |
| CWE | CWE-798 (Use of Hard-coded Credentials) |
| Confidence | High for source; conditional for production because effective hosted role passwords and network reachability were not inspected. |
| Attacker/prerequisites | Network access to PostgreSQL plus unchanged published `app_user` or `app_service` password. |
| Violated invariant | Actor and privileged service database roles must use independently generated, rotated, server-only credentials; production must never derive them from repository literals. |
| Source-to-sink path | Migrations create LOGIN roles with literals (`packages/db/migrations/0002_rls.sql:15-21`, `packages/db/migrations/0009_definer_hardening.sql:5-21`). If explicit role URLs are absent, pool construction rewrites `DATABASE_URL` to those same literals (`packages/db/src/pool.ts:41-57`). A holder of `app_user` can set `app.user_id`; the migration documents that impersonation consequence. `app_service` can perform trusted writes. |
| Impact | Cross-user impersonation through RLS or privileged entitlement/outbox writes, depending on which role is reachable. This could become High/Critical if production exposure and unchanged credentials are confirmed; those prerequisites are not established. |
| Counterevidence | Roles are NOSUPERUSER/NOBYPASSRLS; TLS CA support exists; no database endpoint or credential was tested; production may already override and rotate both URLs. |
| Safe reproduction | Source/config trace only. No credential attempt or remote database connection was made. |
| Remediation/status | **UNRESOLVED / PRE-MERGE BLOCKER.** Product director must verify current hosted role URLs and rotation without exposing them, coordinate schema/provider rollout, require explicit `APP_DATABASE_URL` and `SERVICE_DATABASE_URL` in hosted Postgres mode, rotate both passwords, and prove restart/readback. |

#### M-05 — CI trusts mutable action, toolchain, and service-image references with implicit token permissions

| Field | Assessment |
| --- | --- |
| CWE | CWE-829 (Inclusion of Functionality from Untrusted Control Sphere), CWE-250 (Execution with Unnecessary Privileges) |
| Confidence | High source confidence plus current read-only GitHub settings evidence; exploitation requires upstream compromise or repository/workflow conditions. |
| Attacker/prerequisites | Compromised upstream action/tag/toolchain or container-image channel, or future workflow change that exposes broader token/secrets to PR code. |
| Violated invariant | CI dependencies should be immutable and the workflow token should declare least privilege. |
| Source-to-sink path | All jobs use major or moving refs such as `actions/checkout@v4`, setup actions, and `dtolnay/rust-toolchain@stable`; the integration service also uses the mutable `postgres:18` image tag. No top-level/job `permissions` block exists (`.github/workflows/ci.yml:1-125`). Jobs install and execute repository code. Current GitHub readback allows all Actions, while repository vulnerability alerts are disabled. |
| Impact | A compromised mutable reference could execute within CI; implicit defaults can become broader than intended as repository settings evolve. |
| Counterevidence | Current pull-request workflow does not explicitly inject production secrets, has no deploy job, and uses a frozen package lockfile. GitHub-hosted runners are ephemeral. Effective workflow-token defaults are read-only and cannot approve pull requests; CI runs an npm advisory gate, and the audit ran broader npm and Cargo checks. |
| Safe reproduction | Static workflow review plus read-only GitHub Actions, workflow-token, and vulnerability-alert settings calls; no workflow or repository setting was changed. |
| Remediation/status | **UNRESOLVED.** Exact `.github/` changes require Lucas's approval. Pin third-party actions/toolchain installers to reviewed immutable revisions, pin the Postgres service image to a reviewed digest, declare `permissions: contents: read`, prevent checkout credentials from persisting into repository-executed steps, and enable/review the repository vulnerability-alert and dependency-update policy. |

#### M-06 — Edge cancellation, raw delivery, and execution evidence are volatile across object lifecycle

| Field | Assessment |
| --- | --- |
| CWE | CWE-672 (Operation on a Resource after Expiration or Release), CWE-664 (Improper Control of a Resource Through its Lifetime) |
| Confidence | High source confidence; full Cloudflare lifecycle reproduction was not performed. |
| Attacker/prerequisites | Durable Object eviction/restart/failure during a pending/claimed run, or a compromised runner exploiting the absence of a durable cancellation/evidence record. |
| Violated invariant | Revocation/cancellation and authoritative execution evidence must survive process/object restarts and be atomically consistent with lease state. |
| Source-to-sink path | Pairings, runners, and leases are hydrated/persisted (`apps/edge/src/index.ts:159-178`), but raw pending lease delivery tokens and run cancellations remain memory-only (`apps/edge/src/memory.ts:12-20`) and normalized run events remain a separate in-memory map (`apps/edge/src/index.ts:64-66`). After a wake, heartbeat can no longer deliver an unclaimed token or cancellation, and event/readback state is absent. |
| Impact | Lost work delivery, lost cancellation, incomplete evidence, and a claimed runner continuing until lease expiry. Current real Rust execution is disabled, so unattended code execution impact is not presently reachable end to end. |
| Counterevidence | Stored leases persist claimed/revoked/expiry state; runner binding and short expiration are enforced; no new lease is issued to paused/revoked/ineligible runners; real Rust execution fails closed. |
| Safe reproduction | Source/persistence tests and lifecycle inspection. No Cloudflare deployment or live runner was mutated. |
| Remediation/status | **UNRESOLVED / RUNNER RELEASE BLOCKER.** Product director must choose a durable atomic state model for pending delivery, cancellation, events, and recovery before enabling real execution. |

#### M-07 — Supabase abuse resistance and recovery-token lifecycle are provider assumptions

| Field | Assessment |
| --- | --- |
| CWE | CWE-307 (Improper Restriction of Excessive Authentication Attempts), CWE-204 (Observable Response Discrepancy) |
| Confidence | Medium; application source delegates to Supabase and effective provider settings were intentionally not inspected. |
| Attacker/prerequisites | Anonymous caller targeting signup, password sign-in, or recovery at ordinary internet scale. |
| Violated invariant | Brute-force, enumeration, recovery-token expiry/single-use, and global provider-session revocation must be verified at the effective provider boundary, with stable public errors. |
| Source-to-sink path | Supabase-mode handlers call the provider after origin/body validation but have no durable application throttle; provider messages are mapped into public domain errors (`packages/server/src/auth/supabase-provider.ts:102-135`, `apps/web/lib/supabase-auth-handlers.ts:16-39`). Local password mode has per-email and attributable-IP buckets (`apps/web/lib/sign-in.ts:61-71`), but that does not cover Supabase mode. |
| Impact | Password guessing, recovery-email abuse, or account enumeration if provider controls are absent/misconfigured. Password recovery revokes Tanduna local session families, but provider access-token invalidation/single-use was not established. |
| Counterevidence | Supabase normally supplies abuse controls; public recovery returns one accepted shape in application tests; low-volume production probing did not attempt credentials or send email; confirmed identity is required before local account bridging. |
| Safe reproduction | Source trace and non-credential malformed request only. No password spray, account enumeration, recovery email, or provider setting access occurred. |
| Remediation/status | **UNRESOLVED / PROVIDER PRE-MERGE BLOCKER.** Product director must read back effective Supabase rate limits, CAPTCHA/bot protection, enumeration behavior, recovery expiry/single-use, session revocation, redirect allowlist, and OAuth provider configuration; add an application/provider test plan without real-user abuse. |

#### M-08 — GitHub's default and release branch authority is stale and unprotected

| Field | Assessment |
| --- | --- |
| CWE | CWE-732 (Incorrect Permission Assignment for Critical Resource), CWE-284 (Improper Access Control) |
| Confidence | High for current GitHub configuration; deployment/provider branch bindings remain unverified. |
| Attacker/prerequisites | A compromised or malicious current/future repository writer, or an integration that follows the repository default branch rather than an explicitly reviewed revision. |
| Violated invariant | The authoritative integration/release branch must be explicit, current, protected against direct history mutation, and gated by required review and checks. |
| Source-to-sink path | Read-only GitHub API and remote-ref evidence on 2026-09-08 showed the repository default branch at `codex/tanduna-remote-20260905` (`23cee784`), while `main` was 189 commits ahead at `416cc4e`. The stale default is an ancestor, not a divergent fork. Both branches report `protected:false`; the repository has no branch rulesets, required checks, or review gate. |
| Impact | A writer can bypass pull-request review and required checks or rewrite/delete the intended release line. New clones and integrations that trust GitHub's default branch start from materially stale source. Whether Vercel or any other production provider currently follows that default was not inspected, so deployed-code impact is not claimed. |
| Counterevidence | The repository is private; no malicious or unexpected writer was identified; the current Actions token default is read-only and cannot approve pull requests; this security PR explicitly targets `main`; Git history shows the stale default is recoverably contained in `main`. |
| Safe reproduction | Read-only repository metadata, branch, protection, ruleset, `git ls-remote`, merge-base, and revision-count calls. No branch, default, protection, collaborator, provider, or deployment setting was changed. |
| Remediation/status | **UNRESOLVED / REPOSITORY PRE-MERGE BLOCKER.** Lucas and the product director must confirm the intended authoritative branch, set the correct default, protect it with required PR review/checks and force-push/deletion restrictions, and verify exact Vercel/GitHub App/release branch bindings. This security task is not authorized to mutate repository settings. |

### Low

#### L-01 — GitHub credentialed transport trusted redirects, pagination URLs, cleartext bases, and unbounded responses

| Field | Assessment |
| --- | --- |
| CWE | CWE-918 (Server-Side Request Forgery), CWE-319 (Cleartext Transmission of Sensitive Information), CWE-400 (Uncontrolled Resource Consumption) |
| Confidence | High source confidence; provider-controlled response or privileged configuration was required. |
| Attacker/prerequisites | Compromised GitHub/API response, malicious Enterprise pagination header, or privileged misconfiguration of provider bases. |
| Violated invariant | App JWTs, installation tokens, OAuth client secrets, and user tokens may be sent only to the configured HTTPS provider origin/path; responses must be bounded and redirects disabled. |
| Path/impact | Default fetch followed redirects and read entire responses; App pagination followed `Link` URLs with an installation token. This could leak a token or consume memory under high prerequisites. |
| Evidence/counterevidence | Fixed transport sets `redirect: error` and caps declared/actual bytes at 1 MiB (`packages/github/src/app-client.ts:201-259`). App requests validate HTTPS-or-loopback, origin and base path (`packages/github/src/app-client.ts:430-479`, `packages/github/src/app-client.ts:492-508`). OAuth provider bases receive the same TLS rule (`packages/github/src/user-client.ts:160-193`, `packages/github/src/user-client.ts:279-310`). Production defaults were already fixed official HTTPS origins. |
| Safe reproduction | Mock response with attacker-origin and base-path-escaping `Link` is rejected before a third request; redirect mode and dishonest-length oversized streams are tested. |
| Remediation/status | **FIXED, automated pass.** |

#### L-02 — `db:reset` accepted remote targets and logged credential-bearing URLs

| Field | Assessment |
| --- | --- |
| CWE | CWE-99 (Improper Control of Resource Identifiers), CWE-532 (Insertion of Sensitive Information into Log File) |
| Confidence | High direct source behavior. |
| Attacker/prerequisites | Operator error or malicious environment value on a machine authorized to reach a database. |
| Violated invariant | Destructive development reset must be structurally limited to an explicit loopback database and must not print credentials. |
| Path/impact | The script used arbitrary `DATABASE_URL`, dropped `public`, and printed the full URL. A wrong environment could destroy a reachable schema and expose credentials in logs. |
| Evidence/counterevidence | Parser now accepts only PostgreSQL URLs on `localhost`, `127.0.0.1`, or `[::1]`, requires a database, and returns a credential/query-free display (`scripts/database-url-safety.mjs:1-22`). Validation runs before pool construction (`scripts/db-reset.mjs:7-20`). Documentation now states enforcement. The script remains intentionally destructive to the selected local database. |
| Safe reproduction | Node tests verify loopback acceptance/redaction and remote/scheme/database-less rejection; a `.invalid` remote probe failed before network access. |
| Remediation/status | **FIXED, automated/local-runtime pass.** |

#### L-03 — PostHog configuration allowed cleartext non-loopback transport

| Field | Assessment |
| --- | --- |
| CWE | CWE-319 |
| Confidence | High source confidence; privileged config prerequisite. |
| Attacker/prerequisites | Operator sets an HTTP PostHog host and network attacker can observe/alter traffic. |
| Violated invariant | Analytics token and minimized event payload must use TLS outside loopback development. |
| Path/impact | `POSTHOG_HOST` previously accepted any HTTP(S) host; events and project token could traverse cleartext. Payload minimization limited content exposure. |
| Evidence/counterevidence | Configuration now requires HTTPS except exact loopback hosts (`packages/config/src/index.ts:77-94`); analytics already had payload allowlisting, abort timeout, and failure isolation. |
| Safe reproduction | Config tests reject HTTP documentation/public IP hosts and accept three loopback forms. |
| Remediation/status | **FIXED, automated pass.** Effective production PostHog host remains a provider readback item. |

#### L-04 — `LeaseDelivery` debug output exposed the raw lease token

| Field | Assessment |
| --- | --- |
| CWE | CWE-532 |
| Confidence | High; derived `Debug` printed a public `String` field. |
| Attacker/prerequisites | Access to runner debug logs while a raw lease delivery is formatted. No observed production log sink was found. |
| Violated invariant | Raw pairing/lease/authorization material must be redacted from logs and diagnostics. |
| Path/impact | Accidental `{:?}` formatting could persist a single-use token and permit claim/replay within its validity window. |
| Evidence/counterevidence | Custom `Debug` prints `[redacted]` while serialization remains protocol-compatible (`crates/runner-protocol/src/types.rs:421-451`). Existing `LeaseToken` debug was already redacted. |
| Safe reproduction | Rust test asserts formatted output contains the marker and not the issued token. |
| Remediation/status | **FIXED, automated pass.** |

#### L-05 — Entitlement grant method was part of the route-facing `AppContract`

| Field | Assessment |
| --- | --- |
| CWE | CWE-284 (Improper Access Control) |
| Confidence | High for excessive interface exposure; Low direct exploitability because no web/MCP caller was found. |
| Attacker/prerequisites | New or compromised route/MCP code holding an `AppContract` calls the broad method with an actor ID. |
| Violated invariant | Paid-plan seeding authority must not be callable from the ordinary application contract. |
| Path/impact | `applyPlan` could self-grant `builder_plus`/project plans in file and PostgreSQL implementations, but was exposed through the same interface given to request handlers. No reachable route used it. |
| Evidence/counterevidence | Method moved to `TrustedSeeding` (`packages/server/src/contract.ts:107-129`) and is absent from `AppContract` (`packages/server/src/contract.ts:141-430`); compile-time regression proves absence. Runtime implementations remain for fixtures/seeding. |
| Safe reproduction | Type-level test only; no grant was created. |
| Remediation/status | **FIXED, automated pass.** Live billing authority still depends on M-03. |

#### L-06 — One tenant table lacks `FORCE ROW LEVEL SECURITY`

| Field | Assessment |
| --- | --- |
| CWE | CWE-284 |
| Confidence | High catalog/source confidence; direct application exploitability is low. |
| Attacker/prerequisites | Query executes as table owner or a future grant bypasses the current function-only boundary. |
| Violated invariant | Every tenant table should enforce RLS even for its owner. |
| Path/impact | `builder_access_requests` enables RLS but not FORCE (`packages/db/migrations/0027_wave2_builder_transition_authority.sql:18-20`). Table/sequence grants are revoked and access is through pinned `SECURITY DEFINER` functions (`:22-129`), which sharply limits current reachability. |
| Safe reproduction | Fresh catalog/RLS matrix inspection; no policy bypass was found. All other reviewed tenant tables used FORCE. |
| Remediation/status | **UNRESOLVED / SCHEMA-COORDINATION ITEM.** Add FORCE in a coordinated migration and re-run the full RLS/grant/definer matrix. |

#### L-07 — Inbound contact email forwards original HTML into an internal mailbox

| Field | Assessment |
| --- | --- |
| CWE | CWE-79 (Improper Neutralization of Input During Web Page Generation) |
| Confidence | High source confidence; impact depends on destination email-client sanitization and remote-content policy. |
| Attacker/prerequisites | External sender reaches the contact mailbox and the internal destination client renders active/remote HTML. |
| Violated invariant | Untrusted inbound content should not gain a new active-content rendering surface. |
| Path/impact | Svix verification and binding fetch the provider message, then `buildContactForward` escapes only the audit notice and appends `value.html` unchanged (`packages/server/src/contact-email.ts:222-267`). Tracking pixels, deceptive links, or client-specific HTML could reach staff. Attachments are not forwarded. |
| Counterevidence | Raw webhook is size/timestamp/signature bounded (`:144-187`); provider fetch is fixed-origin, bounded, timeout-protected, and redirect-disabled (`:269-329`); destination is fixed and cannot be the public contact address. This is not public-site XSS. |
| Safe reproduction | Source and unit-fixture inspection only; no email was sent. |
| Remediation/status | **UNRESOLVED / OPERATIONAL-PRODUCT ITEM.** Prefer text-only forwarding or a reviewed sanitizer plus disabled remote content. Requires product/operator choice. |

#### L-08 — Web CSP still permits inline scripts and styles

| Field | Assessment |
| --- | --- |
| CWE | CWE-693 (Protection Mechanism Failure) |
| Confidence | High header confidence; no direct injection primitive was validated. |
| Attacker/prerequisites | Separate markup/script injection path that can exploit inline execution. |
| Violated invariant | CSP should provide defense in depth against injected executable markup. |
| Path/impact | `script-src` and `style-src` contain `'unsafe-inline'` (`apps/web/lib/security-headers.ts:1-17`). This reduces CSP containment of a future injection. |
| Counterevidence | React output encoding, no raw HTML Markdown renderer, safe URL schemes, `object-src none`, `base-uri self`, `form-action self`, `frame-ancestors none`, and no direct XSS found. Development alone adds `unsafe-eval`; production does not (`:30-53`). |
| Safe reproduction | Header/source review and production header readback only. |
| Remediation/status | **UNRESOLVED.** A nonce/hash-compatible Next.js hydration design is product architecture work; do not remove inline support blindly. |

#### L-09 — Optional Linux desktop graph contains one unsound and six unmaintained crates

| Field | Assessment |
| --- | --- |
| CWE | CWE-1104 (Use of Unmaintained Third-Party Components) |
| Confidence | High lockfile/advisory confidence; runtime reachability is platform/feature conditional. |
| Attacker/prerequisites | Linux desktop build with Tauri `desktop` feature and code exercising affected dependency behavior. |
| Violated invariant | Release dependencies must have reviewed advisories and maintained upgrade paths. |
| Path/impact | `glib 0.18.5` has unsound iterator advisory RUSTSEC-2024-0429; `proc-macro-error 1.0.4` and five `unic-* 0.9.0` crates are unmaintained (`Cargo.lock:1284-1300`, `Cargo.lock:2567-2578`, `Cargo.lock:3978-4017`). The desktop manifest makes Tauri optional behind `desktop` (`apps/runner-desktop/src-tauri/Cargo.toml:17-27`), and `cargo tree --target all` places the warnings in that Linux GTK/WebKit Tauri chain. Default macOS workspace checks did not compile that target chain. |
| Counterevidence | Desktop bundle is inactive, real runner execution is unavailable, `cargo audit` found no disallowed vulnerability and exited 0 with seven allowed warnings. No dependency was added or upgraded. |
| Safe reproduction | `cargo audit` and target-all dependency-tree inspection only. |
| Remediation/status | **UNRESOLVED / LINUX DESKTOP RELEASE BLOCKER.** A production dependency upgrade requires Lucas approval and Linux build/runtime regression evidence. |

#### L-10 — Tauri desktop configuration has no CSP

| Field | Assessment |
| --- | --- |
| CWE | CWE-693 |
| Confidence | High configuration confidence; current runtime exposure is absent. |
| Attacker/prerequisites | Desktop bundle is activated and loads content that contains an injection or remote navigation path. |
| Violated invariant | A privileged local WebView must have a restrictive content and navigation policy. |
| Path/impact | `apps/runner-desktop/src-tauri/tauri.conf.json:17-23` sets `csp: null`; a future active WebView could amplify injection into local runner privileges. |
| Counterevidence | `bundle.active` is false, frontend distribution is absent from this release path, and the Rust adapter refuses real execution. |
| Safe reproduction | Configuration/source inspection only; no packaged desktop runtime exists to probe. |
| Remediation/status | **UNRESOLVED / DESKTOP RELEASE BLOCKER.** Define CSP/navigation/capability permissions when a real UI is integrated, then package-test on target platforms. |

#### L-11 — HSTS is provider-injected rather than source-declared

| Field | Assessment |
| --- | --- |
| CWE | CWE-319 |
| Confidence | High for current source and one production readback; continuity depends on deployment configuration. |
| Attacker/prerequisites | Future deployment/provider change removes HSTS and a user first visits over an attacker-influenced network. |
| Violated invariant | HTTPS-only transport policy should be reproducible from reviewed release configuration. |
| Path/impact | `apps/web/lib/security-headers.ts:19-28` defines CSP/nosniff/referrer/frame/permissions but not HSTS. Production currently returns `Strict-Transport-Security: max-age=63072000`. |
| Counterevidence | Current production HSTS was verified; HTTPS is used; this is a configuration-drift risk, not a demonstrated downgrade. |
| Safe reproduction | HEAD/GET header readback only. |
| Remediation/status | **UNRESOLVED LOW RESIDUAL.** Document and test the Vercel-injected header or declare it in a production-only source path after product-director review. |

#### L-12 — Auth-provider response bodies and deadlines are not consistently bounded

| Field | Assessment |
| --- | --- |
| CWE | CWE-400 |
| Confidence | High source confidence; exploitation requires compromised/malfunctioning official provider or privileged base configuration. |
| Attacker/prerequisites | Provider returns an unbounded/slow body, or privileged configuration points at a malicious provider endpoint. |
| Violated invariant | Credentialed outbound auth calls need fixed origin/TLS, redirect policy, timeout, and decoded-byte bounds. |
| Path/impact | Supabase uses `response.json()` with no explicit local response cap/timeout (`packages/server/src/auth/supabase-provider.ts:116-136`). Legacy GitHub OAuth uses fixed official origins and caller signals but unbounded `json()` reads (`packages/server/src/auth/providers.ts:220-277`). A malicious response can retain memory/connection resources. |
| Counterevidence | Supabase base is HTTPS except loopback; GitHub endpoints are compile-time official HTTPS; request signals exist for GitHub; normal provider responses are small. The GitHub App/user client path is now separately bounded. |
| Safe reproduction | Source inspection only; no upstream provider was stressed. |
| Remediation/status | **UNRESOLVED / INTEGRATION ITEM.** Product director should apply the bounded transport primitive and explicit abort/redirect policy without changing identity semantics. |

## Existing security backlog disposition

Every finding in the 2026-09-06 audit and every item in `docs/security-future-work.md` was checked against current source. Old severity labels are not repeated as current facts without reproduction.

| Existing item | Current disposition |
| --- | --- |
| Hosted webhooks accepted repository-known mock secrets (High) | **Fixed and retained.** `configuredWebhookSecret` disables blank/known development values before body read (`packages/config/src/index.ts:4-13`; webhook routes `:11-14`). No default secret authenticates hosted ingress. |
| Password recovery left Tanduna sessions valid (Medium) | **Fixed and retained.** File and PostgreSQL recovery revoke prior local session/refresh families; current full PG coverage includes recovery/session tests. This does not establish Supabase provider token revocation (M-07). |
| Runner pairing sent a one-time credential over unrestricted plaintext HTTP (Medium) | **Fixed/fail-closed retained.** CLI HTTP is loopback-IP-only; remote HTTPS transport remains a product integration blocker rather than silently using plaintext. |
| One runner could exhaust retained Edge events (Medium) | **Fixed and retained.** Actual bytes, JSON depth/shape, batch/event/run/global budgets, and atomic duplicate behavior remain tested in `apps/edge/src/events.ts` and `apps/edge/test/event-limits.test.ts`. Event durability remains M-06. |
| Unbound auth callback enabled login CSRF/account replacement (Medium) | **Fixed and retained.** Callback previews provider-verified identity and requires explicit confirmation before creating/replacing a local session (`apps/web/lib/supabase-auth-handlers.ts:130-165`). |
| Runner accepted an attacker-selected signing key (Low) | **Current real execution fails closed.** Rust accepts only the exact locally issued simulation delivery (`crates/runner-core/src/engine.rs:292-305`, `:360-370`); remote transport is not implemented. |
| Unsigned lease fields could manufacture execution authority (Low) | **Current real execution fails closed.** Exact delivery equality binds lease and token locally; Edge claim separately uses server-stored signed manifest. |
| Invalid run IDs escaped the runner directory (Low) | **Fixed and retained.** Runner validates the restricted run-ID alphabet before workspace path construction (`crates/runner-core/src/engine.rs:258-277`, `:707-718`). |
| Replacement manifest could be used after claim (Low) | **Fixed and retained.** Exact local delivery and manifest digest/policy checks precede the simulation path; current tampering tests reject replacements. |
| Completed/cancelled runs could restart (Low) | **Fixed and retained.** `ensure_busy_run` and persisted terminal/executed state block restart (`crates/runner-core/src/engine.rs:596-625`). |
| Claim/execution deadlines were ignored (Low) | **Fixed and retained.** Local claim/start reject claim-window and expiration breaches (`crates/runner-core/src/engine.rs:300-315`, `:367-371`). |
| Real Codex execution lacked enforced sandbox (Low) | **Fails closed, not implemented.** Adapter returns unavailable until sandbox policy is enforced (`crates/codex-adapter/src/lib.rs:188-207`); this is a runner release blocker, not proof of sandboxed execution. |
| Local storage keys escaped storage root (Low) | **Fixed and retained.** Object-key validation, parent `lstat`, and `O_NOFOLLOW` reads/writes remain in `packages/storage/src/index.ts:1-95`, with traversal and symlink tests. |
| Simulation mutations borrowed ambient lease authority (Low) | **Fixed and retained.** File and PG runner mutations require explicit lease tokens (`packages/server/src/app.ts:1626-1668`, `packages/server/src/pg/execution.ts:335-337`, `:958-1031`); no tokenless web simulation route was found. |
| Historical Edge tampered signed lease/substituted revision (deferred High) | **Rejected as a current finding.** Current route ignores extra body fields and the new regression proves stored manifest immutability; see High section. |
| Incomplete Rust execution/replay evidence | **Still a release blocker.** Unit evidence proves fail-closed local simulation behavior only; no authenticated Edge→Rust remote execute path exists. |
| Windows backup-recovery risk | **Untested and unresolved.** No Windows crash/recovery runtime was available. Do not claim Windows runner durability. |
| Possible run-ID manifest overwrite/evidence loss | **Not reachable through current real execution; persistence remains incomplete.** Treat as part of runner durability acceptance before enabling transport. |
| Governance/RLS breadth differences | **No representative cross-tenant bypass reproduced.** Full/focused PG tests passed; `builder_access_requests` FORCE gap remains L-06 and the RLS document is not a complete current catalog. |
| `applyPlan` entitlement authority | **Narrowed/fixed at interface boundary.** Removed from `AppContract`; see L-05. Billing semantic authority remains M-03. |
| Divergent server/Edge/Rust digest protocols | **Unresolved release architecture blocker.** Current components validate internally but do not form one end-to-end canonical remote protocol. |
| Historical shared-role identity/auth concerns | **Current application and RLS tests passed.** Published role defaults/actor-GUC boundary remains conditional M-04; Supabase provider controls remain M-07. |

## Data, privacy, and authorization results

- **RLS/tenancy:** Full local PostgreSQL and focused RLS/economy matrices passed. Every reviewed tenant table except `builder_access_requests` has FORCE RLS. All 151 `SECURITY DEFINER` functions found by catalog/source review pin `search_path`; public execute is revoked or intentionally granted. Representative private/unlisted search, slug, channel, media, task, organization, role, retry, and concurrency paths did not reveal a cross-tenant read/write.
- **File versus PG:** The file backend and PostgreSQL implementation passed their authorization/session/governance/execution suites. This is automated evidence, not production database proof.
- **Media/uploads:** Streamed request limits, declared/actual size, magic/container/dimension/pixel limits, object-key validation, per-project authorization/quota, collision rules, cross-tenant reads, `nosniff`, private caching, and symlink/traversal controls were source/test verified. No malware/AV service or R2 lifecycle was verified.
- **Markdown/rendering:** The plain Markdown renderer uses React nodes, does not enable raw HTML, and constrains link schemes. No direct stored/reflected XSS was found. CSP defense limitations remain L-08.
- **Feedback/contact:** Feedback has origin, size/shape, rate, idempotency, durable-status, bounded transport, and least GitHub `issues:write` scope. Contact has Svix verification, fixed recipient/provider, bounds/timeouts/idempotency, and no attachment forwarding; original HTML residual is L-07.
- **Analytics:** Events exclude reserved/private prose and identity fields, delivery is time-bounded and isolated from mutations, and cleartext non-loopback host is now rejected. Effective PostHog retention/access configuration was not inspected.
- **Deletion/retention/backups:** `docs/security/data-retention.md` describes intended tiers/jobs but does not prove scheduled cleanup, deletion export, R2 lifecycle, or legal retention. `docs/operations/backups.md` describes Supabase/R2 options but no current backup/PITR/versioning or restore drill was verified. These are operational blockers, not completed controls.

## Production DAST

All checks were low volume and non-destructive. No credential attack, email, contact/feedback submission, account creation, persistent write, provider mutation, or other-user data access occurred.

### Anonymous results

- `GET`/`HEAD /`: 200 with private/no-store behavior.
- `/health`: 200 public health response; no secret output.
- Random path: 404.
- `TRACE /`: 405.
- `GET` on POST-only sign-in: 405.
- `OPTIONS` auth route with an untrusted Origin: 204 with no permissive `Access-Control-Allow-Origin`.
- Cross-origin malformed sign-in: 403 before body processing.
- Same-origin malformed JSON sign-in: 500 on the deployed pre-fix revision. M-01 changes this to a tested 400 in source; production remains unverified until deployment.
- Invalid media identifier: 404 with private/no-store.
- MCP config: 200 with no-store.
- Headers observed: CSP, `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, strict referrer policy, restrictive permissions policy, and HSTS `max-age=63072000`.

### Authenticated results

Lucas authorized use of an existing signed-in session. Browser automation used the session without reading or displaying cookies/tokens/credentials. A separate audit tab made same-origin GETs and one impossible candidate verification; it did not modify persistent production state.

- `/app`, `/app/inbox`, `/app/runners`: 200, private/no-cache/no-store.
- Project staged-media metadata: 200, private/no-store; invalid media remained 404 private/no-store.
- GitHub identity, project connection, and candidate endpoints: 200 but public revalidation cache policy, validating M-02.
- GitHub candidate verification with a non-existent identifier: 400, public revalidation cache policy, no selection/provider mutation.

No IDOR probe using another user's identifier or private resource was performed. Authenticated production coverage proves only the inspected account's response policy and non-mutating behavior.

## Dependency, supply-chain, license, and secret results

- `pnpm audit --prod --audit-level low`: exit 0; no known production npm vulnerability reported.
- `cargo audit`: exit 0 with seven allowed warnings: RUSTSEC-2024-0429 (`glib 0.18.5`, unsound), RUSTSEC-2024-0370 (`proc-macro-error 1.0.4`, unmaintained), and five unmaintained `unic-* 0.9.0` advisories (RUSTSEC-2025-0075, -0080, -0081, -0098, -0100). Disposition is L-09.
- `pnpm licenses list --prod`: no prohibited license was identified. Notable review items were libvips LGPL, caniuse-data CC-BY, and argparse Python-2.0; no source redistribution conclusion beyond the package metadata is claimed.
- Lockfiles were reviewed for unexpected package-source patterns; no git/path override or obvious typosquat was validated. This was not a complete vendor source-code audit.
- Final secret-pattern scan covered 1,454 tracked or untracked non-ignored files, including this report and the current-main drift. It found zero private-key blocks and zero AWS, GitHub, Stripe, Slack, Google API, or JWT-like token patterns. Eighteen credential-bearing PostgreSQL URLs were confined to known local fixtures/config/docs; they support M-04 but were not production secrets.
- CI dependency pinning and token permissions remain M-05. No `.github/` file was changed.

## Verification evidence

### Automated and local-runtime passes

- Final exact-current-main `pnpm typecheck`, `pnpm lint`, and `pnpm format:check`: pass across 18 packages after report insertion.
- Final `pnpm test:unit`: pass across the workspace.
- Final exact-current-main web full suite: 111 files and 1,059 tests passed. The pre-drift run passed 110 files and 1,056 tests; after the final stable-diff correction, focused GitHub route tests also passed separately (2 files, 15 tests).
- Web production build: pass; 47 static pages produced.
- Edge full suite: 10 files, 87 tests passed.
- GitHub package after final hardening: 6 files, 148 tests passed.
- Billing: 4 files, 45 tests passed.
- Config: 3 files, 40 tests passed.
- Pre-drift local file-backend server: 72 files and 736 tests passed, with 331 PostgreSQL-only skips. Exact published-head CI later passed 72 files and 749 tests, with the same 331 skips.
- PostgreSQL frozen-baseline full matrix: 114 files passed, 1,032 tests passed, 35 skipped on an audit-only database.
- Current-source focused PostgreSQL economy + RLS matrix: 31 tests passed (7 economy, 24 RLS) on an audit-only database.
- Pre-drift remediated-source full PostgreSQL matrix: 114 files passed; 1,032 tests passed and 35 were explicitly skipped, in 325.34 seconds, on a new audit-only local database.
- The first exact-current-main full PostgreSQL run did not pass: 112 files passed and two deliberate concurrency scenarios failed with the generic contention result (`CONFLICT` / `Please try again`); 1,043 tests passed, two failed, and 35 were explicitly skipped in 316.21 seconds. The failures were the concurrent first-time OAuth completion and a password-recovery/refresh ordering scenario. Each exact failed test then passed on its own fresh database, and the complete owning files passed on two more fresh databases (45 auth tests and six password-recovery tests).
- The exact-current-main full PostgreSQL retry passed on another new audit-only database: 114 files and 1,045 tests passed, with 35 explicitly skipped, in 341.92 seconds. The thirteen-test increase from the pre-drift run comes from PR #35. The earlier failed run is retained here as a transient contention signal; no test, timeout, lock, assertion, or security control was weakened to obtain the clean run.
- Both GitHub CI matrices on the first published PR head (`a49a205`) passed all eight jobs under Node 22: typecheck, lint, format, unit, web build, Rust, audit, and integration. Each CI integration passed the 72-file/749-test file backend, migration reset, the 114-file/1,045-test PostgreSQL matrix with 35 skips, and 24 focused RLS tests. A later report-only correction must receive its own green CI before the PR can advance.
- GitHub settings readback established read-only workflow-token defaults with PR approval disabled, but also all-Actions policy, disabled vulnerability alerts, a stale default branch, and no branch protection or rulesets; these are dispositioned in M-05 and M-08.
- Database URL safety: 2 tests passed; remote target rejected before network construction.
- Rust workspace on 1.96.1: `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings`, and `cargo test --workspace` passed. Focused runner-protocol/runner-core tests: 31 passed before the full workspace gate.
- Production anonymous and existing-session results are listed above. They are runtime observations of the deployed pre-fix revision, not release verification of this branch.

### Commands executed

Credential-bearing environment values below are intentionally redacted. Representative exact command forms were:

```text
git status --short --branch
git rev-parse HEAD
git worktree list --porcelain
gh pr list --state open --limit 30 --json number,title,headRefName,baseRefName,url,isDraft,author
gh api repos/<owner>/<repository>
gh api repos/<owner>/<repository>/branches/main/protection
gh api 'repos/<owner>/<repository>/rulesets?includes_parents=true'
gh api repos/<owner>/<repository>/actions/permissions/workflow
gh api repos/<owner>/<repository>/vulnerability-alerts
git ls-remote --symref origin HEAD refs/heads/main refs/heads/<default-branch>
git rev-list --left-right --count origin/main...origin/<default-branch>
docker buildx imagetools inspect postgres:18
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test:unit
pnpm --filter @multiplayer/web exec vitest run tests/github-connection-routes.test.ts tests/github-candidate-verify.test.ts
pnpm --filter @multiplayer/web test
pnpm --filter @multiplayer/web build
pnpm --filter @multiplayer/edge test
pnpm --filter @multiplayer/github test
pnpm --filter @multiplayer/billing test
pnpm --filter @multiplayer/config test
pnpm --filter @multiplayer/server test
TEST_PG=1 TEST_PG_URL=postgres://<local-test-credential>@127.0.0.1:54322/<audit-database> pnpm --filter @multiplayer/server test -- --fileParallelism=false
TEST_PG=1 TEST_PG_URL=postgres://<local-test-credential>@127.0.0.1:54322/<audit-database> pnpm --filter @multiplayer/server exec vitest run tests/pg/economy.pg.test.ts tests/rls-matrix.pg.test.ts --fileParallelism=false
node --test scripts/database-url-safety.test.mjs
RUSTUP_TOOLCHAIN=1.96.1-aarch64-apple-darwin cargo fmt --all -- --check
RUSTUP_TOOLCHAIN=1.96.1-aarch64-apple-darwin cargo clippy --workspace --all-targets -- -D warnings
RUSTUP_TOOLCHAIN=1.96.1-aarch64-apple-darwin cargo test --workspace
pnpm audit --prod --audit-level low
cargo audit
cargo tree -p multiplayer-runner-desktop --features desktop --target all -i glib
pnpm licenses list --prod
git diff --check
```

An initial attempt to prefix focused pnpm commands with `corepack` failed because `corepack` was not on this shell's PATH; the same commands were immediately rerun with the installed pnpm binary and passed. This is an invocation/environment note, not a product test failure.

## Mandatory document disposition and operational readiness

| Document | Disposition |
| --- | --- |
| `SECURITY.md` | Core prohibitions align with current design, but the vulnerability-reporting contact remains an unverified placeholder (`SECURITY.md:10-22`). **Product-director/user blocker:** enable and read back a real private reporting channel before public release. |
| `docs/security-future-work.md` | Every listed item is dispositioned in this report. Historical labels are not current proof. Keep the document as history; link this audit as the current assessment after merge. |
| `docs/security/runner-security.md` | Primarily a target contract. Outbound-only, keychain, sandbox, network modes, kill/revocation, update signing, and desktop UX are not all implemented. **Runner release blocker.** |
| `docs/security/threat-model.md` | Useful threat register, but several “Mitigate” entries describe aspirations (CSP nonces, AV quarantine, reconciliation, durable revocation, signed updates). Current evidence and residuals in this report supersede blanket closure. |
| `docs/security/rls-policy-matrix.md` | Representative and partially stale: it names helpers/schemas/tables that are not a complete current catalog. Fresh source/catalog tests outrank it. **Documentation blocker:** regenerate from current migrations and mark representative versus enforced rows. |
| `docs/security/incident-response.md` | Contains sensible containment outlines but unstaffed roles and a placeholder for on-call/status/security mailbox (`docs/security/incident-response.md:15-29`, `:78`). Several named feature flags/audit capabilities are not proven. **Operational blocker.** |
| `docs/security/data-retention.md` | Defines intended tiers but no current scheduled cleanup/export/deletion evidence was found. **Privacy/operations blocker.** |
| `docs/operations/backups.md` | Describes provider backup/versioning choices but no current enablement, restore drill, RPO/RTO measurement, or runner recovery proof was obtained. **Operations blocker.** |
| 2026-09-06 audit artifacts | Fourteen findings explicitly dispositioned above. Their completed tests are evidence at their rung, not production/release acceptance. |

## Untested surfaces and residual risk

- GitHub repository security settings were read back without mutation. No Supabase, Vercel, PostHog, Resend, GitHub App, Lemon Squeezy, R2, DNS, firewall, or deployment-provider setting was read or changed through credentials.
- No live billing checkout, signed webhook delivery, portal, cancellation/refund, entitlement reconciliation, or cleanup.
- No production email, recovery flow, account creation, brute force, password spray, OAuth replay, or another-user authorization probe.
- No production PostgreSQL direct access, role-password test, RLS catalog readback, backup restore, PITR, retention job, account deletion/export, or incident exercise.
- No real remote Edge→Rust lease delivery, encrypted secret delivery, process execution, process-tree kill, network sandbox, Git write, draft PR, restart recovery, or cancellation recovery.
- No Windows crash/backup recovery, Linux desktop build/runtime, packaged Tauri UI, keychain/ACL verification, signed updater, or target-platform accessibility/security test.
- No AV/quarantine service for uploaded content and no R2 lifecycle validation.
- No high-volume availability testing; request/event bounds were validated with unit-sized safe probes only.
- No independent-model or human penetration test. All adversarial passes here are same-model Daybreak Blue self-review.

Residual risk is therefore dominated by unverified provider configuration, published database role defaults, billing semantic authority, mutable CI dependencies, stale/unprotected repository branch authority, runner durability/protocol/sandbox incompleteness, and operational readiness. The web application has strong current authorization/RLS/media controls in local evidence, but that does not establish production security or release readiness.

## Ownership and required pre-merge actions

### Product-director/provider owned

- Prove effective Supabase abuse, recovery, redirect, OAuth, session-revocation, and enumeration controls (M-07).
- Coordinate explicit/rotated database role URLs and hosted readback (M-04); no literal fallback in hosted mode.
- Define Lemon Squeezy variant/product/customer/subject reconciliation and lifecycle acceptance (M-03).
- Prove effective PostHog HTTPS host, project access/retention, and minimized production payload.
- Decide text-only/sanitized internal contact forwarding and verify Resend destination/security behavior (L-07).
- Establish Edge durable delivery/cancellation/event recovery, canonical server/Edge/Rust protocol, and sandboxed remote execution before enabling runners (M-06).
- Define Tauri CSP/capabilities and target-platform packaging before desktop release (L-10).
- Staff private reporting, incident response, retention/deletion/export, backups, and restore drills.

### Lucas/user owned approvals or acceptance

- Approve exact `.github/` pin/permissions changes before M-05 can be remediated.
- Confirm and authorize the intended GitHub default/protected branch and required merge controls for M-08.
- Approve any production dependency upgrade before addressing L-09.
- Authorize coordinated schema/provider/database credential rollout for M-04 and FORCE RLS for L-06.
- Explicitly accept any residual item proposed for merge; absence of a response is not acceptance.

### Security PR owned

- Keep the narrow fixes and regression tests green on current main.
- Publish this report and a PR description that names every unresolved blocker.
- Monitor CI/review, fix only in-scope security regressions, and do not merge/deploy.
- Send the product-director handoff only after all blockers are completed or explicitly accepted and the final head is re-reviewed.

## Merge-readiness checklist

- [x] No validated unresolved Critical finding.
- [x] No validated unresolved High finding.
- [x] Every implemented security fix has focused automated evidence.
- [x] Fresh local PostgreSQL and focused RLS evidence exists.
- [x] Web build, Edge tests, Rust fmt/clippy/tests, dependency audit, and secret scan completed locally.
- [x] Final report placeholders replaced with exact code commit, current-source PostgreSQL result, and final current-main drift result.
- [ ] GitHub CI green on the PR head using repository-declared Node 22.
- [ ] No unresolved security review comment or security-sensitive conflict with current main.
- [ ] M-03 billing reconciliation completed or explicitly accepted by Lucas.
- [ ] M-04 database-role defaults/effective hosted credentials completed or explicitly accepted by Lucas.
- [ ] M-05 CI immutable action/toolchain/service-image pinning and permissions completed or explicitly accepted by Lucas.
- [ ] M-06 Edge durability/protocol/runner-release block completed or explicitly confirmed out of the merged/released scope.
- [ ] M-07 Supabase provider controls read back and accepted.
- [ ] M-08 GitHub default/release branch authority corrected and protected, or explicitly accepted by Lucas.
- [ ] L-06 schema FORCE RLS item completed or explicitly accepted.
- [ ] L-07 through L-12 release/operational items completed, excluded from release, or explicitly accepted with owners and dates.
- [ ] Security reporting, incident response, retention/deletion, and backup/restore operational prerequisites completed or explicitly accepted.
- [ ] PR description and this report accurately reflect the final head.

Until every unchecked prerequisite is completed or explicitly accepted, **the PR must not be merged and no director merge/deploy handoff may be sent.**
