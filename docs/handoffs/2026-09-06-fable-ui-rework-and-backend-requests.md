# Fable UI rework, 2026-09-06: campaign front page, copy cut, and the backend requests it leaves for Codex

Author: Fable 5.1 (UI/UX owner), working directly in the primary checkout on the owner's instruction. Scope was frontend only: `apps/web` and this document. No package, migration, contract, API route or server file changed. Everything the frontend would need from the backend is listed under "Requests for Codex" instead of being implemented.

## Where the work is

- Branch `fable/ui-rework-20260906`, pushed as PR #2 against `main`. It started from `9a9e491` and later merged `main` at `1f7003a` (the repository-first project creation, task supersession and uploaded covers), re-applying the short copy on top.
- The local dirty tree from 2026-09-05 (275 modified files, most already merged upstream) is preserved on `backup/local-dirty-20260906` and can be deleted once Codex confirms nothing in it is still wanted. The only UI files with content not on `origin/main` were the 2026-09-05 landing and task pages, both superseded by this rework.
- Screenshots: `.visual-progress/20260906-120153-*.png` on the Mac (landing, how-it-works, start, pricing, campaign page; desktop 1440 and mobile 390). Git-excluded.

## Owner decisions this work implements (asked and answered 2026-09-06)

1. Hedge copy: one short tag per surface where something does not exist yet (`Soon`, `In preparation`, `Draft`), no explanatory sentences. Truth stays, apology goes.
2. Campaign progress is measured with data that exists today: tasks delivered against the plan, contributors, releases, open decisions. No pledge meter until pledges exist.
3. New public pages: `/how-it-works`, `/start` (for maintainers), `/pricing` (plans leave the landing). `Jams` leaves the public navigation; its routes stay reachable by URL.
4. Work stays on a branch with local commits; no push until the owner says so.

## What changed

### Public site

- **Landing** (`app/page.tsx`, `components/tanduna/LandingPresentation.tsx`, `Landing.module.css`): hero, a facts line with real counts, one featured campaign at full width (cover, identity, story excerpt, plan meter, contributors / releases / open tasks, next decision, `View campaign` and `Take a task`), the other campaigns as cards, three steps with code-built compositions (task list, brief file, pull request), the poll showcase, a creators band, and a shared footer. The landing stage with tabs and autoplay, its art file and its CSS module are removed.
- **Plan meter** (`components/tanduna/PlanMeter.tsx`): the signature element. Delivered tasks in mint, tasks in progress as a tinted segment, the rest of the plan as track, with `role="meter"`. Used on the landing cards and the public campaign page. Counting lives in `lib/landing-campaigns.ts` (`planProgress`), from task status only: DONE is delivered; CLAIMED, IN_PROGRESS, IN_REVIEW are active; BACKLOG, READY, BLOCKED are open; CANCELLED leaves the plan.
- **How it works** (`app/how-it-works`, `components/tanduna/HowItWorks.tsx`): supporter track in five steps, maintainer track in four, the three rules that decide things, MCP connect with the existing setup button, a `Soon` line for capacity pledging.
- **Start a campaign** (`app/start`, `components/tanduna/StartCampaign.tsx`): what a maintainer publishes, what comes back, what a campaign needs (repository, license, one published wave), free-during-beta CTA.
- **Pricing** (`app/pricing`, `components/tanduna/Pricing.tsx`): the three plans and three notes, from `docs/product/2026-09-05-public-crowdfunding-direction.md`.
- **Chrome** (`components/tanduna/Frame.tsx`): top navigation is Explore · How it works · Start a campaign · Docs; `SiteFooter` is shared by the public pages. Root metadata defaults to "Tanduna".
- **Explore** (`DiscoveryCampaigns.tsx`): the explanatory sub-ledes are gone; the featured project shows `In preparation` as a fact, not a sentence.
- **Public campaign page** (`CampaignProject.tsx`): the hero snapshot is now the plan meter with contributors, open decisions and releases; the cover caption sentence, the story sub-lede, the crowdfunding requirement paragraphs and the fact-sheet note are gone; "How to help" is three paths with one sentence each; the capacity section is titled "Next decision".
- **Covers** (`GeneratedCover.tsx`): the always-visible caption reads `Concept art` instead of "AI-generated reference · Planned product". Alt text is unchanged.

### Workspace

