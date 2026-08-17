<!-- generated-by: gsd-doc-writer -->
# Webhook Reconciliation

GitHub and Lemon Squeezy are external authorities. MULTIPLAYER stores deliveries and a cache, then reconciles.

## Shared rules

1. Verify signature **before** parsing business data.
2. Persist `delivery_id` (or provider equivalent) with a unique index.
3. Return 2xx quickly after durable persist; process side effects from the outbox.
4. Idempotent handlers: a replay is a no-op.
5. Invalid signature: 4xx, no persist of a trusted row, metric increment.
6. Admin retry UI for dead-letter outbox jobs.

Endpoints:

```text
POST /api/webhooks/github
POST /api/webhooks/lemonsqueezy
```

## GitHub

Handled events: installation, installation_repositories, repository, push, issues, issue_comment, pull_request, pull_request_review, pull_request_review_comment, pull_request_review_thread, check_run, check_suite, workflow_run (if used), release.

Reconciliation job:

- For each `github_repository_links` row, compare `updated_at` / ETag / last delivery time
- Pull missing PRs, reviews, checks, releases
- Never overwrite GitHub with cached MULTIPLAYER fields
- Surface sync health and last webhook receipt on `/p/[slug]/settings/integrations`

Issue ↔ task mapping is optional and bidirectional-safe: neither side silently overwrites the other.

`GITHUB_MODE=mock` injects signed fixture deliveries through the same handler.

## Lemon Squeezy

Handled conceptually: subscription created/updated/cancelled, payment success/failure, one-time Capacity Pass purchase.

Reconciliation job:

- Fetch subscription and order state from the provider (or mock store)
- Rebuild `entitlement_grants` from provider + promotional + Jam + Capacity Pass rows
- Do not take the client's plan name
- Failed payment enters grace; expiry of grace clamps new capacity actions without deleting data

`BILLING_MODE=mock` posts locally signed fixtures.

## Outbox drain

Schedule: Vercel Cron, Supabase scheduled function, or `pnpm dev:services` locally.

Jobs include GitHub reconciliation, billing reconciliation, notifications, retention cleanup, Jam grant expiry, reputation projection.

Backoff: exponential with jitter. Dead-letter after a bounded number of attempts. Trace ID on every job.

## Failure modes

| Symptom | Action |
|---------|--------|
| Signature failures spike | Rotate secret; check endpoint URL; do not disable verification |
| Deliveries persist, side effects missing | Drain outbox; inspect dead-letter |
| Cache newer than GitHub | Trust GitHub; refetch |
| Grant does not match invoice | Pause grants; recompute from provider |
| Duplicate PR comments | Handler not idempotent — fix before retrying the backlog |

See [GitHub architecture](../architecture/github.md) and [billing architecture](../architecture/billing.md).
