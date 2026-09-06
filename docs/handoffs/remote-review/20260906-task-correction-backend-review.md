# Independent review — correction backend R2 recovery

APPROVED: additive frozen `/tmp/tanduna-task-correction-reload-delta.patch` applied over the previously approved R1 in the same isolated review clone. Full R2 backend and wiring reverse-apply checks pass against `/tmp/tanduna-task-correction-backend-r2.patch` and `/tmp/tanduna-task-correction-wiring-r2.patch`. No remaining actionable finding; final UI/GET behavior is still a separate review.

The new `getTaskPublicationCorrectionDraft(actor,slug,{sourcePublicationId,requestKey})` is a read-only operation. It validates the two bounded identifiers, requires current PUBLIC project and existing task.create/proposal.create, and matches origin on project, source, recorded creating actor and request key. It returns the saved draft and its original custom title/findings with created:false, or null if absent. It does not guess title, resubmit creation, require the old source's latest review to match, or infer success from the request key alone. It introduces no provider/mutation/persistence call. Existing create/retry/staged/transaction logic is unchanged.

File lookup returns a cloned matching draft; PG uses the ordinary actor transaction and exact origin predicates. At most one matching operation is created by the existing source-lock/idempotency implementation. PG SQL has no added LIMIT or index; the read is logically scoped to that unique ordinary operation, not a constant-cost or independently SQL-row-capped scan. Malformed manually duplicated origin rows are not a supported new creation path. Returned plan retains the previously reviewed creation bounds.

Independent delta verification:

```
pnpm --filter @multiplayer/server exec vitest run tests/task-publication-corrections.test.ts -t 'recovers a saved operation by key after full reload'
TEST_PG=1 TEST_PG_URL=postgres://postgres@127.0.0.1:55439/tanduna_correction_review_r2_20260906 pnpm --filter @multiplayer/server exec vitest run tests/task-publication-corrections.test.ts -t 'recovers a saved operation by key after full reload'
pnpm --filter @multiplayer/server exec tsc --noEmit
pnpm --filter @multiplayer/web exec tsc --noEmit --incremental false
```

PASS1 selected ordinary recovery case in each backend,8 intentionally unselected in each, both typechecks, full-R2 reverse checks and whitespace check. Fresh local R2 database only. Test creates an actual saved correction with a custom title, advances the source through another fake review, recovers exact saved result/title, checks unchanged record counts, unknown-key null and current capability refusal. No provider was contacted. Logs `/tmp/tanduna-task-correction-review-r2-{file,pg,tsc,web-tsc}.log`. Unchanged exhaustive R1 tests were not rerun; their evidence below remains retained.

R2 backend handoff section read and consistent. Actual confirmation GET showing Open corrected draft after reload must be verified with the forthcoming UI candidate; this backend result does not claim a redirect/navigation test.

## Prior R1 review and evidence — retained

# Independent review — corrected task-plan drafts

APPROVED for the frozen backend copy operation; no actionable finding. Reviewed `/tmp/tanduna-task-correction-backend.patch` (5 paths) plus `/tmp/tanduna-task-correction-wiring.patch` (4 shared integration paths), base `c2e7b350504cf37656a538e92153bcd826a83ef3`, in own isolated `/tmp/tanduna-task-correction-review`. Read `/tmp/tanduna-rejected-plan-revision-proposal.md`, `/tmp/tanduna-task-correction-backend-handoff.md`, complete frozen source/tests and existing snapshot/persistence/draft helpers. Author UI is outside this subject. No source edits by reviewer.

## Contract and preservation

The operation creates editable copies, not corrected/reviewed/published work. It requires an accessible PUBLIC project and existing task.create/proposal.create. A new operation requires SUBMITTED plus CHANGES_REQUESTED, exact source publication/request/snapshot/attempt IDs and canonical equality to the complete expected saved review. Existing binding and current-snapshot comparison includes task content/model/revisions and reviewed poll context, so changed source fields cannot silently feed the copy. FAILED and poll-rejected states are not automatically treated as content-correction approval.

Origin and retry are scoped to project/source/creating actor/request key. Same successful operation is located before checking the current review, allowing a retry after another source review. Its original requested title/review/binding must still match; another input conflicts. Returned draft is the saved draft including later edits or submission state, rather than another clone. Current capability checks still precede retry. No extra digest protocol or inferred latest-source substitution.

