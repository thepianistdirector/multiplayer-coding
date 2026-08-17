# Auditor 04 — Database / RLS / tenancy

**Area:** Database / RLS / tenancy  
**Overall:** SEC-01 and plan 01-01 fail: the running product is a JSON file store, Drizzle/Postgres are unused, and the single SQL migration leaves most tenant tables without RLS, policies, helpers, or matrix tests.

Claims in `docs/architecture/data-model.md` and `docs/security/rls-policy-matrix.md` describe a full Supabase model. Reality is `supabase/migrations/0001_init.sql` (14 tables, one SELECT policy) plus `packages/server/src/models.ts` (in-memory/JSON).

## SQL totals

- 14 tables
- RLS enabled: 5 (`projects`, `project_members`, `tasks`, `agent_pledges`, `execution_runs`)
- Policies: **1** (`projects_select`)
- Schemas `private` and `audit` are empty stubs
- **Drizzle:** none. No `pgTable`, no `drizzle-orm` in any `package.json`. Plan 01-01 unimplemented.

## Table inventory (compressed)

Class is SQL-first when both exist.

| Required table (§13.2) | Class | Notes |
| --- | --- | --- |
| `profiles` | EXISTS_NO_RLS | Analog `users` in file. No reserved-name constraint. `is_platform_admin` world-readable if PostgREST grants apply |
| `profile_skills`, `profile_links`, `user_settings`, `user_blocks`, `user_mutes` | MISSING | |
| `user_devices` | MISSING | File analog `sessions` is not the 13.2 device table |
| `organizations`, `organization_members` | EXISTS_NO_RLS | `billing_account_id` has no FK |
| `organization_invites`, `organization_role_templates`, `organization_policies` | MISSING | |
| `projects` | EXISTS_WITH_RLS | SELECT only. Slug is **global** unique. Policy omits invitees and platform admin |
| `project_members` | STUB | RLS enabled, **0 policies** (deny-all for non-bypass) |
| `project_invites`, `project_follows` | FILE_ONLY | |
| `project_categories`, `project_category_links`, `project_needs`, `project_links`, `project_settings`, `project_contribution_terms` | MISSING | |
| `channels`, `messages` | FILE_ONLY | No ACL, no tsvector, no thread/reply |
| `message_edits`, `message_reactions`, `message_mentions`, `message_attachments`, `thread_subscriptions`, `channel_read_states`, `channel_permissions` | MISSING | |
| `proposals`, `proposal_votes` | FILE_ONLY | No revisions/options/decisions/summaries |
| `tasks` | STUB | RLS on, 0 policies. Revision blob inlined |
| `task_revisions`, `task_acceptance_criteria` | FILE_ONLY (inlined) | |
| `task_dependencies`, `task_assignments`, `task_labels` | MISSING | |
| `build_slots` | EXISTS_NO_RLS | No `task_id` FK |
| `runners` | EXISTS_NO_RLS | Exposes `public_key` |
| `agent_pledges` | STUB | RLS on, 0 policies |
| `execution_manifests` | FILE_ONLY | |
| `execution_leases` | EXISTS_NO_RLS | `token_hash` unique; no `project_id` |
| `execution_runs` | STUB | RLS on, 0 policies |
| `run_events` | FILE_ONLY | |
| All `github_*` except thin PR/release caches | MISSING / FILE_ONLY | No webhook deliveries, installs, sync cursors |
| Billing tables except `entitlement_grants`, `credit_accounts`, `credit_ledger_entries` | MISSING | Those three exist with **no RLS** |
| All `build_jam_*` | FILE_ONLY or MISSING | No SQL jam tables |
| `notifications`, `moderation_*`, `audit_events` | FILE_ONLY / MISSING | `audit` schema empty |

## RLS gaps

Tenant tables without RLS if migration is applied with default grants: `profiles` (includes `is_platform_admin`), `organizations`, `organization_members`, `build_slots`, `runners` (`public_key`), `execution_leases` (`token_hash`), `entitlement_grants`, `credit_accounts`, `credit_ledger_entries`.

Helpers: only `is_project_member` exists (`SECURITY DEFINER`). Missing: `current_user_id`, `has_project_capability`, `has_org_capability`, `is_public_project`, `can_view_project`, `has_channel_access`, `is_sponsored_builder`, `can_view_audit`. No `REVOKE ALL ON FUNCTION … FROM PUBLIC`. No `FORCE ROW LEVEL SECURITY`.

Sole policy:

```sql
create policy projects_select on projects for select using (
  (visibility = 'PUBLIC' and status <> 'DRAFT')
  or owner_user_id = auth.uid()
  or public.is_project_member(id)
);
```

TS `canViewProject` includes invitees and platform admin — SQL and app disagree.

App-layer oracles: `PRIVATE_PROJECT` vs `NOT_FOUND` distinct codes; `joinCommunity` on a known private ID throws `FORBIDDEN` / “Private projects require an invitation”.

## Index gaps

Present: `build_slots_active_idx`, `tasks_project_status_idx` (wrong time column; no `updated_at`), `projects_name_trgm`.

Missing vs 13.3: FKs used by RLS, active-runs partial, messages keyset, GIN search vectors, username trigram, entitlement expiry, `credit_ledger_entries(account_id)`, idempotency uniques.

## Test gaps

`rls.test.ts` is a **regex** on the migration file, not Postgres. CI never starts Postgres or applies SQL. `docs/operations/database-migrations.md` claims CI must apply migrations and fail on Drizzle drift. CI does none of that.

## File vs Postgres

`PERSISTENCE_MODE` is parsed and never read. Web always `createFileBackedApp`. `pnpm db:reset` only `rm`s `.data`. `pnpm seed` writes `.data/app.json`. Optional Docker Postgres starts if `START_POSTGRES=1`; nothing connects or migrates.

**Works only in file mode:** the entire product. **Works in Postgres:** nothing.

## Gaps for plan

| Pri | Gap | Acceptance | Phase |
| --- | --- | --- | --- |
| P0 | No Drizzle, no applied migrations | Drizzle matches SQL; `db:reset` applies migrations; user-scoped role | 1 / 01-01 |
| P0 | Tenant tables lack RLS/policies | Every public tenant table has RLS + CRUD policies; `FORCE ROW LEVEL SECURITY` | SEC-01 |
| P0 | Helpers 8/9 missing | All 13.4 helpers; PUBLIC execute revoked | 01-01 |
| P0 | No Postgres RLS matrix | pgTAP or equivalent as anon/authenticated/service-role | SEC-01 |
| P0 | `PERSISTENCE_MODE=postgres` is dead | Setting postgres uses DATABASE_URL | 01-01 |
| P0 | Private-project oracles | Always generic not-found; no `PRIVATE_PROJECT` on the wire | PROJ-03 |
| P1 | Phase 1 tables missing | profile_*, user_*, org invites, project_invites, settings | 1 |
| P1 | Channels/messages RLS | `has_channel_access`; nonce unique | 2 |
| P1 | Slot quota one transaction | Concurrent test cannot exceed entitlement | 3 |
