# Public task brief: implementation handoff

Author: Fable 5.1 XHigh (UI owner). Date: 2026-09-05. Status: source frozen; NOT built, typechecked, linted, tested or rendered by the author. Root integrates, runs the checks below and arranges the Astra inspection.

Authority: `SOURCE-MANIFEST.md`, `DESIGN-SKILLS.md`, the Tanduna Fable design skill, `docs/product/2026-09-05-public-crowdfunding-direction.md`, `docs/product/task-work-brief.md` and the accepted Linear foundation in `docs/design/tanduna-linear-ui.md`.

## Files changed

| Path | Kind | Change |
| --- | --- | --- |
| `apps/web/app/projects/[projectSlug]/tasks/[taskId]/page.tsx` | new route | Public task detail. `getApp`, `currentActor`, then `loadOrNotFound(() => app.getScopedTask(projectSlug, taskId, viewerId))`; renders `PublicTaskBrief` inside `SiteFrame`. |
| `apps/web/components/tanduna/PublicTaskBrief.tsx` | new component | Server component rendering saved project and task facts, the download anchor and the facts column. |
| `apps/web/components/tanduna/PublicTaskBrief.module.css` | new stylesheet | Page-scoped rules, imported only by the component. |
| `docs/design/public-task-brief.md` | this file | |

Nothing else was touched. The workspace execution page at `apps/web/app/p/[projectSlug]/tasks/[taskId]/page.tsx`, `CampaignProject`, shared primitives, `globals.css`, `lib/`, every server package and every test are byte-identical.

## Data read and download href

- Read: `app.getScopedTask(projectSlug, taskId, viewerId)` from `AppContract`, wrapped in `loadOrNotFound`. Private, forbidden and missing tasks collapse to the ordinary Next 404, matching the public project page and the brief route. No new query, wrapper, endpoint or fallback object.
- Task type: the server index exports `Project` but not `Task`, so the component derives `SavedTask` from `Awaited<ReturnType<AppContract['getScopedTask']>>['task']`. No import from persistence internals.
- Download: an ordinary `<a href="/p/{project.slug}/tasks/{task.id}/brief">` labelled `Download Markdown brief`. The existing GET route returns the `text/markdown` attachment with its own filename. It is a plain anchor, not `Link`, because the target is a route handler that returns a file, and it carries no `download` attribute so the server's Content-Disposition governs and a non-attachment response stays visible rather than being saved as a file.
- Back: `Link` to `/projects/{project.slug}` labelled `Back to project`. Breadcrumb links to `/explore` and the project. The repository notice links "project maintainer" to `/p/{project.slug}/members`. No other links or controls exist.

## Page structure

1. **Breadcrumb**: Explore › project name › task title. The task crumb truncates with a `title` attribute; below 640px the Explore crumb hides and the project stays a link, the same rule as the location bar.
2. **Header**: `StatusTag` (task tone, humanized status) and a `Revision {n}` tag; h1 task title; the saved objective rendered by `PlainMarkdown` as a 16px lede; actions `Download Markdown brief` (primary) and `Back to project` (ghost); one hint line: saved instructions for your own agent, downloading does not reserve the task or verify that any work ran.
3. **Main column**: `Work instructions` (saved body through `PlainMarkdown`) and `Acceptance criteria` with the count, rendered as an ordered list of bordered items numbered by CSS counter, each criterion shown as saved with `pre-wrap` so multiline criteria keep their lines.
4. **Facts column** (`aside`, after the main column in DOM order): `Contributing` (three steps: hand the brief to your agent; work in the repository the maintainer names from the saved base commit when there is one; open a pull request on GitHub, where a maintainer reviews it and GitHub is the record), plus one line with the project's declared license and that public visibility is not a license grant. `Task` (task ID, wave, prerequisites, required model, required effort). `Repository` (repository ID, base commit, and a notice that the location is not stored here and must come from a project maintainer before starting). `Scope` (allowed paths, excluded paths). `Validation` (required commands numbered in saved order, expected artifact).

Desktop is a two-column grid (main plus a 300px column) inside the same 1280px page width as the public campaign page. At and below 900px it is one column in the DOM order above. Below 420px the two action buttons stack full width and fact labels sit above their values.

## Truthful missing states

| Field | Shown when absent |
| --- | --- |
| Objective (empty after trim) | `No objective saved.` |
| Work instructions (empty after trim) | `No work instructions saved.` |
| Acceptance criteria (zero) | `Empty` box: `No acceptance criteria saved.` with the line that this revision does not say what done means and to confirm with a maintainer. Count shows `0`. |
| Repository ID, base commit, expected artifact (null) | `Not configured` in muted tone |
| Allowed paths, excluded paths, required commands (empty) | `None saved` |
| Repository location | Always: not stored here, get it from a project maintainer before starting work. No URL or name is inferred. |
| Wave | Always `Unassigned` |
| Prerequisites, required model, required effort | Always `Not configured` |
| Project license (null) | `not declared` |

