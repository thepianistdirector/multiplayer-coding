# Handoff — UI de-slop, voting power, task claims and model requirement

Date: 2026-09-05. Author: Claude Fable 5.1 (Claude Code session), with one codex lane for the backend.
Status: **work stopped on Lucas's order** before final verification of the last step (release of a claim in
the browser). Nothing is committed. All changes are in the working tree of
`/Users/lsantana/Developer/multiplayer-coding`, on top of the already-dirty Wave 2 tree.

## 1. Lucas's orders (verbatim intent, dictated in Spanish)

1. Use anti-slop UI/design skills (existing ones or found on the internet) to remove all "slop" from the
   landing page and produce a world-class landing, modelled on real product UIs.
2. Two surfaces: the **landing** and the **product UI inside the platform** (project workspaces). Both are
   over-explained: sentences that should not be there, crowded areas, things that need reorganising.
3. Inside the workspace, the **polls/proposals** area has far too much explanatory text; the voting itself
   must become much more creative, visually interesting, attractive and clear, and it must show the voter's
   **voting power**.
4. **Tasks**: add a system where a person says "I am doing this one" and marks the task as taken; and a
   system where the maintainer who created the task states **which model** should do it.
5. Fix wrong phrases such as the ones on the **Treasury** page of the running internal server ("will create",
   text that refers to nothing clear).
6. (Then) stop work and document everything, the orders and the pending work in a `.md` file.

Standing rules still in force: work and product in English, replies in Spanish; Lucas wants design done by
me directly, not by design subagents; do not commit, push, reset or stash; existing dirty tree is protected.

## 2. What was done

### 2.1 Research
- Web search for anti-slop skills. Candidates worth installing later: `claudiusararu/unslop-ui-skill`
  (catalogue of ~100 AI-design tells), `funboy322/avoid-ai-design` (audit + rewrite), `impeccable.style`
  (design vocabulary + 23 commands). None was installed; I worked from the project skill
  `.claude/skills/tanduna-fable-design/SKILL.md`, `docs/product/2026-09-05-public-crowdfunding-direction.md`
  and `.codex/workflow/tanduna-visual-reset/DESIGN-REFERENCE-PACK.md` (Linear as the visual reference).
- Servers: port **3100** is a stale build; port **3173** runs the `tanduna-beta-release-r2` clone whose
  `apps/web`, `packages/server/src` and `packages/domain/src` are byte-identical to this repo. I ran my own
  dev server on **port 3200** from this repo against a cloned database (see §4).

### 2.2 Landing (`apps/web/app/page.tsx`, `components/tanduna/LandingCampaignStage.tsx`, `Showcase.tsx`)
Copy only; structure untouched. Removed hedge sentences and repeated disclaimers:
- Hero lede is now: "Open-source projects publish a plan. You pick a task, send your own coding agent, and a
  maintainer reviews the pull request." Hero facts line shortened.
- "How it works" texts cut to one idea each; "Upcoming" stays as a tag, not a sentence.
- Removed the whole "Why the rule matters / What works today" note block under "Supporters steer the plan".
- Campaign cards lede, creator plans notes, showcase captions, stage step subtitles and the stage footer note
  shortened; stage state sentence is now "Crowdfunding opens once its public GitHub repository and
  open-source license are in place."
- Test updated accordingly: `apps/web/tests/plain-markdown.test.ts` (expects the new sentence).

### 2.3 Workspace de-slop
- `p/[projectSlug]/page.tsx` (overview): removed the HelpLine under the title and the trailing explanation
  paragraphs in Work / Execution; shortened empty states. Removed now-unused imports.
