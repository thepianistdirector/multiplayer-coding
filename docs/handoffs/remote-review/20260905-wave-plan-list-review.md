# Published wave plans and QA22 wave projection — independent review

Decision: APPROVED for integration of these additive deltas. No blocking source defect found. This remains separate from published R15 and requires root's integrated roadmap/UI/release verification.

Subjects: `/tmp/tanduna-wave-plan-list.patch` (8 files atop the previously approved 17-file named-wave backend) and `/tmp/tanduna-wave-qa22-summary.patch` (one existing QA22 PG task-page file). Applied normally in `/tmp/tanduna-named-waves-independent`; its QA22 baseline modules came from committed R15 `369ccca`. No original author subject, primary or release edits.

## Source review

- `listPublishedTaskPlans` is additive and leaves existing publication reads/mutations unchanged. File uses publicationHasProviderPass; SQL expresses the same existing status/evidence-kind/scope/request-ID/hash checks, plus PUBLISHED and a non-null published timestamp. Predicates precede SQL LIMIT. Pending, reviewed-only, rejected and fixture evidence records stay excluded even for maintainers; existing project/publication read scope is retained.
- Results reuse existing TaskPublication mapping and retain exact immutable V1/V2 requests. No preparation draft content or inferred cross-plan wave ordering is returned. File results are cloned.
- Default 10 and bounds 1–25 apply in both backends. Descending published timestamp plus descending byte-ordered ID produce stable tied-time traversal; the exclusive keyset predicate agrees with that ordering. Fetching limit+1 determines nextCursor without loading the complete PG collection.
- Cursor is versioned and bound to project/limit. Malformed, foreign and changed-limit cursors reset to the first page. A valid anchor beyond the oldest record returns an empty terminal page, not reset=true; the API promises no total count or Previous cursor. The roadmap should provide a first/latest-page link when a cursor is present and avoid describing every empty continuation as a project with no published plans. This is a UI integration requirement, not a claim of all QA22 task-list recovery semantics.
- The QA22 delta only projects the matching frozen wave from schemaVersion2 and maps {id,name,position}. V1/unassigned summaries return null. It restricts lookup to returned task IDs and changes no count/filter/cursor/availability/limit SQL. Names come from the immutable publication, never the mutable preparation draft.
- Limits bound publication records, not total nested task count or response bytes. Each result contains its existing full snapshot. Separate page requests are not an immutable database snapshot under concurrent changes. No whole-platform pagination/performance claim is supported.

## Independent evidence

Node 22.23.2, existing locked dependencies:

- `pnpm --filter @multiplayer/server exec vitest run tests/published-task-plans.test.ts -t 'ordinary published task plan listing'`: file 1/1 PASS.
- Same exact command with TEST_PG=1 and own local database `tanduna_wave_plans_independent_20260905`: PG 1/1 PASS.
- The ordinary journey asserts empty list, separate V1/V2 plans, exact frozen readback, tied timestamp pagination, pending/reviewed/rejected/fixture exclusion, malformed/foreign cursor reset, result bound, and QA22 wave agreement with task detail/legacy null.
- `pnpm --filter @multiplayer/server exec tsc --noEmit`: PASS.
- `git diff --check`: PASS.

No real provider, browser, production, broader Auth/RLS/security suite or deployment action was performed. Root's actual V2 review→vote→publish evidence is separate and was not reproduced here. Root owns the new UI, worker rollout, integrated tests, migration/release and live verification.
