<!-- generated-by: gsd-doc-writer -->
# ADR 0006 — R2 for Artifacts

- **Status:** Accepted
- **Date:** 2026-08-16

## Context

Chat attachments, covers, raw run logs, screenshots, test reports, and audit exports are large and high-churn. Storing them in Postgres is expensive and blows up backups. Proxying bodies through Next.js adds cost and timeouts.

## Decision

Use **Cloudflare R2** through an S3-compatible `ObjectStore`.

- Private buckets or prefixes
- Server-created object keys
- Short-lived signed upload and download URLs
- Size, MIME, checksum, and extension validation
- Per-project quota tracking
- Lifecycle deletion by retention entitlement
- No inline rendering of dangerous active content
- Antivirus scanning hook and quarantine state (mocked locally)

`STORAGE_MODE=local` writes to a gitignored directory for development.

Normalized milestone events stay in Postgres. Raw streams are compressed chunks in object storage.

## Consequences

- Restores must consider DB + object consistency.
- Retention jobs are part of cost control.
- Image transforms only through a safe path.
- Future S3-compatible providers can replace R2 without domain changes.