- Task rows (`TaskPublicationStatus.tsx`, `ProjectWorkList.tsx`): one line of facts (review label, wave, prerequisite count) replaces the paragraph per row. "Legacy task · Unreviewed / This task predates the publication review flow…" is now `Unreviewed`. The frozen snapshot disclosure appears only on the task page.
- Tasks page, filters, prerequisites, overview (`ProjectOverviewPresentation.tsx`), GitHub panel (`GitHubRepositoryConnection.tsx`), treasury, home, inbox, proposals list, proposal detail, task detail, public task brief, runners, pulls and releases: explanatory sentences removed or cut to one clause; empty states keep their title only; properties drop the rows the tags already state.
- Forms (`PollProposalForm.tsx`, `ProposalAnalysisForm.tsx`, `PollAnalysisRequest.tsx`, `TaskPublicationPanel.tsx`, `TaskWaveEditor.tsx`, `ProjectCreateForm.tsx`, `ProjectStoryForm.tsx`, `lib/project-create-form.ts`): hints are one sentence. Recovery and error messages (transport failures, rejections) were left as they are; they are instructions, not noise.
- Auth (`AuthOnboarding.tsx`, `AuthSignUpForm.tsx`, `AuthSignInForm.tsx`): onboarding paths are one line each and the "what works today" block is three plus three bullets; fine print is one clause.
- Guide index lede shortened. The guide body (`GuideContent.tsx`) is untouched: it is the documentation Lucas asked to keep detailed guidance in.

Measured with the same crude inventory (JSX text nodes and capitalised string literals over 25 characters in `app`, `components`, `lib`): 16,936 words on `origin/main`, 15,644 now, with the three new pages included. On the surfaces that existed before, the cut is well above the 10–15% asked for.

## Tests

After merging `main`: `pnpm --filter @multiplayer/web test` 548 passed, 0 failed; repo-wide `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test:unit` and the web production build pass locally, and every CI job on PR #2 is green. (Before the merge the branch carried two failures that predated it, `tests/scoped.test.ts` and the inbox case in `tests/server-actions.test.ts`; both are fixed on `main`.)

