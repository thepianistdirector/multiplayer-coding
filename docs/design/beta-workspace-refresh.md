# Beta workspace refresh: landing product preview, project workspace, voting rules

Author: Fable 5.1 High (landing and workspace UI owner). Date: 2026-09-05. Status: source frozen as one candidate; NOT built, typechecked, linted, tested, rendered or owner-approved by the author. Root builds, runs the tests, renders and arranges the independent review.

Authority: the Fable design skill, `.codex/workflow/tanduna-visual-reset/DESIGN-REFERENCE-PACK.md` (Linear for landing and product), `docs/product/2026-09-05-public-crowdfunding-direction.md`, and the owner feedback of 2026-09-05: the landing's embedded interface must be usable, the workspace must read as a structured product, and voting power must be explained exactly as the product applies it.

## Changed paths

| Path | Change |
| --- | --- |
| `apps/web/app/page.tsx` | Featured projects load one at a time and every scoped read is checked against the project it was requested for (slug of the returned view, `projectId` of each task); mismatches are dropped and logged. Hero facts line links to the guide. "Choose how to help" links to the guide as "How contributions work". "Supporters steer the plan" rewritten: three rules (who votes, what a ballot counts, who decides), a note on why a project's rule matters when choosing where to help and what works today, then the product preview. Creator-plans note and footer link to sign-in, account creation and the guide. |
| `apps/web/components/tanduna/LandingCampaignStage.tsx` | Tab panel keyed by the selected project's slug (a switch remounts the panel) and marked `data-project`. Panel content extracted as the exported `StageBody`, a pure function of the selected campaign and walkthrough state. Story pane adds an "All tasks" link beside "View the plan"; walkthrough note links to the guide. Pledge step says a pledge alone adds no voting weight. |
| `apps/web/components/tanduna/Showcase.tsx` | Desktop sidebar is a real `nav`: Explore and New proposal icon links, Explore row, project identity block with the public page link, grouped section links (Proposals marked active), channel links; no `aria-hidden`, no decorative spans. Decision column shows the poll's actual rules as a table with a link to the full rules. Small screens: the cropped, faded miniature is replaced by a complete simplified presentation (location links, title link, phase, first three options with facts, the rule sentence, "Open the full poll", Overview/Proposals/Tasks links). Nothing is clipped, so no focusable element is hidden. |
| `apps/web/components/tanduna/PublicCrowdfundingLanding.module.css` | Rules columns and note for the steer section, hero facts link, explanation column links, story action row. |
| `apps/web/components/tanduna/Frame.tsx` | Top navigation: Explore, Jams, Guide; right side Sign in (ghost) and Create account (primary) or Open workspace. Beta label beside the brand and in sidebars. Small-screen menu adds Getting started, Sign in and Create account. `AppFrame` accepts `subnav` rendered under the small-screen strip. |
| `apps/web/components/tanduna/ProjectNav.tsx` | Sidebar shows the project's identity (name, visibility, kind, public page link), sections grouped under Steer / Build / Project captions, channels, other projects, and a Help group with Getting started. `ProjectTabs` is the small-screen section strip. Type `Group` renamed `NavGroup`; `Section` exported. |
| `apps/web/components/tanduna/AppNav.tsx` | Help group with Getting started. |
| `apps/web/components/tanduna/ProjectWorkList.tsx` | Task rows show acceptance-criteria count and revision as facts, the status tag, and a per-row Brief link to the existing Markdown route. Pull rows note that review stays on GitHub. |
| `apps/web/components/tanduna/PollPolicy.tsx` | New `policyRules`, `contributionRule` and `PolicyRulesTable`: the saved policy as aligned rows (every ballot 1, roles, time on project, confirmed contributions, pledged capacity never counted, ballot cap). Confirmed contributions carry a "Not operational" tag while the policy's contribution weight is 0; a published positive rule would render as "Published rule" without any earning claim. `PollWeighting` uses the table and states plainly that no confirmed-contribution input exists yet. Anonymous standing offers Create account beside Sign in. |
| `apps/web/components/tanduna/LocationBar.tsx` | `Group` gains `flush` for the first group in a column. |
| `apps/web/components/tanduna/Empty.tsx` | `align="start"` for in-group empties; new `HelpLine` (one line of help with its link). |
| `apps/web/app/p/[projectSlug]/layout.tsx` | Passes `ProjectTabs` as the small-screen sub-navigation. |
| `apps/web/app/p/[projectSlug]/page.tsx` | Overview: member count in the bar, the viewer's one next step in the header (Pick a task / About and join / Sign in to join), a help line, Decisions rows with phase and weighting facts, Work rows through `ProjectWorkListTasks`, left-aligned empties with next actions, Properties / People / Discuss in the right column. Same reads as before. |
| `apps/web/app/p/[projectSlug]/tasks/page.tsx` | `?view=open|closed|all` segmented control over the same saved rows, help line to the guide, per-view empty states. |
| `apps/web/app/p/[projectSlug]/proposals/page.tsx` | `?view=open|settled|all` segmented control, rows with phase text, Equal weights / Weighted ballots, recommendation fact; help line; sign-in and create-account actions for anonymous visitors. |
| `apps/web/app/p/[projectSlug]/proposals/[proposalId]/page.tsx` | Same four server actions, unchanged. Layout: bar adds revision and a "How ballots count" jump; Decision as a rules table (status, recorded, next); "Create task from proposal" uses `SubmitButton` so it cannot be double-submitted; help line under the rules. |
| `apps/web/app/globals.css` | Beta label, top-nav button sizing, sidebar project identity and sub-captions, sidebar help foot, small-screen sub-navigation strip, row link and row facts, start-aligned empty, help line, rules table, simplified small-screen preview (the `.td-stage` crop rules are removed; only the Showcase used them). |
| `apps/web/tests/landing-stage-links.test.ts` | New. Renders `StageBody` for a project that is second in the list, in both paths and every step, and asserts every `/p/` and `/projects/` href names that project and none names the first. Also asserts the full stage starts on the first project with `data-project` set. |
| `docs/design/beta-workspace-refresh.md` | This note. |