The absent-value words match the downloaded brief so page and file agree.

## Kept off the page

Network policy (the manifest's optional suggestion was overridden by the owner prompt), secret scope, maximum execution permissions, revision hash and revision ID, pledges, leases, runners, protocol details, project ID, dates, owners, funding, progress, estimates and any example instruction or default. No form, pledge, claim, reserve, run, install, connect or disabled control. No agent is started and no execution is verified.

## Rendering choices to know about

- `PlainMarkdown` renders the objective and body. It shows inline syntax and fences as written; the module adds `white-space: pre-wrap` to its paragraphs and list items so saved code and line breaks keep their structure instead of collapsing. A fenced block that contains a blank line splits into two paragraphs; that is a limit of the existing renderer, not new behaviour.
- Criteria, paths, commands, IDs and the expected artifact use `overflow-wrap: anywhere` with `pre-wrap` where the text is multiline, so long tokens wrap rather than overflow at 320px.
- The module's rules are unlayered and the global classes live in `@layer components`, so the scoped `.td-prose` overrides win regardless of specificity.
- The public breadcrumb is the component's own `nav > ol`, following `CampaignProject`, rather than the workspace `Bar`, whose sticky `top: 0` would slide under the 64px sticky site navigation of `SiteFrame`.

## Assumptions

- `/p/{slug}/members` is readable by anonymous viewers of a public project, as the public project page already links it for every viewer.
- "Contributing" steps describe today's manual path only. The future CLI and observed-run evidence are not mentioned because nothing on this page depends on them.
- The revision tag is the saved revision number. It is the only revision fact shown.

## Unsupported behaviour (not blockers)

- No wave, dependency, required-model or required-effort fields exist in `TaskRevisionFields`; the page states their absence and makes no call for them.
- No repository location or URL exists in the schema.
- `CampaignProject` still sends task rows to `/p/{slug}/tasks/{id}`. Changing that href to this route is the follow-up the manifest assigns to the `CampaignProject` owner after integration.
- No page `metadata` is set; the public project page does not set one either.

## Points to watch in typecheck and lint

- `styles.x` reads as `string | undefined` under `noUncheckedIndexedAccess`; every use is a `className`, which accepts it.
- `role="list"` on the criteria `ol` restores list semantics in Safari when `list-style: none` is set. If the shared ESLint config enables `jsx-a11y/no-redundant-roles`, remove the attribute; nothing else depends on it.
- `data-empty` and `data-ordered` are hyphenated attributes and are not type-checked by React's JSX types.
- Route hrefs: `/explore`, `/projects/[slug]`, `/p/[slug]/members`, `/p/[slug]/tasks/[id]/brief`. All exist in the current app tree, which the route-inventory test should confirm.

## Root checks

1. **Build and typecheck**: `pnpm typecheck`, `pnpm lint`, `pnpm build` for `apps/web`. The author ran none of them.
2. **Desktop 1280x720**: seeded public project task, signed out and signed in. Breadcrumb, tags, title, objective, both actions and the hint visible in the first screen; two columns below with the facts column at 300px; no horizontal overflow.
3. **390x844 and 320x700**: one column in the order header, instructions, criteria, Contributing, Task, Repository, Scope, Validation. Explore crumb hidden, project crumb still a link, task crumb truncated with the full title in `title`. Both buttons full width below 420px and at least 38px tall. Document width equals viewport width.
4. **Long content**: a task whose title, task ID, repository ID, base commit, allowed path and required command each exceed the column width (the seeded `Map \`survey\` sites` task plus one authored long value). Every value wraps inside its box at 320px. A multiline criterion keeps its line breaks. A body with a fenced block keeps line breaks inside the paragraph.
5. **Empty optional fields**: a task with null repository ID, base commit and expected artifact, empty path and command lists, empty body and goal, and zero criteria. Expect the exact words in the missing-states table, the `0` count, the dashed `Empty` box, and the repository notice still present.
6. **Missing and private tasks**: `/projects/{slug}/tasks/missing` and a private project's task as an anonymous viewer both render the ordinary 404 page, not an error boundary.
7. **Download**: click `Download Markdown brief`. Expect a `200` with `text/markdown; charset=utf-8`, `Content-Disposition: attachment; filename="{slug}-{taskId}-work-brief.md"`, `Cache-Control: private, no-store`, and the page still open afterwards. Open the file and compare its objective, instructions, criteria order, repository ID, base commit, paths, commands and expected artifact against the page.
8. **Keyboard**: Tab order is skip link, site navigation, breadcrumb (project link, plus Explore at 640px and above), `Download Markdown brief`, `Back to project`, `project maintainer`, then nothing else. Each stop shows the mint focus ring. The skip link lands on the page content.
9. **Accessible names**: h1 is the task title; `aside` is named `Task details`; each section heading is referenced by `aria-labelledby`; the breadcrumb is `nav[aria-label="Breadcrumb"]` with `aria-current="page"` on the task crumb.
10. **Console and network**: no console errors or warnings on load; the only requests are the page, static assets and, on click, the brief GET. No request to any other endpoint.
11. **Contrast**: muted `Not configured` values and the hint line against the surface; the mint criterion numbers against the item background.
12. **Workspace page unchanged**: `/p/{slug}/tasks/{id}` still renders the pledge and acceptance surface exactly as before.

## Follow-up: crowdfunding requirement and preparation state (2026-09-05, Fable 5.1 High)

Owner correction applied across the public product: token crowdfunding requires an open-source project with a public GitHub repository, public visibility alone is neither, and current project reads expose no observed repository or verified license facts. This page now says so where a contributor decides.

Changes in `PublicTaskBrief.tsx` and its module:

- Header hint. For a task in any status other than `BACKLOG`: saved instructions for your own coding agent; downloading does not reserve the task, start anything or verify that any work ran. For a `BACKLOG` task: saved planning data for a task the maintainers have not marked ready, with the same non-reservation statement. The download anchor is unchanged and still returns the saved brief.
- Contributing. For non-`BACKLOG` work the three existing steps remain (hand the brief to your agent, work in the repository the maintainer names, open a pull request on GitHub). For a `BACKLOG` task the heading reads "Reviewing this plan" and the steps are: read the saved objective, instructions and criteria as planned work; download the brief for reference as planning data, not a work order; wait for a maintainer to mark the task ready and supply the repository and scope before any agent work or pull request. No new control or API.
- Below the steps: "Declared license: {licenseLabel}" using the shared helper (so `Not declared` matches the project pages), one sentence that a declaration is not a verified repository license and public visibility is not a license grant, then the shared requirement: "Token crowdfunding needs an open-source license and a public GitHub repository, confirmed by the maintainers. Public repository and repository license confirmation are not recorded here yet." The second sentence names the missing confirmation without denying a declared license shown above it.
- Repository notice adds that no public GitHub repository is confirmed for this project.
- Stylesheet: `.hint + .hint` spacing only (kept; the header currently renders one hint).

Nothing is inferred from slug, kind, `licenseSpdx`, link labels or the task's repository ID. The route file is unchanged. The four new community projects (Commonwild, Motion Foundry, Lore Commons, Patchwork Studio) arrive as `BACKLOG` tasks with null estimates, so their task pages show the backlog hint, `Not configured` repository facts and a downloadable brief of saved data.

Missing backend seam: a project-level observed public repository and verified license fact. Until a read exposes it, no UI can show a task or project as crowdfunding-ready.

## Follow-up: full saved story on the public project page (2026-09-05, Fable 5.1 High)

Files: `apps/web/app/projects/[projectSlug]/page.tsx`, `components/tanduna/CampaignProject.tsx`, `CampaignProject.module.css`.

- The public project route now also calls the existing scoped read `getProjectCampaignContent(app, projectSlug, viewerId)` inside the same `Promise.all`, with the same viewer and `loadOrNotFound` handling as its other reads, and passes only `storySections` to `CampaignProject`. Cover and links from that read are not rendered in this packet.
- `CampaignProject` takes `storySections: readonly { heading; bodyMarkdown }[] | null`. Inside "The project story" it renders every section that has a non-blank heading or body, in stored order, always expanded: an `h3` with the saved heading and the saved body through the existing `PlainMarkdown`. Headings, task titles and wave names are stored text; a "Proposed wave" section is a plan, not a schedule, and nothing is summarised or generated.
- When `storySections` is null or contains no non-blank section, the previous behaviour is unchanged: the description through `PlainMarkdown`, or the tagline fallback. The hero excerpt still comes from the description.
- Stylesheet: `.storySections` (grid, 36px gaps, 760px measure, 52px indent matching the description story) and `.storySection` heading/prose rules; at 650px and below the indent drops to 0 and type tightens. Long headings and words wrap with `overflow-wrap: anywhere`.

Root checks: a new community project shows Project stage, vision, first milestone, who can help, the three proposed waves with their task titles, growth opportunities and what contributing means, in that stored order, at 1280 and 320 without overflow; a seed project without saved sections still shows its description; a project with neither shows the tagline; project → task → brief still works unchanged.
