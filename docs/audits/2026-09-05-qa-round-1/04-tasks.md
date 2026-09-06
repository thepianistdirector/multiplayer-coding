**Task lifecycle QA audit — candidate integration needs work**

Source: `f66612bcb2eec9b868a0d1a4955cbfd0cba6feba` (detached HEAD). Tracked source remained unchanged. No production requests, record mutations, implementation, delegation, or provider calls occurred.

**Findings**

1. **P1 — New tasks become unpublished drafts without a web publication path.**  
   The creation form promises “Saved as Ready for a contributor” at `apps/web/components/tanduna/TaskCreateForm.tsx:72`. Creation assigns `READY` but also registers `DRAFT` publication state (`packages/server/src/app.ts:1160`, `:1170`). Drafts are unavailable to ordinary collaborators (`packages/server/src/task-publications.ts:134`). The workspace still offers “Public page” (`apps/web/app/p/[projectSlug]/tasks/[taskId]/page.tsx:157`), and searching `apps/web` found no calls to `submitTaskPublication` or `reviewTaskPublication`.

   **Reproduction:** Create a task as a maintainer, follow its public-page link, and share that URL with a collaborator. The source predicts a maintainer-visible task but collaborator 404, with no web control to advance publication. The downloaded brief correctly calls it unpublished (`packages/server/src/task-work-brief.ts:98`).

   **Evidence:** Observed source mismatch; browser outcome inferred, not runtime verified. This concerns the unshipped publication candidate, not demonstrated production behavior.

   **Proposed fix:** Display Draft/publication status consistently and provide the intended submission, review-status, and approval path. Clearly label unavailable review functionality.

   **Acceptance:** In a disposable runtime, create → reload → inspect maintainer and collaborator views → submit through UI → observe pending review. Page and downloaded brief must agree throughout; pending tasks must not be advertised as contributor-ready.

2. **P2 — Immutable tasks offer edits that cannot succeed; model errors give incorrect recovery advice.**  
   Submitted/published task content is immutable (`packages/server/src/task-publications.ts:115`), enforced for ordinary revisions and model requirements (`packages/server/src/app.ts:1183`, `:1253`). However, the task page exposes both editors based only on maintainer capability (`apps/web/app/p/[projectSlug]/tasks/[taskId]/page.tsx:152`, `:276`), and the edit route renders its form without checking publication state (`…/edit/page.tsx:22`). Model saves translate the immutable-state rejection into “Check the model and minimum effort, then try again” (`…/[taskId]/actions.ts:160`).

   **Reproduction:** Using a submitted task, open Edit task or Set model instructions and submit valid changes. The source predicts rejection; correcting model values cannot resolve it.

   **Evidence:** Source-observed control/error mismatch; submitted-task browser reproduction not performed.

   **Proposed fix:** Show immutable status before editing, replace unusable controls with a new-version path, and preserve the specific immutable-state explanation.

   **Acceptance:** Submitted and published tasks explain the restriction before data entry. Direct/stale submissions retain entries and offer actionable recovery without suggesting invalid model input.

**Commands and results**

Each command used `pnpm --filter PACKAGE exec vitest run FILE -t 'PATTERN'`.

| Package | File | Pattern | Result |
|---|---|---|---|
| `@multiplayer/web` | `tests/task-create-form.test.ts` | `task creation\|created task` | 5 passed |
| `@multiplayer/web` | `tests/task-edit-form.test.ts` | `keeps ordered\|forwards only\|retains\|keeps entries\|requires an original` | 6 passed |
| `@multiplayer/web` | `tests/task-actions.test.ts` | `rejects a missing model\|removes the named model\|preserves a newer saved note\|reports a concurrent edit\|claims and releases\|returns ordinary stale\|lets the existing transport` | 7 passed |
| `@multiplayer/server` | `tests/task-publications.test.ts` | `freezes the selected alternative\|persists immutable snapshot and pending state\|keeps disabled recovery pending` | BLOCKED before execution |
| `@multiplayer/server` | `tests/task-work-brief.test.ts` | `renders deterministic Markdown\|labels absent schema` | BLOCKED before execution |

Server startup failed with `EROFS` when Vitest attempted to write `packages/server/node_modules/.vite-temp`.

**Evidence limits**

The 18 web passes cover validation, criteria ordering, recovery, and mocked claim/release/model actions. Workspace package links resolve outside this snapshot to `release-node22-source`; therefore cross-package passes do **not** establish exact-commit backend integration.

Not tested: rendered/keyboard/mobile behavior, real claim/release persistence, PostgreSQL, production, or actual publication review. No Auth/RLS/runner suites were run. No release-readiness claim is supported.