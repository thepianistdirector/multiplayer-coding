# Independent followed-publication Home preview review

APPROVED for the bounded R2 source change. Frozen full patch `/tmp/tanduna-followed-activity-r2.patch` (original four-file patch plus `/tmp/tanduna-followed-activity-r2-delta.patch`) against375cb17. Isolated review copy `/tmp/tanduna-followed-activity-review-source`; full reverse-apply check and diff check PASS. No subject/primary edits.

## Findings

No source blocker identified.

- Additional Home reads are bounded to five deduplicated public followed projects, run in parallel, with limit3 per existing published-plan query. No cursor pagination, poll read or background polling is added; response entries are sliced again and output capped at6. The current followed-project order is retained, and the UI states first5ofN coverage when that cap excludes projects.
- Items use the saved publishedAt, frozen approval title, snapshot task count and saved originating proposal ID. They do not substitute creation time, invent activity or imply completed contributions. Existing file/PG published-plan APIs retain their published/provider-pass filters; helper additionally discards mismatched-project, nonpublished and invalid-date rows.
- UI receives a small item DTO (id, projectName, title, href, publishedAt, taskCount), not complete snapshots. Sorting has a stable ID tie break; date formatting uses existing fixed English/UTC formatMoment and ISO datetime rather than relative or locale-dependent freshness.
- Partial failures preserve other projects' entries and render an explicit error/retry link. Total failure differs from a true empty preview; native Reload Home requests fresh data. Empty follows make no extra reads and retain Explore. No new local cache or optimistic activity entry is added.
- Existing saved-follow query remains separate from membership. The ordinary fixture regression demonstrates unfollow removes the project and extra preview reads without joining or altering membership. Existing /app revalidation and HomeHistoryRecovery/layout wiring are byte-unchanged.
- R2 removes only the long implementation-detail paragraph and adjusts its matching test assertion. The section title scopes the content to published plans; limited-project coverage, empty/error facts and retry remain. It does not claim exhaustive activity or globally newest publications.

## Independent verification

Frozen offline install PASS. Exact command:
`pnpm --filter @multiplayer/web exec vitest run tests/followed-project-publications.test.ts -t 'ordinary followed project published plan preview'`

R1:8PASS; final R2:8PASS at2026-09-06 02:33UTC. Final log `/tmp/tanduna-followed-activity-r2-review-tests.log`. These include bounded query calls, frozen metadata, partial/total failure and fresh retry, truthful empty/coverage output, and ordinary saved follow/unfollow behavior. No broad suite or provider call.

Author's final R2 build/browser rerun and root's integrated fixture/runtime checks were still underway when this review finished. Moving author build artifacts were not inspected or treated as final evidence. This is source and focused-test approval, not an independent320px/SSR/hydration/unfollow-browser acceptance claim. Root must retain actual final render/navigation/failure-recovery evidence before release, including the preexisting Home history behavior.

No schema, controls, provider configuration, production data, dependency versions or account state changed. No production mutation, new provider/model invocation, broad Auth/RLS/security/runner suite or delegation occurred. Only an isolated review checkout and review artifacts were written.
