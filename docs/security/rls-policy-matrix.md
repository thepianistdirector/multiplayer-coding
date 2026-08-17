<!-- generated-by: gsd-doc-writer -->
# RLS Policy Matrix

Enable Row Level Security on every tenant-bearing table in `public`. The `private` schema is service-role only. The `audit` schema is append-only for privileged readers.

Helper functions (small, indexed, non-recursive):

| Function | Purpose |
|----------|---------|
| `current_user_id()` | Auth UID or null |
| `is_project_member(project_id)` | Active membership |
| `has_project_capability(project_id, capability)` | Role → capability |
| `has_org_capability(org_id, capability)` | Org role → capability |
| `is_public_project(project_id)` | `PUBLIC` and not `DRAFT` |
| `can_view_project(project_id)` | Public or member/owner/invitee |
| `has_channel_access(channel_id)` | Project view + channel ACL |
| `is_sponsored_builder(project_id, user_id)` | Active sponsorship grant |
| `can_view_audit(project_id)` | `audit.view` |

`SECURITY DEFINER` only where reviewed, `search_path` pinned, `PUBLIC` execute revoked when appropriate.

## Visibility rules

Implementation reference: `packages/domain/src/visibility.ts`.

| Viewer | PUBLIC non-draft | UNLISTED | PRIVATE | DRAFT |
|--------|------------------|----------|---------|-------|
| Anonymous | View public projection | Not found | Not found | Not found |
| Authenticated non-member | View public projection | Not found unless invitee | Not found unless invitee | Not found unless owner |
| Member / owner | Full authorized view | Full authorized view | Full authorized view | Owner/admin only |
| Platform admin | View (audited) | View (audited) | View (audited) | View (audited) |

Search enumeration: private and unlisted rows appear only for authorized authenticated viewers. Public search uses `isDiscoverablePublicly`.

Unauthorized private access throws internal `PRIVATE_PROJECT` and is rendered as HTTP not-found.

## Table matrix (representative)

Legend: A = anon SELECT where public; M = member with capability; S = service role; — = deny.

| Table | SELECT | INSERT | UPDATE | DELETE |
|-------|--------|--------|--------|--------|
| `profiles` | Public columns anyone; private settings owner only | Owner row via trigger on signup | Owner | Service / deleted-account job |
| `projects` | `can_view_project` | Authenticated + owner quota | `project.configure` | Soft-archive only |
| `project_members` | Members of viewable project; hide private roster from non-members | `project.invite` / accept invite | `project.manage_roles` | `project.manage_roles` |
| `project_invites` | Inviter, invitee, `project.invite` | `project.invite` | Inviter / invitee | Inviter / admin |
| `channels` | `has_channel_access` | `project.configure` | `project.configure` | Soft-delete admin |
| `messages` | `has_channel_access` | `channel.write` + membership | Author (edit) / moderator tombstone | Soft-delete only |
| `proposals` / `tasks` / `build_slots` | `can_view_project` (public subset for public projects) | Matching create capabilities | State machine + capability | Soft-cancel |
| `agent_pledges` | Project maintainers + pledging user | Pledging builder | Server/state machine | — |
| `execution_manifests` | Maintainer, runner owner, `audit.view` | Service after accept | Immutable | — |
| `execution_leases` | Service / hashed lookup by runner | Service | Service (claim/revoke) | — |
| `execution_runs` / `run_events` | `can_view_project` + run visibility | Runner credential / service | Server | — |
| `runners` | Owner; project sees only runners contributed to that project | Pairing flow | Owner / revoke | Revoke |
| `github_*` cache | `can_view_project` for linked public data | Service | Service | Service |
| `github_webhook_deliveries` | — | Service | Service | Service |
| `subscriptions` / `billing_*` | `billing.manage` on subject | Service | Service | — |
| `credit_ledger_entries` | `treasury.view` | Service (append-only) | — | — |
| `notifications` | Recipient | Service | Recipient (read state) | Recipient archive |
| `moderation_reports` | Reporter + platform mods | Authenticated | Mods | — |
| `audit_events` | `audit.view` | Service (append-only) | — | — |
| `outbox_events` | — | Service | Service | Service |
| `build_jams` public fields | Anyone for published jams | Platform/sponsor admin | Same | Soft |

Private schema (`github_webhook_deliveries` raw payloads, billing provider internals, signing keys, encrypted integration metadata): no grants to `anon` or `authenticated`.

## Required automated tests

- A user cannot infer a private project's existence (search, slug probe, OG, error body, autocomplete)
- An unlisted project is inaccessible without valid access
- A public member cannot change protected project state
- A builder cannot manage billing
- A billing admin cannot read private chat unless separately authorized
- A revoked member immediately loses access
- Service-only tables are never exposed through the public API
- Concurrent Build Slot activation cannot exceed entitlement

## Indexing for RLS

Every column used in helper predicates (project_id, user_id, channel_id, status, visibility) must be indexed. Partial indexes on active memberships and active slots are required. Avoid wrapping columns in functions inside policy predicates.
