<!-- generated-by: gsd-doc-writer -->
# Cost Controls

v1 is designed so the platform does **not** pay for user model inference. Personal Runners use local Codex authentication or an API key on the device. Project Runners use organization-owned credentials on the organization machine. Image generation is a development workflow (`IMAGE_GENERATION_ENABLED=false` in production).

## Implemented controls

- Plan-based storage quotas and per-file size limits
- Raw log retention by plan (7 / 30 / 90 days)
- Direct-to-R2 (or local) signed uploads; no large bodies through Next.js
- Compressed event chunks; normalized milestones only in Postgres
- Batched WebSocket events; Durable Object hibernation while idle
- Email digesting (never one email per runner event)
- Rate limits and project-creation throttles
- Archive behavior that frees ownership quota
- Public page caching; private routes uncached
- Feature flags for expensive functions
- Project-level usage dashboard and platform admin cost indicators

## Forbidden unbounded paths

Guard against:

- unlimited attachment upload
- storing every token/event as a database row
- one email per activity event
- per-message image generation
- rendering repository contents through the platform unnecessarily
- unbounded webhook retries
- global fanout for private room events
- expensive offset pagination
- long-running serverless HTTP requests
- always-awake WebSocket compute

## Meters to expose

- owned active projects
- external Active Builder projects
- sponsored slots
- Active Build Slots
- concurrent local runs
- repositories
- attachment storage
- retention tier
- Build Jam temporary grants

Do not invent token usage for ChatGPT-authenticated Codex runs. Show wall-clock duration, attempts, events, and provider-reported usage only when reliable.

## Local development cost

Mock modes incur no third-party spend. `STORAGE_MODE=local` writes to disk. `pnpm generate:design` is the only command that should call a paid image API, and only when `OPENAI_API_KEY` is set.

## When to scale components

Move chat off Supabase Realtime only after measured limits. Replace the Postgres outbox with Cloudflare Queues only after drain lag is a real problem. Do not add a search cluster until full-text + trigram is insufficient.

See [ADR 0008](../adr/0008-no-managed-compute-v1.md) and [entitlements](../product/entitlements.md).