- `p/[projectSlug]/proposals/page.tsx`: removed subtitle and HelpLine; shorter empty states.
- `p/[projectSlug]/tasks/page.tsx`: subtitle replaced by the short readiness summary; HelpLine removed.
- `members`, `pulls`, `releases`, `proposals/new`, `app/page.tsx`: subtitles and empty-state prose cut.
- `p/[projectSlug]/treasury/page.tsx`: **rewritten**. Balance in whole build credits (micro/1e6) instead
  of "0 µBUILD_CREDIT"; "Where credits come from" table (pledged capacity, spent on tasks, no cash).
  Note: the literal phrase "will create" Lucas mentioned was not found in this source tree
  (`grep -rn "will create" apps/web` → nothing); it may live in the 3100 stale build only.
- `components/tanduna/PollAdvisory.tsx`: removed the closing disclaimer paragraph.
- `components/tanduna/PollPolicy.tsx`: the "How ballots count" block is now one status line + compact
  rules table + "Eligible roles"; rule labels shortened ("Accepted work", "Ballot cap").
- `components/tanduna/PollOptions.tsx`: options carry `data-mine` / `data-leading`, a right-aligned share
  percentage, leading option bar turns success-green; estimate disclaimers reduced to one line.

### 2.4 Proposal detail: voting power (`p/[projectSlug]/proposals/[proposalId]/page.tsx`)
- New component `components/tanduna/VotingPower.tsx` ("Your vote" card): big weight number, stacked bar
  and per-part rows (Base / Role / Time on project / Accepted work / cap), state line and next action for
  every viewer state (anonymous, non-member, role-excluded, eligible-when-opens, not-in-roster, can-vote,
  closed). CSS added to `apps/web/app/globals.css` (`.td-power*`, `.td-option[data-mine]`,
  `.td-option-share`).
- Page: right column now = Your vote → Decision → How ballots count → Discuss. Decision/Next lines are
  short. Cast button reads "Cast ballot · counts N". Long maintainer box texts shortened.
- Verified in Chrome as bob (Neon Colony owner) on the open poll: card shows weight, casting a ballot
  updates bars, "Your ballot" and "Leading" tags, and the replace flow.

### 2.5 Tasks: claim + model requirement
Backend (codex lane, session `01a07230-1412-7e22-b25a-70c0309c40ad`, reports in the session scratchpad):
- `AppContract`: `claimTask(userId, taskId, note?)`, `releaseTaskClaim(userId, taskId)`,
  `setTaskModelRequirement(userId, taskId, requirement | null)`; types `TaskClaim`, `TaskModelOption`,
  `TaskModelRequirement`, `TASK_EFFORT_LEVELS`, `TaskReleaseReceipt` in `packages/server/src/models.ts`.
- `TaskSummary` gains `claim` (with `displayName`) and `modelRequirement`.
- State machine: `BACKLOG → CLAIMED` and `CLAIMED → BACKLOG` added (`packages/domain/src/state-machines.ts`).
- Both backends (`packages/server/src/app.ts`, `task-claims.ts`, `pg/governance.ts`, `pg/execution.ts`,
  `pg/economy.ts`, `persist.ts`), brief rendering (`task-work-brief.ts`: "Claimed by", "Required model",
  "Required effort", all fenced).
- Migration `packages/db/migrations/0033_task_claims_and_model_requirement.sql`: `claim` and
  `model_requirement` jsonb columns, guarded SECURITY DEFINER functions, a trigger that blocks direct
  writes to those columns, and (appended after review) a correction section.
- Tests: `packages/server/tests/task-claims.test.ts` (+ brief tests). My own reproduction:
  server typecheck OK, `vitest run tests/task-claims.test.ts tests/task-work-brief.test.ts
  tests/persist.test.ts tests/scenarios.test.ts` → **87 passed, 4 skipped (PG-only)**. The lane reported
  the PG matrix at 69 passed / 1 skipped on a disposable database; I did not re-run the PG matrix myself.

Web (mine):
- `components/tanduna/TaskModel.tsx`: `ModelChip`, `ModelChips`, `ModelRequirementList`, prototype-safe
  name lookups.