Copies use the frozen snapshot, generate fresh task/revision/wave IDs, preserve exact fields/model/CRLF bytes, remap ordered dependencies, preserve V2 wave names/order and V1 unassigned order. New tasks are READY under new DRAFT entries, with no claims/supersession; poll is new DISCUSSION, no advisory/votes/outcome/open time. No source title/task/review/hash/history is modified.

Poll envelope is parsed as canonical JSON context, not copied as displayed prose: original proposalBody, frozen selected option and policy are used. Other alternatives are copied as context from the existing frozen poll option records. Option IDs/proposal association are fresh. Existing selected option stays selected in the new draft. This does not label the alternatives or copied work as newly reviewed. New poll mode follows the existing SNAPSHOT_WEIGHTED creation convention.

Optional server-owned correctionSource is stored in existing draft plan JSON. Draft-save input type excludes it; shared normalizer preserves only current server metadata, ignoring attempted client replacement. Origin retains original findings and source→copy task/wave mapping through editing and new submission. Existing submission still sends ordinary plan fields for a new review.

## Atomicity and limits

File code uses the existing publication-write queue, calculates new records before visible mutation, reauthorizes/rechecks source after awaited preparation, calls existing registered staged persistence and appends only new records in the durable commit callback. It does not replace whole live arrays. Existing file persistence serializes actual saves by path. Failed staged write leaves no visible partial poll/tasks/draft; restart/same-key readback recovers the durable result.

PG uses one ordinary actor transaction, locks the source publication to serialize same-source copy operations, checks existing origin, reads frozen source context, and inserts new poll/options/tasks/draft together. Existing task insert behavior supplies DRAFT entries. A final draft insert failure rolls back the preceding inserts. No migrations, grants/RLS, service write or existing publication/claim/execution gate changes.

Limits are explicit: source/request IDs160 UTF-16 units, request key128, nonblank title200 UTF-16 units, serialized input262,144 bytes, origin524,288 bytes; at most1000 tasks,32 V2 waves and100 poll options. Oversized source reviews may require a rejected-input outcome rather than a copy; no unlimited-size or every-possible-historical-record claim. Bound full-review input is intentional for exact expectations, not a provider call. Unknown extra input is not persisted as origin; origin fields are constructed server-side. Source snapshot remains subject to existing structural/binding checks.

## Independent checks

Node22 and unchanged offline frozen-lockfile dependencies:

```
pnpm --filter @multiplayer/server exec vitest run tests/task-publication-corrections.test.ts -t 'ordinary task publication corrections'
TEST_PG=1 TEST_PG_URL=postgres://postgres@127.0.0.1:55439/tanduna_correction_review_20260906 pnpm --filter @multiplayer/server exec vitest run tests/task-publication-corrections.test.ts -t 'ordinary task publication corrections'
pnpm --filter @multiplayer/server exec tsc --noEmit
pnpm --filter @multiplayer/web exec tsc --noEmit --incremental false
git diff --check
git apply --reverse --check /tmp/tanduna-task-correction-backend.patch
git apply --reverse --check /tmp/tanduna-task-correction-wiring.patch
```

PASS7 file and7 fresh PG tests,1 expected backend-specific skip each; both typechecks and diff checks PASS. Logs `/tmp/tanduna-task-correction-review-{file,pg,tsc,web-tsc}.log`. Only named disposable local DB was created/migrated by existing test helper. Tests use deterministic synthetic review results; no provider was invoked.

Tests cover V1/V2 copy/order/field/model/poll body/options, old publication unchanged, durable draft getters, same-key sequential/concurrent/retry with exact count increments, changed-input conflict, stale binding/attempt/review and invalid title/current-role refusal, origin preservation against client replacement, edit→save→submit PENDING, retry after later source review, hidden staged file records/write failure/restart, and final PG insert rollback followed by successful retry. Full original-record preservation is additionally clear from the mutation paths: only new records are inserted/appended.

Root owns shared wiring integration, combined UI/native-input/readback verification, actual review settings and any release. This review does not approve the ongoing UI subtree or claim a provider pass, corrected acceptance criteria, task publication, production write or broader execution behavior. No broad Auth/RLS/security/runner suites, new dependencies, primary/provider/account/service changes, commits/deployment or delegation were performed.
