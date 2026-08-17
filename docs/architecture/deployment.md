<!-- generated-by: gsd-doc-writer -->
# Deployment Architecture

v1 is a low-cost split: Vercel (or equivalent) for the Next.js app, Supabase for Postgres/Auth/Realtime, Cloudflare for the runner gateway and R2, Lemon Squeezy for billing. Local mock modes replace every paid dependency.

```mermaid
flowchart TB
    subgraph EdgeCDN
      Vercel[Vercel Next.js]
      CF[Cloudflare Worker + Durable Objects]
      R2[Cloudflare R2]
    end
    subgraph Data
      SB[Supabase Postgres + Auth + Realtime]
    end
    subgraph External
      GH[GitHub App]
      LS[Lemon Squeezy]
      Email[Resend]
    end
    Users[Browsers] --> Vercel
    Runners[Local runners] --> CF
    Vercel --> SB
    Vercel --> R2
    CF --> SB
    CF --> R2
    GH --> Vercel
    LS --> Vercel
    Vercel --> Email
```

## Targets

| Component | Target | Config |
|-----------|--------|--------|
| Web | Vercel (Next.js App Router) | `apps/web` |
| Runner gateway | Cloudflare Workers + Durable Objects | `apps/edge` |
| Objects | Cloudflare R2; local disk in `STORAGE_MODE=local` | `packages/storage` |
| Database / Auth / chat realtime | Supabase | `supabase/` |
| Billing | Lemon Squeezy | `packages/billing` |
| Email | Resend | notification templates |
| Runner binaries | GitHub Releases with signed-update scaffolding | `crates/runner-cli`, `apps/runner-desktop` |

<!-- VERIFY: production hostnames, Vercel project, Cloudflare account, Supabase project ref -->

## Environment groups

See `.env.example` for the canonical list. Groups:

- App (`NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_APP_URL`, `APP_ENV`)
- Supabase (`NEXT_PUBLIC_SUPABASE_URL`, anon key, service role, `DATABASE_URL`, pooler)
- GitHub App
- Cloudflare / R2 / runner gateway
- Lemon Squeezy variants
- Email
- Image design workflow (`IMAGE_GENERATION_ENABLED=false` by default)
- Observability (Sentry, OTEL, PostHog — all optional)
- Security (`APP_ENCRYPTION_KEY`, `AUDIT_HASH_KEY`, `CRON_SECRET`, `INTERNAL_API_SECRET`)

Fail fast on missing required **production** variables. Allow local mock mode for optional integrations. Never expose server secrets with `NEXT_PUBLIC_`.

## CI/CD

GitHub Actions (to be added under `.github/workflows/`) must run:

- install / cache
- format, lint, TypeScript
- Rust fmt / clippy / test
- unit tests
- database migration and RLS tests
- integration tests
- production web build
- edge worker build
- runner build matrix
- Playwright E2E, accessibility, controlled visual regression
- dependency review, secret scan, CodeQL
- container scan where applicable
- signed release scaffolding for the runner

Preview environments for pull requests when credentials permit. Do not deploy the application when required migrations are missing or incompatible.

## Caching rules

- Public project pages: cache with tag-based invalidation
- Private routes: uncached / `no-store` unless safely scoped
- Never proxy large file bodies through Next.js when a signed direct upload is possible
- Connection pooling suitable for serverless

## Observability

Structured JSON logs, trace IDs across web, DB job, edge gateway, runner, and GitHub events. Sentry and OTEL behind configuration. Health endpoints. Metrics for runner gateway, webhook lag, outbox backlog, RLS latency, storage/retention.

Redact: authorization headers, cookies, provider tokens, API keys, GitHub tokens, private message bodies, raw code unless in a protected artifact, local filesystem paths beyond a safe relative workspace path.

## Related operations runbooks

- [Local development](../operations/local-development.md)
- [Deployment](../operations/deployment.md)
- [Database migrations](../operations/database-migrations.md)
- [Backups](../operations/backups.md)
- [Runner releases](../operations/runner-releases.md)
- [Webhook reconciliation](../operations/webhook-reconciliation.md)
- [Cost controls](../operations/cost-controls.md)
