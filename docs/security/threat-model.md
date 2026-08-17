<!-- generated-by: gsd-doc-writer -->
# Threat Model

Maintain this document as implementation evolves. Controls are requirements, not aspirations. A control is closed only when tests or runbooks prove it.

## Trust boundaries

| Boundary | Inside | Outside |
|----------|--------|---------|
| Browser | Session cookie, public/anon data allowed by RLS | User machine, extensions |
| Next.js server | Service role, encryption keys, provider secrets | Browser |
| Supabase Postgres | Tenant rows, RLS | Direct SQL from clients using only anon/authenticated roles |
| Runner device | Codex tokens, local GitHub credentials, SSH, worktrees | Hosted platform |
| Edge gateway | Connection metadata, lease delivery, event fanout | Runner filesystem |
| GitHub | Repos, PRs, checks | MULTIPLAYER cache |
| Lemon Squeezy | Payment instruments | MULTIPLAYER ledger |

The hosted platform must not receive or store: ChatGPT session cookies, Codex authentication tokens, Personal Runner API keys, SSH private keys, local GitHub credentials, browser credentials, unrestricted filesystem access.

## Threat register

| ID | Category | Component | Severity | Disposition | Mitigation |
|----|----------|-----------|----------|-------------|------------|
| T-01 | Information disclosure | Private projects | High | Mitigate | RLS + generic not-found; no OG/search/autocomplete leak. Tests prove non-enumeration. |
| T-02 | Information disclosure | Tenant tables | High | Mitigate | RLS on every tenant-bearing public table; capability helpers; no service-role in clients. |
| T-03 | Remote code abuse | Runner | Critical | Mitigate | Outbound-only WS; exact manifest + platform signature; policy; sandbox; no silent downgrade. |
| T-04 | Tampering | Task bait-and-switch | High | Mitigate | Immutable revision hash; invalidate pledges and unused leases on execution-relevant edits. |
| T-05 | Credential exfiltration | Runner / logs | Critical | Mitigate | Credentials never uploaded; secret redaction; lease secrets in memory only; no home/SSH/cookie access. |
| T-06 | Malicious repo / deps | Workspace | High | Mitigate | Isolated worktree; restricted network modes; denied destructive commands; no host mounts. |
| T-07 | Spoofing | GitHub / billing webhooks | High | Mitigate | HMAC/signature verify before parse; delivery-ID idempotency; replay windows. |
| T-08 | Replay | Execution leases | High | Mitigate | Hashed single-use tokens; runner-bound; short claim window; `LEASE_REPLAY`. |
| T-09 | XSS | Chat / markdown / diffs | High | Mitigate | Sanitize markdown; no raw HTML; CSP with nonces; safe diff renderer. |
| T-10 | SSRF | Previews / URLs | High | Mitigate | Allowlisted fetch; no server-side fetch of arbitrary user URLs without a proxy policy. |
| T-11 | Malware | Attachments | High | Mitigate | MIME/size/checksum validation; no inline active content; AV hook + quarantine (mocked locally). |
| T-12 | Abuse | Spam / brigading / votes | Medium | Mitigate | Rate limits; contribution modes; vote eligibility; trending caps; moderation queue. |
| T-13 | Elevation | Roles / IDOR | High | Mitigate | Capability checks on every mutation; UUID IDs; RLS; tests for billing-admin ≠ chat. |
| T-14 | Fraud | Billing webhooks | High | Mitigate | Signature + reconcile against provider; mock fixtures for tests. |
| T-15 | Supply chain | Runner updates | High | Mitigate | Signed-update scaffolding; min-version endpoint; revoke on `UPDATE_REQUIRED`. |
| T-16 | Log leakage | Observability | Medium | Mitigate | Redaction list; no private message bodies in third-party analytics. |
| T-17 | DoS | Chat / runners / webhooks | Medium | Mitigate | Per-IP/user/project/action limits; batching; hibernation; bounded pagination. |
| T-18 | Reputation gaming | Profiles | Medium | Mitigate | Outcomes only; no self-accept without independent evidence; reverse on revert-for-abuse. |
| T-19 | Enumeration | Error messages / timing | Medium | Mitigate | Generic `Not found` for private/unlisted unauthorized; `PRIVATE_PROJECT` internal only. |
| T-20 | Privilege | Compromised runner | High | Mitigate | Revocation polling; kill switch; lease revoke; no push to protected default branch. |

## Hosted application controls

- Strict RLS and capability authorization
- CSP with nonces where needed
- Safe markdown, HTML sanitization, no raw user HTML by default, output encoding
- Secure cookies, CSRF defense, origin validation
- Webhook HMAC, idempotency, replay windows
- Rate limits by IP, user, project, and action
- Abuse throttles for project creation, invites, messages, votes, runner pairing
- Secure headers, server-only secrets, environment validation
- Audit logs for sensitive actions
- Secret redaction, dependency and secret scanning
- Backup/restore documentation

## Privacy of private projects

Private projects must be absent from public search, public profiles without consent, Open Graph metadata, error messages to unauthorized users, analytics payloads containing names/content, public activity feeds, and URL autocomplete APIs.

## Domain error codes that must not leak

`packages/domain/src/errors.ts`: `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `QUOTA_EXCEEDED`, `INVALID_STATE`, `INVALID_INPUT`, `LEASE_REPLAY`, `MANIFEST_MISMATCH`, `PROVIDER_LIMIT`, `PRIVATE_PROJECT`.

External API error envelope uses machine-readable codes without internal stack traces or private identifiers. Unauthorized private-project access is presented as not-found.

## Related

- [Runner security](runner-security.md)
- [RLS policy matrix](rls-policy-matrix.md)
- [Incident response](incident-response.md)
- [Data retention](data-retention.md)
