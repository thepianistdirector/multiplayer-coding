# QA21 independent review

**APPROVED — no blocking findings.**

Reviewed frozen `/tmp/tanduna-qa21-brief.patch` against bd52f0e and its five changed files. Reproduced in isolated `/tmp/tanduna-qa21-independent`; subject and primary were not edited.

Both backends obtain repository metadata through the existing selected-project connection query after the normal scoped task/publication read. The formatter accepts only the minimal reference (ID, projectID, name and location), checks matching projectID, and formats values with the existing fenced-text helper. It does not substitute the connection ID into task fields, infer a branch/base commit, or promote a URL found in project prose into a selected connection.

The current-connection section explicitly separates mutable saved connection metadata from the task revision/publication hash. Null task repository IDs remain unassigned; different IDs require confirmation; equal IDs do not imply the current connection URL was frozen or approved with the task. Updating current repository metadata changes only that context in the downloaded brief. Source introduces no task/revision/publication writes. The invariant test preserves the complete task/publication/entry data and recomputes the same publication hash after a same-record URL/name change. Its synthetic transcript is explicitly fixture evidence, not an actual provider review.

Confirmed the existing Markdown download route and MCP brief tool both call this shared getTaskWorkBrief boundary. No route/MCP transport changes are required for the new context. This is source correspondence, not a claim that an actual browser download or authenticated MCP client was exercised here.

## Independent checks

Node22, locked offline dependencies, no version changes:
- `corepack pnpm --filter @multiplayer/server exec vitest run tests/task-work-brief.test.ts -t 'ordinary connected repository task brief|saved task work brief'`: **9 PASS**.
- `TEST_PG=1 TEST_PG_URL=<own disposable local database> corepack pnpm --filter @multiplayer/server exec vitest run tests/pg/task-work-brief.pg.test.ts -t 'ordinary connected repository task brief pg|reads the saved task fields'`: **4 PASS**. Database `tanduna_qa21_independent_20260905`, localhost55439; no shared/author/production data reset.
- `corepack pnpm --filter @multiplayer/server typecheck`: **PASS**.
- `git diff --check`: **PASS**.

Original legacy read fixtures are now explicitly classified LEGACY_UNREVIEWED, preserving their intended readable-task semantics without changing production visibility. No broad Auth/RLS/security suite, provider action, production operation or delegation performed. Root retains integration/release and any browser/MCP runtime claims.