Untouched though listed as owned: `Tag.tsx`, `PollOptions.tsx`, `components/Shell.tsx`. No auth, guide, MCP, `apps/web/lib`, server, domain, database, config or package manifest changed. The proposal estimate forms are untouched.

## The cross-project link report

Reading the stage source, every href was already derived from the selected campaign object, and each campaign's hrefs were built from its own project slug in `toStageCampaign`. I could not reproduce the mismatch from source alone, so the candidate closes every path I could see and makes the rendered result checkable:

1. Server side, each featured project's task list is filtered by `task.projectId === project.id` and each scoped read is checked by returned slug; the four projects are loaded sequentially in featured order.
2. Client side, the panel is keyed by slug, so a switch discards the previous project's DOM instead of updating attributes on it; nothing survives a tab change.
3. Every panel is marked `data-project="<slug>"`. Root can check in the browser: select Motion Foundry, then run `document.querySelectorAll('[data-project] a[href*="/p/"], [data-project] a[href*="/projects/"]')` and confirm every href contains `data-project`'s value, after each tab switch and after autoplay has cycled.
4. The new test renders the second project's panel and checks the hrefs.

The test proves the render function, not the browser. **Root must verify the tab switch in Chrome** at 1280 and 390, including the "Download the saved brief (Markdown)" anchor, "All N planned tasks", "All tasks" and "View the plan". If the mismatch persists after this candidate, the remaining suspects are outside this ownership: the saved rows themselves (a task saved under the wrong project id would now be dropped and logged with `[landing]`), or the app instance returning another project's rows for a slug (also logged).

## Voting power, as presented

- Landing "Supporters steer the plan": who votes (roster snapshot at opening), what a ballot counts (base 1; a project may publish additions and caps for roles, time and maintainer-confirmed completed contributions; a pledge alone adds nothing), who decides (tally is a signal; maintainer decision separate). A note explains why a project's rule matters when choosing where to help, and states that confirmed-contribution weighting has no input yet and that current polls may use equal weights. No project is promised to raise every vote.
- Product preview and poll page show the poll's actual saved rules in the same table. Confirmed contributions read "Not counted in this poll · Not operational" while the policy's contribution weight is 0. Nothing renders a live earning system.
- Poll list and overview rows show "Equal weights" or "Weighted ballots" from the saved policy.

## Seams root must confirm

- `/guide` and `/auth/sign-up` are linked with literal hrefs from the top navigation, menus, sidebars, help lines, empty states and footer. `tests/nav-routes.test.ts` fails until both routes exist in `apps/web/app`; that is intentional so a dead link cannot ship silently. The other owners author those pages.
- `/p/[slug]/proposals/new` is linked from the product preview's sidebar for anonymous visitors, as the workspace sidebar does for signed-in ones; the route's own sign-in handling applies.
- The per-row Brief link and the stage's brief anchor use the existing `/p/[slug]/tasks/[id]/brief` route; anonymous readability of public projects' briefs was verified earlier by root.
- The `view` query on tasks and proposals is a presentation choice; no server contract changed.

