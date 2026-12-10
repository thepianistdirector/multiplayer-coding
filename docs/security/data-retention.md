<!-- generated-by: gsd-doc-writer -->
# Data Retention

Retention is an entitlement, not a single global constant. Cleanup jobs must be idempotent and must not delete data required for authorization or billing disputes.

## Classes

| Class | Store | Default free project | Boost | Scale | Notes |
|-------|-------|----------------------|-------|-------|-------|
| Tenant rows (projects, members, tasks, proposals, messages metadata) | Postgres | Until account/project deletion | Same | Same | Soft-delete first |
| Message bodies | Postgres | Until tombstone + project deletion | Same | Same | Edits retained for moderation |
| Normalized run events | Postgres | 30 days | 90 days | 365 days | Plan entitlement |
| Raw logs / artifacts / screenshots | R2 or local | 7 days | 30 days | 90 days | Compressed chunks |
| Checkpoints | Postgres metadata + object | Follow raw artifact tier | | | No provider credentials |
| Attachments | R2 | Until project quota/deletion | | | 25 MB max file on free |
| Webhook deliveries (private) | Postgres | 30 days after success; 90 days on failure | | | Needed for reconciliation |
| Billing provider IDs / invoices | Postgres private | Life of billing account + legal minimum | | | No card numbers |
| Audit events | Postgres / audit schema | 365 days minimum | 365+ | 365+ | Append-only; hash chain |
| Analytics events | Internal | No private names, paths, or message text | | | |
| Pairing codes / lease tokens | Hash only | Until expiry + short grace | | | Never store plaintext |
| Local runner worktrees | Device | Runner retention policy | | | Platform cannot see them |
| Local runner embedded DB | Device | Until revoke / uninstall | | | Encrypted sensitive metadata |

## Deletion and export

- User-initiated account deletion: schedule anonymization of profile, revoke runners, remove memberships, tombstone messages, keep audit rows with user ID hashed.
- Project archive: stops quota consumption; data remains readable to authorized members.
- Project hard-delete (owner + grace): remove objects by prefix; keep audit summary.
- Export scaffolding: owner can request a project export; large artifacts stay as signed URLs, not email attachments.

Emails must not include private task or message content unless the user opted into a template designed for it.

## Cleanup jobs

Outbox jobs:

- artifact cleanup by retention tier
- expired Build Jam entitlement grants (expire grants, do not delete projects)
- expired pairing codes and leases
- raw log lifecycle on R2
- trending-score input windows

Never store base64 blobs in Postgres. Compress text logs before object upload.

## Local mock mode

`STORAGE_MODE=local` writes objects under a gitignored `.data/` prefix. `pnpm db:reset` may wipe local objects together with the database. Demo accounts and seed projects are development-only.

See [cost controls](../operations/cost-controls.md) for quota meters that prevent unbounded retention cost.
