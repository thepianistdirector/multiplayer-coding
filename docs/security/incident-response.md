<!-- generated-by: gsd-doc-writer -->
# Incident Response

This runbook covers hosted-platform, runner-fleet, billing, and tenant-isolation incidents. It is written for a small team operating a low-cost beta.

## Severity

| Severity | Examples | Response goal |
|----------|----------|---------------|
| Sev-1 | Tenant data visible across projects; private-project enumeration in production; leaked service-role key; runner remote-code on arbitrary machines | Contain immediately; rotate secrets; public notice if user data leaked |
| Sev-2 | Forged webhook accepted; lease replay; privilege escalation within one tenant; billing grant injection | Contain same day; revoke affected grants/leases |
| Sev-3 | XSS in a markdown path with no confirmed data loss; rate-limit bypass; log redaction miss | Patch in the next release train |
| Sev-4 | Theoretical issue, no exploit path | Track in the threat model |

## Roles

- **Incident lead** — decides severity, coordinates, owns the timeline
- **Engineer on point** — reproduces, patches, deploys
- **Comms** — user-facing status if needed
- **Do not** debug production with the service-role key on a laptop that also runs a Personal Runner against untrusted projects

## Detection sources

- Sentry / structured logs (redacted)
- Webhook lag and signature-failure metrics
- Outbox dead-letter
- RLS test failures in CI
- Runner `REVOKED` / unexpected `LOST` spikes
- User reports via [SECURITY.md](../../SECURITY.md)

## Containment playbooks

### Private-project leak or RLS bypass

1. Disable the offending query path with a feature flag or emergency deploy.
2. Freeze affected projects (`emergency project freeze`) if write amplification is possible.
3. Rotate `SUPABASE_SERVICE_ROLE_KEY` if it left the server boundary.
4. Query audit logs for unauthorized SELECTs; do not dump private message bodies into tickets.
5. Notify affected Organization owners.

### Stolen runner identity or leaked lease

1. Revoke the runner (`REVOKED`); gateway disconnects and refuses new claims.
2. Revoke unused leases for that runner.
3. Mark in-flight runs `CANCELLED` / `LOST` and preserve checkpoints.
4. Rotate `RUNNER_GATEWAY_SIGNING_KEY` if the signing secret leaked.
5. Require re-pairing.

### Forged or replayed webhook

1. Block the endpoint behind signature-only (already required) and rotate `GITHUB_WEBHOOK_SECRET` or `LEMONSQUEEZY_WEBHOOK_SECRET`.
2. Reconcile from the provider API; do not trust unconfirmed cache rows.
3. Quarantine deliveries with invalid signatures for forensics.

### Billing grant injection

1. Pause entitlement application (`feature_flags`).
2. Recompute grants from reconciled provider state.
3. Do not delete project data; clamp new capacity actions.

### Malicious attachment or XSS

1. Quarantine the object key; disable inline render.
2. Tombstone the message.
3. Patch sanitizer; add a regression fixture.

## Evidence

Preserve: request IDs, trace IDs, webhook delivery IDs, lease IDs (not raw tokens), runner IDs, audit hash-chain heads. Do not copy provider tokens, cookies, or private task text into chat.

## Recovery and follow-up

1. Patch, deploy, and run the RLS + protocol regression suites.
2. Update [threat-model.md](threat-model.md) with the closed or newly accepted risk.
3. Rotate any secret that might have been exposed; document rotation in [docs/operations/deployment.md](../operations/deployment.md).
4. Write a short internal timeline. External notice only when user data or runner control was reasonably at risk.

<!-- VERIFY: on-call rotation, status-page URL, security mailbox -->
