# Independent review — frozen legacy task supersession backend

APPROVED for the bounded planning-closure implementation. No blocking source or ordinary functional finding. This is not production approval, an execution-revocation claim, or a replacement for root integration/runtime reproduction.

Reviewed complete `/tmp/tanduna-task-supersession.patch` (14 paths) against base `625960e9d50b626bd2d4c983f1414d9c968c1222` in own clone `/tmp/tanduna-task-supersession-review`. Read author handoff and existing capability, publication-pass, mutation and transaction helpers. Patch applied cleanly; final reverse-apply check and diff whitespace check pass. No author or primary source edits, new dependencies, provider actions, production configuration/data, delegated work, or broad Auth/RLS/security/runner suite.

## Source conclusions

- Input is copied before awaited work, exact top-level/expected fields are required, reason preserves whitespace/CRLF and accepts 1–2000 Unicode codepoints, IDs are bounded. Expected model requirements retain exact prior content and array order for CAS; new model constraints are not imposed on the saved expected record. Invalid/null shapes are refused. Supersession compares revision ID, revision hash, prior BACKLOG/READY status and model requirement together.
- Existing `task.create` authority is used. The file implementation rechecks current PUBLIC project and project/org roles synchronously after awaited reads; SQL uses project OWNER/ADMIN/MAINTAINER or ORG_OWNER/ORG_ADMIN, matching the existing capability map. The PG wrapper uses the ordinary actor transaction/pool; its narrow definer function repeats current role/project checks under row locks. No existing table grant, RLS policy or service-pool write is added or expanded. New app-role execution grant is limited to the guarded function; trigger execution is revoked from PUBLIC.
- Eligibility requires current unclaimed BACKLOG/READY, explicit legacy entry without publication assignment, no frozen publication snapshot containing the old task, and no stored pledge/run/slot/manifest history. Checks happen before the single closure write. Claim/closure race uses existing current-state claim checks in file mode and the same task row lock in PG. This review does not assert exclusion against future execution APIs or every concurrent history-creation API; those APIs remain unchanged and outside this packet.
- Replacement is loaded in the same project and must be PUBLISHED with publishedAt, bound provider PASSED evidence (scope, request ID and snapshot hash), a DECIDED_APPROVED poll, exact approved option, and matching frozen snapshot project/proposal/option. SQL conditions match the existing file provider-pass predicate. Readable, fixture-only, merely reviewed, rejected or unrelated plans cannot supply approval.
- Success writes only CANCELLED plus a small immutable annotation containing the frozen replacement identity/title and original task references. No title, instruction, model, revision/hash, creation timestamp, publication entry, replacement snapshot or history record is rewritten. It does not mark work DONE or retroactively review the old instructions. Exact repeat returns the saved record, including first actor/time; alternative reason/target or stale expectations conflict. Current project/capability checks still apply to retries.
- Later ordinary instruction/model edits check `requireNotSuperseded` after awaited work/current task locking. PG trigger prevents alteration/removal of an existing supersession and covered instruction/status/claim fields. The new nullable column has no default/backfill; old absent metadata normalizes to null in file hydration/persistence, PG mapping and task summaries. Summary reads carry only the annotation and do not add per-task plan lookups.
- Brief includes explicit “Superseded, not completed,” the preserved reason, frozen replacement title, replacement poll/publication and original instructions. Its existing fenced-content helper preserves instruction/reason text. Public readback remains behind existing ordinary task getters. No web UI source was part of this review.

## Independent verification

Used unchanged frozen offline dependencies and Node22 at `/home/codex/tanduna-work/node-v22.23.2-linux-x64/bin`, plus existing pnpm in `/opt/founderos-tools/bin`.

```
pnpm --filter @multiplayer/server exec vitest run tests/task-supersession.test.ts -t 'ordinary legacy task supersession'
TEST_PG=1 TEST_PG_URL=postgres://postgres@127.0.0.1:55439/tanduna_supersession_review_20260906 pnpm --filter @multiplayer/server exec vitest run tests/task-supersession.test.ts -t 'ordinary legacy task supersession'
pnpm --filter @multiplayer/server exec tsc --noEmit
pnpm --filter @multiplayer/web exec tsc --noEmit --incremental false
git diff --check
git apply --reverse --check /tmp/tanduna-task-supersession.patch
```

PASS: file 11 tests, 2 PG-only skips; PG 12 tests, 1 file-only skip; both typechecks; both diff checks. Logs `/tmp/tanduna-task-supersession-review-{file,pg,server-tsc,web-tsc}.log`. Existing PG concurrent-client-query deprecation warning appeared and was retained; it did not fail the run.

The named ordinary tests exercise actual AppContract wrappers with synthetic local publication-review transcripts: create/submit/review/open/approve a replacement, close the old task, read public detail/list/brief, preserve content and publication metadata, reload file persistence, retry/conflict, stale full expectations, current claims and a claim/closure race, history refusal, Unicode/input limits, post-await file model change, PG final-write rollback, and migration over existing rows. No actual review provider was contacted. The run-history refusal case also retains an old pledge, so that test alone does not independently isolate the run predicate; the explicit run lookup was verified in both source implementations. This is not a blocker or broader execution claim.

Fresh local database `tanduna_supersession_review_20260906` was created/migrated by the existing test helper. Separate read-only readback script `/tmp/tanduna-task-supersession-review-readback.cjs`, output `/tmp/tanduna-task-supersession-review-readback.json`, confirms 0040 in `_migrations`, nullable jsonb/no default, exact SQL source bodies for both new functions, and expected function mode/search paths. The populated-upgrade test compares every existing task row excluding the added field, confirms all new fields null, and rolls the local setup transaction back. Final database contains the last synthetic fixture's two tasks with null supersession. Production was not inspected or changed.

## Integration limits

This approval is ordinary planning closure and preservation only. Existing file host `saveApp`/`persistDatabase` must be awaited before transport/UI success; no generalized file disk-failure rollback is introduced. Existing execution/runner/lease entrypoints remain unchanged and must not be represented as revoked or prevented by this change. Root owns migration rollout, combined source/build/browser verification and production evidence. No source correction requested.
