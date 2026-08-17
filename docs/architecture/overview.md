<!-- generated-by: gsd-doc-writer -->
# Architecture Overview

MULTIPLAYER is a layered, adapter-based system. Postgres is the durable source of truth for tenant data and state machines. The hosted web app coordinates community work. Local Personal Runners and organization-owned Project Runners execute agents. GitHub remains authoritative for code. Large artifacts live in object storage. Runner traffic is isolated on a dedicated WebSocket gateway.

The design optimizes for a low-cost beta and an orderly path to scale. Interfaces are replaceable; implementations are not prematurely distributed.

## System context

```mermaid
graph TD
    User[Human contributor] --> Web[Next.js web app]
    User --> Runner[Personal or Project Runner]
    Web --> Supabase[Supabase Postgres + Auth + RLS]
    Web --> Realtime[Supabase Realtime chat/presence]
    Web --> R2[Cloudflare R2 objects]
    Web --> Billing[Lemon Squeezy]
    Web --> GH[GitHub App]
    Edge[Cloudflare Worker + Durable Objects] --> Supabase
    Edge --> R2
    Runner -->|outbound WSS only| Edge
    Runner --> Codex[Local Codex / simulated adapter]
    Runner --> LocalGit[Local git and gh]
    LocalGit --> GH
    GH -->|webhooks| Web
    Billing -->|webhooks| Web
```

## Why this split

- **Postgres** holds tenant data, state machines, entitlements, and audit.
- **Supabase Auth + RLS** enforce tenancy end to end.
- **Supabase Realtime** is sufficient and cheap for chat and presence at initial scale.
- **Runner output is bursty.** Isolate it behind a Cloudflare Worker + Durable Object gateway with WebSocket hibernation.
- **R2** stores attachments, compressed raw logs, screenshots, and artifacts so they never become Postgres rows.
- **GitHub** is the code host. MULTIPLAYER caches enough for a responsive UI and never pretends to be more authoritative.
- **Provider credentials stay on the runner device.**

## Replaceable interfaces

| Interface | v1 implementation | Later option |
|-----------|-------------------|--------------|
| `RealtimeTransport` | Supabase Broadcast/Presence | Durable Object project rooms if measured limits require it |
| `ObjectStore` | R2 (S3-compatible); local disk in `STORAGE_MODE=local` | Any S3-compatible store |
| `BillingProvider` | Lemon Squeezy; `BILLING_MODE=mock` | Alternate merchant of record |
| `AgentAdapter` | Codex + simulated adapter | Additional local providers |
| `RunnerExecutionBackend` | Native Codex sandbox; optional Docker for Project Runners | Future container/cloud |
| `JobQueue` | Postgres transactional outbox | Cloudflare Queues |
| `AnalyticsSink` | Internal events | Optional PostHog |

Do not move all chat into Durable Objects until load tests justify it.

## Monorepo

pnpm workspaces + Turborepo. Node.js `>=20.11.0`. Package manager `pnpm@10.0.0`.

```text
apps/web                 Next.js App Router
apps/edge                Cloudflare Worker + Durable Objects
apps/runner-desktop      Tauri shell over the same core
crates/runner-cli        Headless runner CLI (Rust)
crates/runner-core       Rust state machine and security core
crates/runner-protocol   Signed manifest / lease types
crates/codex-adapter     Codex app-server / CLI
crates/sandbox           Local isolation policies
packages/domain          State machines, capabilities, visibility
packages/contracts       Zod / OpenAPI / event envelopes
packages/db              Drizzle schema and repositories
packages/auth            Session and capability helpers
packages/github          GitHub App client and webhook normalization
packages/billing         Provider adapter and entitlement engine
packages/storage         Object-store adapter
packages/realtime        Transport abstraction
packages/ui              Design system
supabase/migrations      Authoritative SQL including RLS
```

TypeScript: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, no implicit `any`.

Web stack: Next.js App Router, React Server Components where appropriate, Server Actions for first-party forms, versioned Route Handlers for runner/webhook APIs, Tailwind + CSS-variable tokens, Radix primitives customized (not default shadcn look), Zod, React Hook Form, TanStack Query, TanStack Virtual, Zustand only for ephemeral UI, `next-intl`.

## Authority boundaries

| Concern | Authority |
|---------|-----------|
| Repos, branches, commits, PRs, reviews, checks, releases | GitHub |
| Community, memberships, roles, proposals, tasks, slots, pledges, manifests, leases, runner events, entitlements, credits, reputation | MULTIPLAYER (Postgres) |
| Model credentials, local GitHub tokens, SSH keys, browser cookies | Runner device only |
| Raw logs and large artifacts | R2 (or local object dir in mock mode) |

## Request paths

1. **Browser page / Server Action** — session cookie, RLS-backed query or mutation, outbox row in the same transaction.
2. **Runner HTTP `/api/v1/runner/*` and `/api/v1/runs/*`** — device credential + signatures, not a browser cookie.
3. **Webhooks `/api/webhooks/github` and `/api/webhooks/lemonsqueezy`** — signature verify, persist delivery, enqueue side effects.
4. **Runner WebSocket** — JWT or short-lived runner token, Durable Object per active run or Build Room partition.

## Local mock modes

Complete product flows must run without paid credentials:

| Variable | Local value |
|----------|-------------|
| `GITHUB_MODE` | `mock` |
| `BILLING_MODE` | `mock` |
| `STORAGE_MODE` | `local` |
| `AUTH_MODE` | `local` |
| `PERSISTENCE_MODE` | `file` |

## Related documents

- [Data model](data-model.md)
- [Realtime](realtime.md)
- [Runner](runner.md)
- [GitHub](github.md)
- [Billing](billing.md)
- [Deployment](deployment.md)
