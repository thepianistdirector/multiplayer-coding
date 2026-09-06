# Independent public campaign content backend review

Disposition: **APPROVED for bounded backend integration. No actionable source finding.** Independent ordinary file/Postgres tests, fresh migration application/readback, and typecheck pass. This does not approve UI/MCP work, production migration/deployment, or broader control claims.

## Frozen subject and isolation

Reviewed `/tmp/tanduna-campaign-content.patch` based on `b3e2b69` in own isolated `/tmp/tanduna-campaign-content-review`. Applied the normal nine-file patch; reverse-apply check and `git diff --check` pass. Root's concurrent UI/MCP work and primary checkout were not used as review subjects or edited. Existing dependency versions were installed from the offline frozen lockfile with scripts disabled; no added dependency/version, provider call, production request or delegated work.

Changed paths: `packages/server/src/{app.ts,contract.ts,index.ts,project-campaign-mutation.ts,project-campaign-write.ts}`, `packages/server/src/pg/{app.ts,project-campaign-write.ts}`, `packages/db/migrations/0039_project_campaign_content_write.sql`, `packages/server/tests/project-campaign-write.test.ts`.

## Complete contract and data-flow review

The AppContract and both backend wrappers add one operation, `updateProjectCampaignContent(actorId, projectSlug, {expected,content})`. Both snapshots must contain exactly descriptionMarkdown, storySections and links. No title/slug/visibility/owner/license/cover/task/billing mutation is accepted. New input validation preserves exact meaningful whitespace, CRLF, Unicode and array order, distinguishes null from empty arrays, permits an empty description and explicit clears, rejects missing/extra fields, non-HTTP(S) links, unsupported Unicode text and excessive individual/aggregate content. Description is at most100000 codepoints; at most20 sections (heading160/body20000),20links (label120/URL2048); aggregate text at most300000 UTF8 bytes. Expected snapshots retain shape validation without new-authoring length limits, allowing legacy over-limit content to be replaced/cleared.

File backend resolves the optional existing cover before the synchronous commit region. After the await it rereads the current project, checks current visibility and existing role sources, compares the complete current content snapshot, and mutates only the three content fields. The parser creates fresh arrays/objects, and returned content is cloned. Existing cover key/alt and unrelated project facts remain. The delayed-cover concurrent-save test falsifies a stale-overwrite implementation and passes.

Postgres uses the ordinary `withActor(ctx.pool, actorId)` path and existing visible-project/get-capability helpers, not the service pool. New guarded function locks the PUBLIC project row, checks the same existing project.configure role sources, validates both snapshot shapes/new content bounds, compares JSONB containing the exact three current values, and updates only those columns. JSON object-key ordering is irrelevant in both backends; array/text order remains significant. SQL NULL and JSON null mapping matches getter snapshots; empty arrays remain arrays. Stale content becomes CONFLICT, validation remains INVALID_INPUT, and the existing transaction wrapper rolls back on failure. Optional cover resolution runs after commit from returned row data, without holding the write lock. This remains a full-content compare-and-swap contract, not an independent numeric revision counter.

The migration is additive and changes no existing table grants, row policies, columns or unrelated function. Its only new permission is EXECUTE on the narrow function for app_user after revoking PUBLIC execution. Existing capability consistency is preserved: project OWNER/ADMIN or organization OWNER/ADMIN supply project.configure; MAINTAINER does not. No ownerUserId/platform-admin shortcut is introduced. The runtime tests cover an allowed ADMIN and denied MAINTAINER; organization-role equivalence was inspected in source, not claimed as a new runtime matrix. PUBLIC restriction is explicit in both implementation paths. No broad Auth/RLS/security suite or unrelated control program was run.

## Independent verification

Commands used Node22 PATH `/home/codex/tanduna-work/node-v22.23.2-linux-x64/bin:/opt/founderos-tools/bin:$PATH` from the isolated review checkout:

1. `pnpm --filter @multiplayer/server exec vitest run tests/project-campaign-write.test.ts -t 'ordinary public campaign content authoring'` — **7 passed,1 skipped**. The skip is the Postgres-specific trigger rollback case. Log `/tmp/tanduna-campaign-content-review-file-test.log`.
2. `TEST_PG=1 TEST_PG_URL=postgres://postgres@127.0.0.1:55439/tanduna_campaign_review_20260906 pnpm --filter @multiplayer/server exec vitest run tests/project-campaign-write.test.ts -t 'ordinary public campaign content authoring'` — **7 passed,1 skipped**. The skip is the file-only delayed cover case. Log `/tmp/tanduna-campaign-content-review-pg-test.log`.
3. `pnpm --filter @multiplayer/server exec tsc --noEmit --incremental false` — **PASS**, exit0. Log `/tmp/tanduna-campaign-content-review-typecheck.log`.

Fresh reviewer-owned database `tanduna_campaign_review_20260906` was created and migrated by the existing test helper; no existing database was reset. Tests independently cover write/readback, exact text/order, clearing to[] and null, unrelated facts/cover-alt preservation, simultaneous editors with exactly one winner, stale/reordered expected snapshots, invalid later fields without partial writes, legacy large-content clearing, Unicode/byte limits, permitted editor/ordinary denial, and backend-specific delayed-save/trigger rollback behavior.

Additional read-only fixture check `/tmp/tanduna-campaign-content-review-readback.cjs` confirms migration0039 exists in `_migrations`, the installed function body exactly matches frozen SQL, and the last forced AFTER UPDATE failure left all three campaign columns at their initial values. Result `/tmp/tanduna-campaign-content-review-readback.json`: PASS. The fixture and evidence remain available for root reproduction.

## Limits and next gate

Root should reproduce material functional evidence on its integrated candidate and apply the exact reviewed migration through its separately authorized release process. No root UI/MCP schema, rendering, public readback, runtime upload/storage behavior, or production state is validated by this backend review. Existing local cover-serving limits remain; the mutation does not add cover upload or change cover fields. A successful source/test review does not imply migration0039 is applied in production or that new content has been published.
