<!-- generated-by: gsd-doc-writer -->
# Deployment Runbook

Architecture: [docs/architecture/deployment.md](../architecture/deployment.md). Do not deploy the application when required migrations are missing or incompatible.

## Preconditions

1. CI green: format, lint, typecheck, unit, integration/RLS, web build, edge build, rust checks.
2. Migrations reviewed and applied to the target Supabase project (or migrate-then-deploy in one pipeline).
3. Production environment variables present; mock modes (`GITHUB_MODE=mock`, `BILLING_MODE=mock`, `AUTH_MODE=local`, `PERSISTENCE_MODE=file`) **disabled**.
4. `STORAGE_MODE` is the production object store (`r2`), not `local`.
5. GitHub App installed on the intended organizations; webhook URL points at the production `/api/webhooks/github`.
6. Lemon Squeezy webhook URL points at `/api/webhooks/lemonsqueezy`.
7. Runner gateway URL published; `RUNNER_GATEWAY_SIGNING_KEY` set on both web and worker.

<!-- VERIFY: production URLs for web, gateway, Supabase, R2 bucket name, GitHub App slug -->

## Deploy order

1. Apply database migrations (`supabase db push` or the documented CI job). See [database-migrations.md](database-migrations.md).
2. Deploy the Cloudflare Worker / Durable Objects (`apps/edge`) so runners do not pair to a stale protocol.
3. Deploy the Next.js app to Vercel (or equivalent).
4. Smoke: `/` (public), `/auth/sign-in`, a public project page, webhook health, gateway health.
5. Confirm cron/outbox drain is scheduled (`CRON_SECRET` protected).

## Environment validation

The process must fail fast if required production secrets are missing: Supabase URL + service role, `DATABASE_URL`, `APP_ENCRYPTION_KEY`, `AUDIT_HASH_KEY`, webhook secrets, gateway signing key. Optional: Sentry, PostHog, OpenAI image model, web push.

Never ship `SUPABASE_SERVICE_ROLE_KEY` to the browser.

## Rollback

1. Vercel: redeploy the previous successful deployment for `apps/web`.
2. Cloudflare: roll the worker back to the previous version; Durable Object compatibility must be protocol-backward-compatible or you must also pin runners via `runner-min-version`.
3. Database: **do not automatically revert a forward-only data migration**. Follow [database-migrations.md](database-migrations.md). Prefer expand/contract.
4. If a bad entitlement grant shipped, pause grant application with a feature flag and reconcile from Lemon Squeezy.

## Feature flags

Use `feature_flags` for expensive or incomplete surfaces (custom domains, web push, managed-compute placeholders, image generation). Flags default off in production.

## Post-deploy checks

- RLS suite against the staging clone
- GitHub webhook ping
- Lemon Squeezy webhook ping (or mock replay in staging)
- Pair a staging runner and claim a staging lease
- Private project slug returns not-found to an anonymous curl
- No seed demo accounts (`alice@local.test`, etc.) exist in production

## Secret rotation

Rotate independently: Supabase service role, `APP_ENCRYPTION_KEY` (requires re-encrypt job), `AUDIT_HASH_KEY` (starts a new chain segment), GitHub App private key + webhook secret, Lemon Squeezy webhook secret, R2 keys, `RUNNER_GATEWAY_SIGNING_KEY` (runners must re-pair if identity certs are bound to it), `CRON_SECRET`, `INTERNAL_API_SECRET`.

Record rotations in the incident or ops log. See [incident-response.md](../security/incident-response.md).
