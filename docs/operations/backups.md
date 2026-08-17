<!-- generated-by: gsd-doc-writer -->
# Backups

## What to back up

| Data | System | Method |
|------|--------|--------|
| Tenant database | Supabase Postgres | Platform daily backups + point-in-time recovery if enabled |
| Object store | Cloudflare R2 | Versioning or replicate-to-second-bucket |
| Git | GitHub | GitHub is source of truth; do not backup repos into R2 |
| Runner local state | User device | Not backed up by the platform |
| Secrets | Host secret managers | Not stored in the database in plaintext |

<!-- VERIFY: Supabase PITR enabled, R2 replication, backup retention days in production -->

## Database

- Do not rely on a single laptop dump as the production backup.
- After a restore, replay outbox-unprocessed jobs carefully (they may have side effects that already happened). Prefer marking in-flight jobs dead-letter and reconciling GitHub/billing from providers.
- Restored lease plaintext does not exist (hashes only). In-flight runners must re-claim or fail and be re-issued.
- Audit hash chains: if you restore to an earlier snapshot, document the discontinuity.

## Objects

Raw logs and artifacts expire by plan ([data retention](../security/data-retention.md)). Backups do not need to keep expired prefixes. Project covers and release media should follow bucket versioning.

A restore of Postgres without R2 (or the reverse) will produce broken attachment URLs. Restore both to the same timestamp window or run a consistency job.

## Local development

`STORAGE_MODE=local` files live under `.data/` and are gitignored. `pnpm db:reset` may delete them. Do not treat local objects as backups.

## Restore drill

At least once before public beta:

1. Restore a staging database from a production-shaped snapshot with PII scrubbed or from seed-scale synthetic data.
2. Apply migrations newer than the snapshot.
3. Confirm RLS tests pass.
4. Confirm a private project is still not enumerable.
5. Confirm Treasury balances equal the sum of ledger entries.

Record the date of the last successful drill in the ops log.
