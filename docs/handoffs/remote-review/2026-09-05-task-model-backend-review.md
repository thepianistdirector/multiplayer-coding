# Ordinary backend review — 2026-09-05

Subject: detached `42df2305d05cc00cd089945b2630d39cec8cbf1e` in `/home/codex/tanduna-work/backend-review`. Primary and review source were not edited. Dependencies installed offline with the frozen lockfile.

Verdict: **APPROVE the bounded ordinary backend and final migration 0033 slice.** No ordinary backend defect found in the reviewed claim/release, requirement persistence, summary, or saved-brief paths. **REQUEST CHANGES for the web model-editor concurrency promise**, separately reported below; this is not approval of the complete release candidate or deployed runtime.

The review deliberately excluded cyber/security work, authentication/RLS investigation, security assertions, and broad suites. Existing controls were preserved. Mixed tests containing excluded properties were not run.

## Functional finding

**P2 — Concurrent model-editor intents can lose another maintainer's saved changes.** `apps/web/app/p/[projectSlug]/tasks/[taskId]/page.tsx:105` reads the requirement before the separate setter call at line 142. The setter in `packages/server/src/pg/governance.ts:811` obtains its task lock only after receiving the already-computed replacement. Two requests can therefore read `[A]`, independently add B and C, and save `[A,B]` followed by `[A,C]`. B disappears although both requests report success. The comment at page lines 90–93 promises otherwise. Reading the currently saved value solves sequential stale forms but does not make the read/modify/write atomic. A stale remove also reads its note from the old form at line 137 and can overwrite a newer note.

Minimum correction/evidence: apply editor intents while holding the task lock, or use an expected-value conflict check and preserve the user's form on conflict. Exercise two concurrent additions from the same starting requirement and require both rows to survive (or one explicit recoverable conflict); exercise a stale remove after a saved note change and require the new note to remain. Backend whole-value `setTaskModelRequirement` is internally consistent; the missing guarantee is in the editor intent flow. Root/UI owner received this finding before report closure.

## Automated ordinary evidence

Command from the stable clone:

```sh
pnpm --filter @multiplayer/server exec vitest run tests/task-claims.test.ts -t 'initializes both fields to null and exposes an unclaimed, unconfigured brief|claims (BACKLOG|READY) and restores that status on release|returns the same claim on repeated calls without replacing its note or timestamp|accepts all effort levels, null effort, and maximum sizes while trimming text|preserves the claim and model requirement when updateTask bumps the revision|keeps concurrent claim, model requirement and revision changes|resolves the claimant in task summaries, public overview, slot view and configured brief|round-trips both fields and loads old file snapshots with null defaults'
```

Result: **9 passed, 60 skipped**, exit 0. File persistence, old snapshots, and ordinary claim/model/current-brief behavior passed.

Postgres command:

```sh
TEST_PG=1 TEST_PG_URL=postgres://postgres@127.0.0.1:55439/tanduna_backend_review pnpm --filter @multiplayer/server exec vitest run tests/task-claims.test.ts -t 'initializes both fields to null and exposes an unclaimed, unconfigured brief|claims (BACKLOG|READY) and restores that status on release|returns the same claim on repeated calls without replacing its note or timestamp|accepts all effort levels, null effort, and maximum sizes while trimming text|preserves the claim and model requirement when updateTask bumps the revision|keeps concurrent claim, model requirement and revision changes|resolves the claimant in task summaries, public overview, slot view and configured brief'
```

Result: **8 passed, 61 skipped**, exit 0. Dedicated fresh local database, including full application of the final migration file.

An additional in-memory Node script (stdin, no repository edits) used the repository TypeScript loader, database migrator, and PgApp against a second dedicated local database, `tanduna_backend_upgrade_review`. It applied the 33 files through 0032 transactionally, inserted ordinary users/project/membership/task fixture rows, then called the actual migrator for full final 0033. Assertions passed:

- All original task fields are unchanged after migration; `claim` and `model_requirement` initialize to SQL null.
- Migration count advances from 33 to 34 (the repository contains two files numbered 0004).
- Saving a model requirement returns it on the next task read and places the current note in the brief.
- Clearing removes the requirement on the next read; the brief says `Not configured.` and omits the old note.
- The copied BACKLOG task claims and releases back to BACKLOG through PgApp.
- Re-running the normal migrator keeps 34 entries and skips recorded 0033.

Script output: `PASS: populated through0032 -> full final0033; existing task data preserved; new columns null; current requirement save/read/brief/clear; BACKLOG claim/release; migration rerun skips recorded0033.` Exit 0.

## Migration ordering and compatibility

`packages/db/migrations/0033_task_claims_and_model_requirement.sql` was reviewed as one complete file, including the appended correction. The initial helper is created then dropped in that same transaction; the final claim helper takes three arguments and the final release helper returns JSON. These match PgApp at `packages/server/src/pg/governance.ts:757` and line 783.

For a target recorded only through 0032, apply the **complete final 0033 before serving candidate task writes**. The new createTask insert names the new columns at `packages/server/src/pg/governance.ts:680`; claim/release need the final functions. The normal migrator wraps the complete file and its tracking insert in a transaction (`packages/db/src/migrate.ts:28`). The populated through0032 upgrade was tested above.

For an earlier local database already recording 0033, the normal migrator will skip the appended corrections (`packages/db/src/migrate.ts:24`). Re-applying the whole file is also inappropriate because its leading ADD COLUMN is not idempotent. Such a local fixture needs the documented explicit correction section, or a fresh disposable database. No correction was applied to any existing external database in this review.

The brief route reads the saved brief per request and returns a Markdown attachment (`apps/web/app/p/[projectSlug]/tasks/[taskId]/brief/route.ts:14`); the ordinary current-data behavior of the backend producing that brief was tested. Browser/download, mobile, old production-app coexistence, and external target execution were **NOT TESTED by this reviewer**. Root owns those acceptance checks and the web finding disposition.

No commit, push, deployment, remote provider invocation, or source mutation was performed. Safe next packet: integrate the bounded web intent correction, verify its exact functional cases plus claim/release/download in the candidate runtime, then have root apply the already-authorized release process with the required migration ordering.

## Frozen follow-up — 17:42 UTC

**APPROVE** the bounded `model-edit-concurrency.patch` and `account-copy.patch` supplied by root. Applied both frozen patches only to this isolated review clone, preserving the original baseline evidence above. The account response test was copied into the clone as an additional ordinary review fixture. Primary remains untouched.

The optional expected model requirement is forwarded through AppContract/PgApp. PostgreSQL compares the normalized expected value after obtaining the existing task lock, then updates under the same transaction. The file implementation compares immediately before its synchronous assignment, with no intervening await. Existing callers omitting the parameter retain whole-value replacement behavior. The new exact functional test requires one winner and one CONFLICT for two saves based on null, verifies that a stale clear leaves the winner unchanged, then verifies that clearing with the current expected value succeeds.

Reproduced commands, each exit 0:

```sh
pnpm --filter @multiplayer/server exec vitest run tests/task-claims.test.ts -t 'preserves a newer model edit'
TEST_PG=1 TEST_PG_URL=postgres://postgres@127.0.0.1:55439/tanduna_backend_review pnpm --filter @multiplayer/server exec vitest run tests/task-claims.test.ts -t 'preserves a newer model edit'
pnpm --filter @multiplayer/web exec vitest run tests/account-response-copy.test.ts -t 'keeps conflict messages specific to the form that submitted them'
```

Results: file **1 passed / 69 skipped**; PostgreSQL **1 passed / 69 skipped**; ordinary account response copy **1 passed**. The copy change maps conflict responses to account-exists only for sign-up and username-taken only for onboarding. Other forms use their existing generic recovery wording. The review covered this response-to-copy mapping only.

No new functional defect found in these patches. The original web finding is resolved only once the candidate editor passes its expected value for every intent, handles CONFLICT with retained/recoverable input, and ensures a stale remove does not replace a newer note with old form text. These patches provide the backend conflict primitive; they do not themselves include that UI integration. No schema/control changes or external actions were introduced by this follow-up.