- `components/tanduna/ProjectWorkList.tsx`: task rows show claimant avatar+name and the first model chip.
- `p/[projectSlug]/tasks/[taskId]/page.tsx`: **rewritten**. Header action "Take this task"; "Who's on it"
  box with optional note and Release (only while `CLAIMED`, claimant or maintainer); "Model" group with the
  requirement list and, for maintainers, a disclosure form (provider + model with datalists, minimum effort,
  note; Add / Save note / Remove / Clear). Every intent is applied to the requirement as currently saved
  (server re-read), not to client-held rows. Notices for claimed/released/taken/changed/model-*.
  Hedge prose removed throughout. `components/tanduna/SubmitButton.tsx` accepts `name`/`value`.
- Verified in Chrome on port 3200 as bob: requirement add (Fable 5.1, high+), second model add, remove by
  provider+model, save note, claim with note, task list row and Markdown brief all reflect the state.
  **Not verified after the backend hardening:** the Release click (the last action before stopping) — the
  page still showed the task as claimed; check the dev log for the POST result before trusting either way.

### 2.6 Review pass
Codex read-only reviewer (session in scratchpad `review-report.md`) returned 11 findings, verdict
REQUEST CHANGES. Disposition:
- 1–5 (backend: former-claimant data exposure, RLS on new columns, release during active run,
  private-task existence leak, brief Markdown injection) → fixed by the codex lane, reproduced 87/91 above.
- 6 (`__proto__` model name crash) → fixed (`Object.hasOwn`).
- 7 (stale `keep` rows overwrite concurrent edits) → fixed by re-reading server state per intent.
- 9 (silent data loss on invalid input) → fixed (limit 8 with notice, unknown effort rejected).
- 10 (no way to save only the note) → fixed ("Save note").
- 11 (Release shown when backend would reject) → fixed (`status === 'CLAIMED'`).
- 8 (pledge workflow missing from the task page) → **VALIDATED as pre-existing**: the pre-edit R5 page in
  this dirty tree already had no pledge controls; not introduced by this work.
