**Public MVP roadmap audit — 2026-09-05**

Source: `f66612bcb2eec9b868a0d1a4955cbfd0cba6feba` (detached HEAD). No tracked changes made. Production observations below are separate from candidate-source findings.

**Prioritized findings**

1. **P1 — Candidate task creation has no connected publication journey.**  
   The form promises “Saved as Ready for a contributor” (`apps/web/components/tanduna/TaskCreateForm.tsx:72`), but creation registers a publication draft (`packages/server/src/app.ts:1170`). Drafts remain maintainer-visible until published (`packages/server/src/task-publications.ts:134`). No web references to `submitTaskPublication` or `reviewTaskPublication` were found; the creation action simply saves and redirects (`apps/web/app/p/[projectSlug]/tasks/new/page.tsx:22`).

   **Observed:** source integration gap. **Inferred consequence:** a maintainer creates apparently contributor-ready work that collaborators cannot access, with no website path to publish it. Not reproduced through production writes.

   **Proposed fix:** expose draft/publication status immediately, then connect task selection, poll-option association, review status and publication. Preserve the existing publication conditions.  
   **Acceptance:** in a disposable environment, create → draft → submit → review outcome → poll decision → public readback, including unavailable-review recovery. No provider activation is required for the initial status/UI correction.

2. **P2 — Planned dependencies and waves disagree across the public journey.**  
   **RUNTIME VERIFIED:** open [Commonwild task 002](https://tanduna.com/projects/commonwild/tasks/tsk_concept_commonwild_002) and download its brief. Instructions state “Proposed wave: First Bell (WAVE_1)” and “Prerequisites: CW-GAME-001”; structured fields say “Wave: Unassigned” and “Prerequisites: Not configured.”

   The public component hardcodes these empty values (`apps/web/components/tanduna/PublicTaskBrief.tsx:193`). Candidate publication summaries already expose dependency IDs and order (`packages/server/src/task-publications.ts:101`), and candidate Markdown consumes dependencies, but still hardcodes an unassigned wave (`packages/server/src/task-work-brief.ts:102`).

   **Proposed fix:** connect existing dependency summaries to both task presentations; add durable wave assignments separately. Distinguish proposed narrative dependencies from recorded dependencies until maintainer reconciliation.  
   **Acceptance:** an ordinary two-task plan shows identical prerequisite links and wave information in list, detail and download; existing campaign prose remains preserved.

3. **P2 — Repository information stops short of the task handoff.**  
   **RUNTIME VERIFIED:** [Commonwild’s story](https://tanduna.com/projects/commonwild) names its planning repository, while project facts say “Public repository: Not recorded.” The downloaded brief includes that URL inside instructions but says the repository location is unconfigured.

   These represent different evidence levels, but the distinction is unclear. Candidate Markdown always emits the missing-location message, even when future callers have a repository ID (`packages/server/src/task-work-brief.ts:130`). The task component likewise always says no URL is included (`apps/web/components/tanduna/PublicTaskBrief.tsx:216`).

   **Proposed fix:** distinguish a maintainer-declared planning link from a connected repository; resolve recorded repository metadata into briefs when available. Do not infer verification from story text.  
   **Acceptance:** declared-only, connected and missing-repository examples display consistent labels and links across story, workspace and download. Integration beyond presentation remains dependent on the repository-connection prerequisite.

4. **P2 — Task filters do not satisfy the stated 200–1,000-task browsing requirement.**  
   **Observed in source:** the database query fetches every project task (`packages/server/src/pg/governance.ts:997`); the route filters the full result (`apps/web/app/p/[projectSlug]/tasks/page.tsx:26`); rows render with an unrestricted `tasks.map` (`apps/web/components/tanduna/ProjectWorkList.tsx:121`).

   **Inferred risk:** increasing plans expands query, transfer and rendering work. No measured production slowdown is claimed; Commonwild currently displayed six tasks.

   **Proposed fix:** add bounded server queries with stable ordering, filtering and pagination before expanding campaign plans.  
   **Acceptance:** a disposable 1,000-task dataset returns a bounded page, preserves filters across navigation and has no missing or duplicated rows.

**Verification**

| Command / surface | Result |
|---|---|
| `git rev-parse HEAD`, `git status --short`, `git diff --stat` | Expected commit; no tracked diff; existing dependency links preserved |
| `pnpm --filter @multiplayer/web exec vitest run tests/task-filters.test.ts -t 'saved task filters'` | **AUTOMATED PASS:** 6 tests |
| `pnpm --filter @multiplayer/server exec vitest run tests/task-publications.test.ts -t 'freezes the selected alternative content, task order and dependencies and makes repeat submission idempotent'` | **BLOCKED:** Vite configuration startup attempted a write into read-only `node_modules/.vite-temp`; no tests executed |
| Fresh anonymous Playwright context; GET-only visits to landing, Commonwild workspace/tasks, public project/task and Markdown endpoint | Pages rendered; final three requests explicitly returned 200; all four campaign names appeared on landing; Commonwild owner displayed as `thepianistdirector` |

**Recommended sequence:** publication-status correction → publication journey → dependency/readback consistency → bounded roadmap browsing. Repository-link labeling can proceed independently; connection activation remains a separate prerequisite.

**Not tested:** authenticated mutations, candidate runtime, PostgreSQL integration, provider review, repository verification, full accessibility or performance. No private, billing, execution, security, account or production-record changes were performed. Campaign and owner preservation is supported by read-only conduct, not a database comparison.