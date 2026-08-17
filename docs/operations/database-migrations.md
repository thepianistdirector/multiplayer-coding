<!-- generated-by: gsd-doc-writer -->
# Database Migrations

SQL migrations under `supabase/migrations/` are authoritative. Drizzle may generate typed schemas and candidate SQL; checked-in SQL including RLS, indexes, functions, triggers, and constraints is what CI applies.

## Rules

1. Every migration is a reviewed artifact.
2. Do not deploy the app when required migrations are missing or incompatible.
3. Prefer expand/contract: add columns/tables, backfill, switch reads, then drop.
4. Enable RLS in the same migration that creates a tenant-bearing public table. A table without RLS must not ship.
5. Helper functions used by policies ship before the policies.
6. Idempotency unique indexes ship with the tables they protect (messages, webhook deliveries, leases, provider events).
7. Do not rewrite committed migrations that have run in shared environments. Add a follow-up.

## Local

```bash
pnpm db:reset
pnpm seed
```

`pnpm db:reset` applies all migrations from zero and wipes local data. It is the supported path after pulling migration changes.

When Supabase CLI is used directly:

```bash
supabase start
supabase db reset
supabase migration new descriptive_name
```

## CI

CI must:

- apply migrations to an empty Postgres
- run RLS matrix tests
- fail if Drizzle schema and SQL drift (once the check exists)
- refuse production deploy on migration failure

## Rollback strategy

- **Safe:** revert the application to a version compatible with the new schema (expand/contract).
- **Forward fix:** add a new migration that corrects data or tightens a policy.
- **Last resort:** restore from backup ([backups.md](backups.md)) to a point before a destructive migration. This is an incident, not a routine deploy step.

Never drop `audit_events` or `credit_ledger_entries` in a down migration. Never un-hash lease or pairing-code columns.

## Schemas

| Schema | Migrations must |
|--------|-----------------|
| `public` | RLS + grants for `authenticated` / `anon` only as specified in the [RLS matrix](../security/rls-policy-matrix.md) |
| `private` | No grants to `anon` or `authenticated` |
| `audit` | Insert for service role; select for `audit.view` |

## Seed versus migrations

Seed (`pnpm seed`) is not a migration. Plans, default entitlements, reserved usernames, and demo content belong in seed or a clearly marked data migration. Demo accounts must not run in production.
