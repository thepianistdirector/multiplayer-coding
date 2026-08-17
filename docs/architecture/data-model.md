<!-- generated-by: gsd-doc-writer -->
# Data Model

Supabase Postgres is the durable system of record. Drizzle provides typed server access. **SQL migrations are authoritative**, including RLS, indexes, functions, triggers, and constraints.

UUID primary keys unless an external natural key is required.

## Schemas

| Schema | Contents |
|--------|----------|
| `public` | Client-visible RLS-protected tables and safe views |
| `private` | Webhook deliveries, encrypted integration metadata, outbox, billing-provider internals, signing-key metadata, service-only tables |
| `audit` | Optional append-only audit partitions |

Never expose the service-role key to clients.

## Entity map

```mermaid
erDiagram
    profiles ||--o{ project_members : joins
    profiles ||--o{ organization_members : joins
    organizations ||--o{ projects : owns
    organizations ||--o{ organization_members : has
    projects ||--o{ channels : has
    projects ||--o{ proposals : has
    projects ||--o{ tasks : has
    projects ||--o{ build_slots : has
    projects ||--o{ runners : uses
    tasks ||--|{ task_revisions : versions
    task_revisions ||--o{ agent_pledges : signed_for
    agent_pledges ||--o| execution_manifests : accepted_as
    execution_manifests ||--o{ execution_leases : issues
    execution_leases ||--o| execution_runs : claimed_by
    execution_runs ||--o{ run_events : emits
    projects ||--o{ github_repository_links : connects
    github_repositories ||--o{ github_pull_requests : caches
    billing_accounts ||--o{ subscriptions : pays
    plans ||--o{ plan_entitlements : defines
    projects ||--o| project_treasuries : has
    build_jams ||--o{ build_jam_projects : includes
```

## Identity and profiles

- `profiles` — `username` is case-insensitively unique and checked against a reserved-name list
- `profile_skills`, `profile_links`, `user_settings`, `user_blocks`, `user_mutes`, `user_devices`

## Organizations

- `organizations`
- `organization_members`
- `organization_invites`
- `organization_role_templates`
- `organization_policies`

## Projects

- `projects`
- `project_members`
- `project_invites`
- `project_follows`
- `project_categories`, `project_category_links`
- `project_needs`, `project_links`
- `project_settings`
- `project_contribution_terms`

Important `projects` columns:

| Column | Notes |
|--------|-------|
| `id` | Durable internal ID; slugs may change |
| `organization_id` | Nullable |
| `owner_user_id` | Required |
| `slug` | Unique within a namespace |
| `name`, `tagline`, `description_markdown` | |
| `visibility` | `PUBLIC \| UNLISTED \| PRIVATE` |
| `kind` | `OPEN_SOURCE \| COMMUNITY_JAM \| PRIVATE_COMMERCIAL` |
| `status` | `DRAFT \| ACTIVE \| PAUSED \| ARCHIVED` |
| `license_spdx` | Nullable according to kind |
| `cover_object_key` | |
| `primary_repository_id` | |
| `created_at`, `updated_at`, `archived_at` | |

Visibility rules: `packages/domain/src/visibility.ts`. Private projects return generic not-found to unauthorized viewers.

## Channels and communication

- `channels`, `channel_permissions`
- `messages` — client idempotency nonce, soft delete, edit history, sanitized markdown + plain text, author type `HUMAN \| AGENT \| SYSTEM`, thread root, reply reference, keyset `(created_at, id)`, search vector
- `message_edits`, `message_reactions`, `message_mentions`, `message_attachments`
- `thread_subscriptions`, `channel_read_states`
- `presence_sessions` only if durable presence metadata is needed

## Proposals and decisions

- `proposals`, `proposal_revisions`, `proposal_options`, `proposal_votes`
- `proposal_comments` or a linked channel thread
- `proposal_decisions`, `proposal_resource_summaries`

Store immutable revisions and the exact revision used for a vote or decision.

## Tasks and build slots

- `tasks`, `task_revisions`, `task_acceptance_criteria`
- `task_dependencies`, `task_assignments`
- `task_labels`, `task_label_links`
- `build_slots`, `build_slot_participants`, `build_slot_tasks`

