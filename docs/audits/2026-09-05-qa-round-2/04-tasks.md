**Task lifecycle QA — `369ccca742fd18600904cc8d40ebc78aee34c754`**

Review-only; source remained clean. No production requests or mutations, provider calls, account changes, or delegation occurred. Only the exclusive local database `tanduna_qa_20260905t230309z_04` was used.

Primary `.planning/STATE.md`, current entry **22:52 UTC**, records this commit as deployed R15 and R16 named-wave work as unshipped. That is recorded release status, not independent production verification.

**Findings**

1. **P2 — A stale model-note form can overwrite a newer saved note.**  
   **Source-derived; browser reproduction pending.** Open the same editable task in two tabs with an existing model requirement. Save a revised note in tab A, then save a different note from stale tab B. The action takes its expected requirement from the fresh request-time read, rather than the version B originally displayed. `originalModelNote` protects only an unchanged note during **Add model**, not **Save note**. B therefore overwrites A without a conflict. See `apps/web/app/p/[projectSlug]/tasks/[taskId]/actions.ts:97` and `:138`.  
   **Proposed fix:** compare the submitted original note with the saved note before replacing it; retain B’s draft on conflict.  
   **Acceptance:** a sequential two-tab save rejects the stale replacement and preserves A’s saved note; an ordinary fresh save still succeeds.

2. **P2 — Creation-only scope and command fields cannot be corrected through the draft editor.**  
   **Observed in source; browser reproduction pending.** Create a draft containing a mistaken allowed path, excluded path, or validation command; open **Edit task**. Creation exposes these fields (`apps/web/components/tanduna/TaskCreateForm.tsx:19`), but editing accepts only title, goal, instructions, and criteria (`apps/web/lib/task-edit-form.ts:3`). The action copies the existing technical fields unchanged (`apps/web/app/p/[projectSlug]/tasks/[taskId]/edit/actions.ts:20`). This leaves no correction control there before immutable submission.  
   **Proposed fix:** expose those three existing fields for editable drafts with the existing revision-conflict protection.  
   **Acceptance:** correct each field, reload, and verify the saved brief and subsequently frozen snapshot contain the corrections.

3. **P2 — Revision-editor regression test fails before exercising its advertised behavior.**  
   **AUTOMATED FAILED.** `packages/server/tests/task-revision-editor.test.ts:19` creates a draft; line 23 immediately claims it. The current lifecycle correctly rejects this with **“Task claims open after review and publication.”** Consequently, the revision/claim/model/brief assertions never execute.  
   **Proposed fix:** use an explicit legacy fixture for editable claimed-task preservation, and separately exercise draft editing. Do not weaken the publication guard.  
   **Acceptance:** all three editor tests pass and the existing draft/submitted claim-rejection tests remain green.

**Commands and results**

Each row used exactly:

`pnpm --filter PACKAGE exec vitest run FILE -t 'PATTERN'`

Files below are relative to the selected package.

| Package | File | Pattern | Result |
|---|---|---|---|
| `@multiplayer/web` | `tests/task-create-form.test.ts` | `task creation\|created task` | 5 pass |
| `@multiplayer/web` | `tests/task-edit-form.test.ts` | `ordinary task revision form` | 6 pass |
| `@multiplayer/web` | `tests/task-actions.test.ts` | `ordinary task form actions` | 7 pass |
| `@multiplayer/web` | `tests/task-publication-recovery.test.ts` | `ordinary publication UI recovery` | 5 pass |
| `@multiplayer/web` | `tests/task-publication-ui.test.ts` | `ordinary task publication presentation` | 7 pass |
| `@multiplayer/server` | `tests/task-revision-editor.test.ts` | `ordinary task revision editor` | **2 pass, 1 fail** |
| `@multiplayer/server` | `tests/task-claim-publication.test.ts` | `ordinary task claim publication state` | 4 pass file; 4 pass PostgreSQL |
| `@multiplayer/server` | `tests/task-publications.test.ts` | `freezes the selected alternative\|publishes only after matching\|keeps rejected plans\|persists immutable snapshot` | 4 pass, 14 skipped |
| `@multiplayer/server` | `tests/task-work-brief.test.ts` | `renders deterministic Markdown\|labels absent schema\|keeps the published snapshot` | 3 pass, 6 skipped |

The PostgreSQL command was prefixed with:

`TEST_PG=1 TEST_PG_URL=postgresql://postgres@127.0.0.1:55439/tanduna_qa_20260905t230309z_04`

The publication test command was also repeated with that prefix: 4 passed again, but that file directly constructs the file backend, so **the repeat is not PostgreSQL evidence**. Publication reviews used synthetic local transcripts; no actual model review occurred.

**Gaps / next checks**

No browser, mobile, keyboard, production task journey, actual scheduled review, or R16 named-wave validation was performed. Broad Auth/RLS/runner/security tests were excluded as instructed. The local test database remains; repository changes are zero. Next bounded work should reproduce findings 1–2 in a disposable browser fixture and repair finding 3’s test setup before claiming editor coverage.