Copy assertions updated to the new sentences: `campaign-discovery`, `github-repository-connection`, `task-filters`, `task-prerequisites`, `task-publication-ui`, `task-publication-recovery`, `project-create-form`, `docs-reference`, `task-wave-editor`, `conversation-return`, `followed-project-publications`, `task-wave-roadmap`, `plain-markdown` (its landing-stage case removed with the stage), `nav-routes` (the `not.toContain('/pricing')` line removed, superseded by the owner's decision). `tests/landing-stage-links.test.ts` is deleted with the component it tested.

Horizontal overflow at 390px, measured with Playwright driving the system Chrome: none on `/`, `/how-it-works`, `/start`, `/pricing`, `/projects/commonwild`. `/explore` (filter chips) and `/guide` (section nav) report elements past the viewport inside their own scroll containers; both predate this branch and were not touched.

## Requests for Codex (backend, data, infrastructure)

None of these block the UI. They make it truer or cheaper.

1. **Owner display name (production data).** Every campaign reads "by thepianistdirector" because the account's `displayName` is the GitHub login. Set it to "Lucas Santana" (or whatever the owner wants shown). The landing prints `displayName` of the OWNER member.
2. **Task counts without loading every task.** The landing and the campaign page compute the plan meter from `listProjectTasks`, so they read all tasks of each featured project. With plans of 200–1,000 tasks (the direction document's target) a `taskCounts: { done, active, open }` on the project overview read, or on `listPublicProjectOverview`, would let the meter render from one row. Same statuses as `planProgress` in `lib/landing-campaigns.ts`.
3. **Anonymous task visibility and the meter.** On production, an anonymous reader sees the six legacy tasks per project and none of the 96 awaiting publication, so the meter and "open tasks" reflect published rows only. That is correct today; once plans publish, counts change without any UI work. If the intended public number is "published plan tasks" rather than "visible task rows", the count in request 2 should say which.
4. **Seed poll bodies carry hedge prose (production data).** Example: "No voting has opened, no AI recommendation has been generated, and estimates are not configured." in the four "Where should X focus its first milestone?" polls. The poll page and the landing showcase print the body verbatim. Trim in data.
5. **`NEXT_PUBLIC_APP_NAME` on Vercel.** The root layout now defaults to "Tanduna"; if the production env sets the variable to something else, the tab title follows the env.
6. **Nothing marks a task DONE from a merged pull request.** The meter's "delivered" segment moves only when a maintainer sets the task status. A later integration that closes the task from the merged PR would make the meter live; out of scope here, noted so nobody expects it.
7. **`.visual-progress/` captures** are local evidence only; nothing to deploy.

## Things I deliberately left

- `TaskModel.tsx` keeps its "About model instructions" disclosure (collapsed, one line, tested).
- Error and recovery copy across auth, inbox and forms is unchanged.
- The four AI cover images and their alt text are unchanged.
- `/jams` routes and the Jams section on Explore stay; only the navigation link is gone.
- `GuideContent.tsx` (the documentation body) is untouched.

## How to render this locally without PostgreSQL

The file backend works: copy `.data/app.json` somewhere, then

```bash
cd apps/web && DATA_DIR=/path/to/copy PERSISTENCE_MODE=file AUTH_MODE=local NEXT_PUBLIC_APP_URL=http://localhost:3200 pnpm exec next dev --port 3200
```

The four campaigns can be added to that copy from `docs/product/community-project-drafts.json` with the contract's `createProject`, `createTask` and `createProposal` (a dev-only importer did this for the screenshots; it is not part of the repo). Seed users: `lucas@local.test` / `password123` after import, `bob@local.test` from the seed.

## Audit round, 2026-09-06 afternoon: two Fable 5.1 lenses on the merged branch

The owner asked for two high-effort Fable reviews before merge: a stranger's-lens audit of every page, menu and flow (`fable-reviewer`) and an end-to-end QA run as a new supporter and a new maintainer (`fable-qa`), both against the local file backend. Their verdicts: NOT READY (stranger) and PARTIAL (QA); no BLOCKER on a healthy server. Both found the same top item: the featured campaigns have no task a supporter can see, while the landing says "Take a task".

### Applied in this branch (frontend)

- Landing: `Take a task` renders only when the campaign has open or active tasks, otherwise `Read the open poll`; the facts line counts campaigns, and the "open tasks" and "open decisions" counts disappear when they are zero.
- Campaign page hero: one primary action per state. Anonymous: `Join for free` (sign-in) and `Read the plan`. Signed in, not a member: `Join for free` and `Read the plan`. Member: `Take a task` when open tasks exist, else `Open workspace`; `Follow` stays. "Open workspace" for visitors, "Published task plans" and "Sign in to follow" are gone. "Member as Member" reads "Member".
- Campaign page "Next decision": the token-capacity preview mounts only when an option carries a usable estimate; otherwise the options render as plain rows. The "Pledge agent capacity" path is the `Soon` tag and one line.
- One truth about campaigns and pricing: guide glossary ("Campaign: an open-source project with a public plan…", Runner "Soon"), guide limits and upcoming lists, `BETA_POLICY` in the docs reference and step 6 of the agent setup brief now point to the pricing page instead of saying no price is announced. How-it-works step 4 no longer claims a pull request closes a task.
- Publish path: the Tasks page shows `Publish a plan` (to Proposals) and one line when unpublished tasks exist; the task publication panel links `Create a poll`; `/start` says plans publish through a poll from the Proposals page.
- Workspace chrome: Runners and Jams leave the signed-in sidebar (routes stay); anonymous visitors no longer get the project switcher; the Runners page renders inside the app shell with breadcrumb and `Soon` tag; the 404 page links Home and Explore.
- Inbox: the task-review block hides when there is nothing to show; its sub-lede and long link labels are cut; the empty inbox keeps its title only.
- Auth: sign-in lede is "Welcome back."; onboarding lists MCP (beta) under what works now, the Soon list is three tags, the account line is "@user · N projects"; header button reads `Join free`.
- Explore: eyebrow "Featured", link "Read the open poll".
- Task brief: step three is the `Claim this task` link; the fine print no longer tells the claim holder to claim.
- New project: when GitHub is not configured on the server the picker states that in one line instead of "GitHub did not answer as expected".
- Wave editor notices shortened; monospace font stack gets a generic `monospace` fallback (code was rendering in a serif face); "EndedEnded" on Jams fixed; image editor "Still PNG" typo fixed.

### Deferred, with the reason

- **Data: no campaign has a published wave** (both lenses' top finding). Anonymous readers see zero tasks on the four campaigns locally; on production the six legacy tasks per campaign are visible, the 96 planned ones are not. Publishing one wave per campaign is a data and review action for Codex and the owner. The UI now degrades honestly (no `Take a task` when there is nothing to take).
- **Notifications are never created** for join, claim, message, vote-open, decision or plan submission (`packages/server/src/app.ts` calls `notify()` only for invitations, runner pledges and draft PRs). Backend. The inbox filters still list categories that never fire.
- **Wave editor after voting opens**: shows every control plus a read-only notice; making it read-only is a client-state change in `TaskWaveEditor.tsx` worth doing with its tests. Not done here.
- **Two documentation indexes** (`/docs` and `/guide` share a glossary and the six guides). Folding one into the other touches routes that tests and the MCP brief link to; left for a dedicated pass.
- **Home has no "your tasks" section**: needs a cross-project read of the viewer's claims. Backend request.
- **Builds page** lacks the location bar and shows raw `ACTIVE`; **`/u/<user>` bios** say "on MULTIPLAYER" (seed data); **legacy poll roster copy**; **React key warning** in `AppFrame`/`ProjectLayout` on `/p/*` pages (dev overlay "1 Issue"). Small, not done here.
- Seed poll and story bodies with hedge prose (request 4 above) remain data.
