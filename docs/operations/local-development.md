<!-- generated-by: gsd-doc-writer -->
# Local Development

Complete automated-run UX must work without paid credentials. Use mock adapters and the simulated Codex provider. Real Codex, GitHub App, Lemon Squeezy, R2, and Resend integrations stay implemented and documented; they are optional locally.

## Prerequisites

- Node.js `>= 20.11.0`
- pnpm `10.0.0` (workspace `packageManager`)
- Rust toolchain (stable) for the runner
- Docker (recommended) if you run local Supabase or a Project Runner container backend
- Git; `gh` optional unless you exercise the real Personal Runner Git path

## One-command application flow

```bash
pnpm install
pnpm dev:services
pnpm db:reset
pnpm seed
pnpm dev
```

| Step | Script | Purpose |
|------|--------|---------|
| Install | `pnpm install` | Workspace dependencies |
| Services | `pnpm dev:services` (`scripts/dev-services.mjs`) | Local Supabase or file-persistence stand-ins, object dir, mock webhook listener |
| Database | `pnpm db:reset` (`scripts/db-reset.mjs`) | Apply migrations from zero; wipe local data |
| Seed | `pnpm seed` (`scripts/seed.mjs`) | Demo users, projects, Jam, mock GitHub/billing fixtures |
| Web | `pnpm dev` | `turbo dev --filter=@multiplayer/web` |

Additional scripts from the root `package.json`:

```bash
pnpm dev:all          # all workspace dev tasks
pnpm build
pnpm test
pnpm test:unit
pnpm test:integration
pnpm test:e2e
pnpm lint
pnpm typecheck
pnpm format
pnpm format:check
pnpm rust:check
pnpm generate:design  # optional; needs OPENAI_API_KEY
```

## Runner

```bash
pnpm runner:dev
cargo run -p runner-cli -- pair
```

`pnpm runner:dev` starts the CLI against the local gateway using the **simulated** adapter. Pairing opens or prints a short-lived code that the web app at `/app/runners` accepts.

The Tauri desktop shell is optional and is not required for headless Project Runners.

## Mock modes (required for zero-credential local)

Set these in `.env` (see `.env.example`):

```text
GITHUB_MODE=mock
BILLING_MODE=mock
STORAGE_MODE=local
AUTH_MODE=local
PERSISTENCE_MODE=file
IMAGE_GENERATION_ENABLED=false
NEXT_PUBLIC_APP_NAME=MULTIPLAYER
```

| Variable | Local value | Effect |
|----------|-------------|--------|
| `GITHUB_MODE` | `mock` | Fixture installations, PRs, checks, releases; signed mock webhooks |
| `BILLING_MODE` | `mock` | Fixture checkout, grants, Capacity Pass, failed-payment states |
| `STORAGE_MODE` | `local` | Objects under gitignored `.data/` instead of R2 |
| `AUTH_MODE` | `local` | Password/email login for seed accounts without hosted Supabase Auth providers |
| `PERSISTENCE_MODE` | `file` | Allows domain/integration tests and offline scripts to run against file fixtures when Postgres is down |

Production must **not** accept these values.

## Demo accounts

Created by `pnpm seed`. Password for all: `password123`.

| Email | Role in seed |
|-------|----------------|
| `alice@local.test` | Builder |
| `bob@local.test` | Maintainer of Neon Colony |
| `founder@local.test` | Owner of the Project Aster Organization |
| `sponsor@local.test` | Sponsor |
| `moderator@local.test` | Platform moderator |

Seed projects: Neon Colony, LocalMind, Autonomous Cyber Range, Pixel Commons, Orbital Maps, and private **Project Aster**. Seed Jam: **Agentic Game Jam 2026**. Demo content is marked as development-only.

## Environment variables

Copy `.env.example` to `.env`. Representative groups (full list in the example file):

- App: `NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_APP_URL`, `APP_ENV`
- Supabase: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `DATABASE_POOLER_URL`
- GitHub App: `GITHUB_APP_ID`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET`
- Cloudflare / R2 / gateway: `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `R2_*`, `RUNNER_GATEWAY_URL`, `RUNNER_GATEWAY_SIGNING_KEY`
- Billing: `LEMONSQUEEZY_*`
- Email: `RESEND_API_KEY`, `EMAIL_FROM`
- Image design: `OPENAI_API_KEY`, `OPENAI_IMAGE_MODEL`, `IMAGE_GENERATION_ENABLED`
- Observability: `SENTRY_DSN`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `POSTHOG_KEY`, `POSTHOG_HOST`
- Security: `APP_ENCRYPTION_KEY`, `AUDIT_HASH_KEY`, `CRON_SECRET`, `INTERNAL_API_SECRET`

Fail fast on missing required production variables. Never put server secrets in `NEXT_PUBLIC_*`. Redact secrets from diagnostic output.

## Troubleshooting

- **Services script missing or empty:** Phase 0 scaffolding is still landing. You should still be able to install workspace packages and run `@multiplayer/domain` unit tests via `pnpm test:unit` once tests exist.
- **Port conflicts:** Supabase local typically uses 54321–54323; Next.js 3000; runner gateway a dedicated local port from `.env`. Change only in `.env`.
- **Auth failures:** Confirm `AUTH_MODE=local` and that you ran `pnpm seed`. Demo emails use the `.test` TLD on purpose.
- **Private Project Aster visible while logged in as Alice:** That is a bug. Log out and confirm Explore/search/OG hide it. See scenario C.
- **Runner cannot pair:** Check `RUNNER_GATEWAY_URL`, that the gateway process is up (`pnpm dev:services` or the edge worker), and that the pairing code has not expired.
- **Want real Codex:** Keep mock GitHub/billing if you like; point the runner at the real Codex adapter. Do not paste Codex tokens into `.env` on the web app.
- **Image generation skipped:** Expected when `OPENAI_API_KEY` is absent. UI is built from tokens in [visual QA](../product/visual-qa.md).

## Related

- [Contributing](../../CONTRIBUTING.md)
- [Database migrations](database-migrations.md)
- [Deployment](deployment.md)