Statuses: see [state machines](../product/state-machines.md). Enforce Active Build Slot quota transactionally when entering `ACTIVE`, `PAUSED`, or `IN_REVIEW`.

## Agents, runners, pledges, executions

- `project_agents`
- `runners`, `runner_pairing_codes`, `runner_capability_snapshots`, `runner_policies`
- `resource_pledges`, `agent_pledges`
- `execution_manifests`, `execution_leases`, `execution_runs`
- `run_events`, `run_checkpoints`, `run_artifacts`, `run_log_chunks`

Execution manifests are immutable canonical JSON: version, task ID and revision ID, revision hash, project ID, repository identity, base SHA, allowed/prohibited paths, required tests, command policy, network policy, secret references by opaque ID only, max wall-clock, max attempts, checkpoint interval, expected artifacts, authorizing user, accepted pledge, timestamp, SHA-256 digest, platform signature.

Leases are single-use, short-lived, revocable, and stored only as secure hashes server-side.

## GitHub integration

- `github_installations`, `github_repositories`, `github_repository_links`
- `github_webhook_deliveries`, `github_sync_cursors`
- `github_pull_requests`, `github_pull_request_reviews`, `github_review_threads`
- `github_check_runs`, `github_releases`

Cached rows are not more authoritative than GitHub. Store external IDs, update timestamps, ETags where useful, and last-sync status. Live in `private` where tokens or raw deliveries are involved.

## Billing and entitlements

- `billing_accounts`, `billing_customers`
- `subscriptions`, `subscription_items`
- `plans`, `plan_entitlements`, `entitlement_grants`
- `capacity_passes`, `quota_usage`
- `billing_webhook_deliveries` (private)

## Treasury and sponsorship

- `project_treasuries`, `credit_accounts`, `credit_ledger_entries`
- `sponsorships`, `sponsorship_allocations`, `bounties`

Ledger is append-only. Integer micro-units. Internal unit `BUILD_CREDIT`. No withdrawal endpoint.

## Build Jams

- `build_jams`, `build_jam_sponsors`, `build_jam_tracks`, `build_jam_rules`
- `build_jam_registrations`, `build_jam_projects`
- `build_jam_teams`, `build_jam_team_members`
- `build_jam_submissions`, `build_jam_judges`, `build_jam_scores`
- `build_jam_entitlement_grants`

## Notifications, moderation, audit

- `notifications`, `notification_preferences`
- `moderation_reports`, `moderation_actions`, `content_flags`
- `rate_limit_events` or external counters
- `audit_events`, `outbox_events`, `feature_flags`

Audit events are append-only and may be hash-chained. Required events: role changes, invitations, visibility changes, repository connection, task revision/approval, pledge accept/revoke, lease create/claim/revoke, runner register/revoke, billing/entitlement changes, Treasury adjustments, moderation, security policy changes, exports.

## Required indexes

- All foreign keys used by RLS
- Partial index on active Build Slots by project
- Partial index on active runs by project and runner
- `(channel_id, created_at desc, id desc)` for messages
- `(project_id, status, updated_at desc)` for tasks, proposals, runs, and PR caches
- Unique idempotency indexes for messages, webhooks, leases, and provider events
- GIN on search vectors; trigram for project/user search where justified
- Unread counters; entitlement expiry and active grants

Document `EXPLAIN ANALYZE` results for critical queries against realistic seed volume when migrations exist.

## Search

Postgres full-text first. Public entities: projects, profiles, needs, public tasks/quests, public proposals, releases, Build Jams. Private search is tenant-scoped through RLS and separate query paths. Encapsulate behind a service interface. Do not add a search cluster until measured need.

Trending score (abuse-resistant): unique active contributors, accepted contributions, release activity, proposal participation, meaningful follows, Build Room viewers, recency decay. Cap repeated events per user/project. Store score inputs for audit. Do not reward raw message volume.

## RLS

Enable RLS on every tenant-bearing public table. Helper functions:

- current user ID
- active project membership
- project capability
- organization capability
- public-project visibility
- sponsored access
- channel access
- audit visibility

Avoid recursive policies. `SECURITY DEFINER` only where reviewed, with a safe `search_path`, public execute revoked when appropriate.

See [RLS policy matrix](../security/rls-policy-matrix.md).