## Correction round 1 (Astra readiness finding)

Finding: the tasks list and the overview's member help said "pick a task, download its brief, and deliver through the project's GitHub repository" while every saved task is BACKLOG and the saved brief states that repository and implementation scope are not configured. The four projects' repositories are now public outside Tanduna, but no linked repository or scope is recorded in the database, so nothing may infer readiness from a slug, a license or a repository's existence.

Change, confined to the owned workspace copy; no action, route or data read changed:

- `apps/web/components/tanduna/ProjectWorkList.tsx` adds `taskReadiness(tasks)` and `readinessHelp(readiness)`. Readiness is read from saved task status alone: READY counts as ready, CLAIMED / IN_PROGRESS / BLOCKED / IN_REVIEW as underway, BACKLOG as planned. No repository, license or slug is consulted.
- `apps/web/app/p/[projectSlug]/tasks/page.tsx`: the help line now reads, when no open task is READY, "Every planned task is still in the backlog. Review the plan and the saved briefs now; work on a task starts when a maintainer marks it Ready and provides its repository and scope." When at least one task is READY it reads "N tasks are marked Ready by a maintainer. Open one, check that its brief names the repository and scope, then deliver through that repository for the maintainer's review. A brief reserves nothing." The subtitle says the brief states whether its repository and scope are configured. The help line is omitted when the project has no tasks.
- `apps/web/app/p/[projectSlug]/page.tsx`: the member next step reads "Review planned tasks" until a task is READY, then "Pick a Ready task" (same link to the task list). The member help line uses the same readiness sentence, or a no-open-task sentence when the Work group is empty. The Work group's footnote states "All planned; none marked Ready yet." or the Ready count, and describes the brief as saved data that states whether repository and scope are configured.

Everything the critic passed is unchanged: the Motion Foundry tab hrefs, the Showcase navigation, the task filters and brief download, the 1440/390/320 layouts, the keyboard and mobile menu, the three tests, typecheck and build.

## Correction round 2 (Astra task-state finding)

Finding: `readinessHelp` ignored the underway count, so a project with no READY task but one or more CLAIMED / IN_PROGRESS / BLOCKED / IN_REVIEW tasks read "every task is in the backlog"; the overview footnote said "All planned" and the member action said "Review planned tasks".

Change, in `ProjectWorkList.tsx` and the two pages that call it; no action or data read changed:

- `taskReadiness` now takes the full task list and counts `ready`, `underway`, `backlog`, `closed` and `open`. Both pages pass every saved task.
- `readinessHelp` distinguishes: nothing saved; nothing open because all tasks are done or cancelled; READY present (delivery wording, plus counts of underway and backlog tasks when present); underway only or underway plus backlog with no READY ("N tasks are underway and none is open to a new contributor right now", then either the backlog wait sentence or "Nothing further is planned yet"); backlog only ("Every open task is still in the backlog…"). Delivery wording appears only in the READY case.
- `readinessSummary` (overview Work footnote): "No tasks saved yet.", "Nothing open; all saved tasks are done or cancelled.", "All planned; none marked Ready yet.", or the counts such as "1 underway, 3 planned. None open to a new contributor." or "2 Ready, 1 underway, 3 planned."
- `readinessAction` (overview member link to the task list): "Pick a Ready task", else "See tasks underway", else "Review planned tasks", else "See tasks".

## Round 3: workspace task page (one added owned route)

`apps/web/app/p/[projectSlug]/tasks/[taskId]/page.tsx` replaced. It was the destination of the new task-list links and rendered unlabelled simulated pledge and accept forms, raw hashes and sparse text.