No Fable-reviewer pass was run (Lucas's rule 1.2 asks for both lenses; only the codex lens ran).

### 2.7 Checks run
- `pnpm --filter @multiplayer/web exec tsc --noEmit` → clean.
- Web vitest, 11 ordinary files (`honesty, landing-stage-links, public-product-labels,
  task-work-brief-route, scoped, poll-form, campaign-discovery, nav-routes, plain-markdown, mcp-handler,
  project-create-form`) → **89 passed**.
- Known pre-existing red, not mine: `tests/server-actions.test.ts` (inbox page lacks `loadOrNotFound`),
  already recorded in `.planning/STATE.md`.
- Mobile (390/320) rendering **not verified**: the Chrome window would not resize below the desktop width.

### 2.8 Evidence
- `.visual-progress/20260905-131200-proposal-voting-power-desktop.jpg`
- `.visual-progress/20260905-131200-task-claim-model-desktop.jpg`
(`/.visual-progress/` is in `.git/info/exclude`.)

## 3. Pending work

1. Confirm the Release action end-to-end on port 3200 after the hardened backend (check
   `dev3200.log` in the session scratchpad or repeat: claim → release → status back to READY).
2. Run the Postgres test matrix myself (`TEST_PG=1 … vitest run tests/task-claims.test.ts
   tests/pg/task-work-brief.pg.test.ts` on a disposable DB) and the full web suite minus auth/security.
3. Fable-reviewer pass over the UI (rule 1.2), then a fable-firstrun read of the task page and the poll page.
4. Mobile verification at 390 and 320 px for: landing, proposal detail, task detail, treasury.
5. Apply migration 0033 (including its appended correction) to `tanduna_visual_preview` before pointing
   3173/3100 at this source; `DATABASE_MIGRATIONS_MODE=apply` skips a migration already recorded, so the
   appended section must be applied by hand on databases that recorded 0033 early (my `tanduna_ui_dev`
   clone has it applied).
6. Seed data still contains hedge prose (the four campaign polls' bodies: "No voting has opened, no AI
   recommendation has been generated…"). Data, not code; decide whether to rewrite
   `docs/product/community-project-drafts.json` and the DB rows.
7. Remaining copy candidates not yet touched: `explore/page.tsx`, `guide/*`, Jams pages, public project
   page (`projects/[projectSlug]/page.tsx`), `PublicTaskBrief.tsx`, inbox.
8. Optional: install one of the anti-slop skills found (§2.1) as a project skill for future passes.
9. Treasury: Lucas mentioned a "will create" phrase; not found in this source. Re-check on the exact page
   he saw (port 3100 build) and the public project page's capacity preview.
10. Weighted-poll showcase: every seeded poll uses equal weights, so the stacked breakdown in "Your vote"
    has only been seen with a single "Base" part; create a poll with role/tenure weights to review it.
11. Commit strategy is Lucas's call: the tree mixes this work with the protected Wave 2 changes.

## 4. How to run what I ran
```sh
# DB clone (already exists): CREATE DATABASE tanduna_ui_dev TEMPLATE tanduna_visual_preview;
DATABASE_URL='postgres://postgres:tanduna_local_test@127.0.0.1:32768/tanduna_ui_dev' \
PERSISTENCE_MODE=postgres AUTH_MODE=local NEXT_PUBLIC_APP_URL=http://localhost:3200 \
NEXT_PUBLIC_APP_NAME=Tanduna APP_ENV=development GITHUB_MODE=mock BILLING_MODE=mock \
STORAGE_MODE=local ANALYTICS_MODE=disabled LOCAL_SESSION_SECRET='dev-only-change-me-to-32-bytes-min!!' \
pnpm --filter @multiplayer/web exec next dev --hostname 127.0.0.1 --port 3200
```
Seeded accounts: `bob@local.test` (Neon Colony owner), `alice@local.test`, password `password123`.
The sign-in form posts to `NEXT_PUBLIC_APP_URL`, so browse the same host. The dev server memoises the app
instance: restart it after any `packages/server` change. A dev server on port 3200 may still be running
from this session; stop it with `pkill -f "next dev --hostname 127.0.0.1 --port 3200"`.

## 5. Files changed by this session (web + backend by the codex lane)
```
apps/web/app/page.tsx
apps/web/app/app/page.tsx
apps/web/app/globals.css
apps/web/app/p/[projectSlug]/page.tsx
apps/web/app/p/[projectSlug]/members/page.tsx
apps/web/app/p/[projectSlug]/pulls/page.tsx
apps/web/app/p/[projectSlug]/releases/page.tsx
apps/web/app/p/[projectSlug]/treasury/page.tsx
apps/web/app/p/[projectSlug]/proposals/page.tsx
apps/web/app/p/[projectSlug]/proposals/new/page.tsx
apps/web/app/p/[projectSlug]/proposals/[proposalId]/page.tsx
apps/web/app/p/[projectSlug]/tasks/page.tsx
apps/web/app/p/[projectSlug]/tasks/[taskId]/page.tsx
apps/web/components/tanduna/LandingCampaignStage.tsx
apps/web/components/tanduna/Showcase.tsx
apps/web/components/tanduna/PollAdvisory.tsx
apps/web/components/tanduna/PollOptions.tsx
apps/web/components/tanduna/PollPolicy.tsx
apps/web/components/tanduna/ProjectWorkList.tsx
apps/web/components/tanduna/SubmitButton.tsx
apps/web/components/tanduna/TaskModel.tsx        (new)
apps/web/components/tanduna/VotingPower.tsx      (new)
apps/web/tests/plain-markdown.test.ts
packages/domain/src/state-machines.ts
packages/db/migrations/0033_task_claims_and_model_requirement.sql   (new)
packages/db/src/schema.ts
packages/server/src/{models,query-types,contract,index,app,app-queries,persist,task-claims(new),task-work-brief}.ts
packages/server/src/pg/{app,governance,execution,economy}.ts
packages/server/tests/task-claims.test.ts (new), tests/task-work-brief.test.ts
```