- Reads the saved project and full task through `app.getScopedTask` with the current viewer, like the public task page; the same 404 collapse applies. No other data read, no server action, no form. The two simulated frontend server actions (`pledgeAction`, `acceptAction`) are removed from this route; backend, domain and runner protocols are untouched.
- Chrome: workspace location bar (project › Tasks › title, "rev N"), Public page link and the one action, Download brief, on the existing `/p/[slug]/tasks/[id]/brief` route. Title with status, revision and, when the repository field is null, a "Repository not configured" tag. Subtitle is the task's readiness sentence. Help line to the guide.
- Reading column: Objective, Work instructions (PlainMarkdown), Acceptance criteria as numbered rows; each has a left-aligned empty state.
- Properties column: Readiness (state, status, revision, task id), Repository (repository id, base commit, with a note that no repository is recorded or that its location is not stored here), Scope (allowed and excluded paths, network policy, permissions), Validation (required commands in order, expected artifact), Go to (All tasks, How contributions work). Code lists reuse `PublicTaskBrief.module.css`; no new stylesheet.
- Readiness per task, from status only: closed (Done / Cancelled); READY ("Marked Ready by a maintainer": the saved status, with the instruction to confirm the repository location and bounded scope with a maintainer first, and the list of fields this revision lacks); CLAIMED / IN_PROGRESS / BLOCKED / IN_REVIEW ("taken, not open to a new contributor"); BACKLOG ("Planned, not marked Ready … nothing here can be executed yet", plus the missing-field list). Downloading is always described as reserving nothing. Slug, license, repositories that exist elsewhere and the repository reference are never read as executability.

### Correction round 4 (Astra readiness finding on the task page)

Finding: `readiness()` labelled any READY task with a non-null `repositoryId` as "Ready for work" with a green "Open to contributors" tag and directed delivery through "the configured repository", although the id is an internal reference, not a checkout location, and base commit, allowed paths, criteria and commands may be missing.

Change, in the route and this note only:

- The "Ready for work" branch, the green tag and the delivery instruction are removed. READY renders as "Marked Ready by a maintainer" with "Saved status: Ready", then "Before starting, confirm the repository location and the bounded scope with a maintainer; neither is stored here", then the fields this revision lacks, then "Downloading the brief reserves nothing and records no work."
- New `missingFields()` reports, from the saved revision alone, whether the repository reference, base commit, allowed paths, acceptance criteria or required commands are absent. The Readiness table shows them under "Missing here" (or "Nothing; all saved fields are present"), and the READY and BACKLOG sentences name them.
- The Readiness footnote now reads, in every state: confirm repository location and bounded scope with a maintainer before any agent work or pull request; the page cannot dispatch an agent; a saved status is not proof that the work can run. The Repository footnote says the reference is an internal id, not a checkout location.
- Underway and closed summaries are unchanged. No domain status was invented and no validation was added. The brief download is unchanged.

### Correction round 5 (headless Chrome header regression)

Finding: at 390px the top navigation's Sign in and Create account buttons stayed visible beside the menu button, so the header scrolled to 433px and the menu button sat off-screen. Cause: `.td-sitenav-btn { display: none }` is declared before the base `.td-btn { display: inline-flex }` at equal specificity, so the base rule won.

Change, in `apps/web/app/globals.css` only: the rule is now `.td-btn.td-sitenav-btn` for both the base (hidden) and the 768px-and-up (inline-flex) declarations, which outranks the base button rule regardless of order. No markup, layout, Frame, task page or other file changed. Root's critic re-renders 390 and 320: the header must fit the viewport with only brand, beta label and menu button; from 768px the two buttons return.

Note for the guide owner (not owned here, so not changed): a contributor's GitHub sign-in identifies the person; a separate GitHub App installation will connect selected repositories, issues, pull requests, reviews and checks. Extra voting weight needs a stable GitHub identity plus accepted work plus maintainer confirmation; a pledge, an account link or an opened pull request alone grants nothing. The repository App connection is not wired yet, so present-tense automatic claims should be avoided. The owned surfaces already say confirmed contributions are not counted and no such input exists.

## What root should inspect

1. **Landing, 1440 and 1280**: top navigation shows Explore, Jams, Guide, Sign in, Create account (or Open workspace); the product preview's sidebar links are keyboard-reachable and open the real pages; Decision column shows the rules table; the "How ballots count" link jumps to the rules on the poll page.
2. **Landing, 390 and 320**: menu contains Getting started, Sign in, Create account; the preview shows location links, title, three options, the rule sentence, the full-poll button and the three section links, with no clipping and no horizontal overflow; Tab order passes through every visible link and nothing hidden.
3. **Stage tab switch** as described above.
4. **Workspace at 1280 and 390**: sidebar identity block and grouped captions; on small screens the section strip under the top bar; overview header's next step for anonymous, signed-in non-member and member; tasks and proposals segmented views with counts and their per-view empties; Brief links download Markdown.
5. **Poll page**: rules table with the Not operational tag; standing notice; cast/replace ballot, open voting, approve/reject, create task all still submit once and re-render from authoritative data; the `?notice=` recovery messages still appear.
6. **Console**: no hydration warnings; no `[landing]` warnings (one would indicate a data mismatch worth reporting).
