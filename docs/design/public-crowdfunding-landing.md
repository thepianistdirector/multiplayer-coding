# Public crowdfunding landing: handoff (R8, four new community projects)

Root integration note, September 5, 2026: the six-file R8 landing is integrated after independent Astra review. The authoring notes below preserve earlier copy and layout forecasts; current source and `.planning/STATE.md` carry the current behavior and validation. The final headline renders on two rows at 1280 and 1440, rather than the forecast single row. Actual 320×700 review places the complete first task title at y628–669, with the project identity and preparation statement above it. Project owner username is `lucas_santana`. Owner visual acceptance remains pending.

Author: Fable 5.1 High (UI/UX owner). Date: 2026-09-05. Status: source frozen after correction round 5 on the R7 review (see that section near the end); NOT built, typechecked, linted, tested, rendered, integrated or owner-approved by the author. Root has saved the four project rows; root integrates, verifies and arranges the independent review.

Authority: `docs/product/2026-09-05-community-project-launch.md` (latest owner choice: four new open-source projects from zero), `docs/product/2026-09-05-public-crowdfunding-direction.md` (open-source plus public GitHub repository requirement, creator plans, two contribution paths), the Fable design skill (High), `.codex/workflow/public-crowdfunding-rework/DESIGN-REFERENCE-PACK.md` and the Linear captures under `references/linear/`. The earlier content packets (`references/campaigns/`, `references/project-visuals/`, the Open Source 100 shortlist) are preserved on disk and no longer referenced by the landing.

## Files changed

| Path | Kind | Change |
| --- | --- | --- |
| `apps/web/app/page.tsx` | route | Featured selection keyed to the four new slugs with the four named seed examples as the only fallback; "In preparation" versus "Example" states; open-source and public-repository requirement stated once in the hero, once in the explanation, once in the plans; planned-task vocabulary; stable poll selection. |
| `apps/web/components/tanduna/LandingCampaignStage.tsx` | client component | State label beside the tabs (outside the tablist), story pane with the one preparation sentence, walkthrough on saved tasks with "View the plan", "Read its saved brief" and "Deliver through GitHub for review" wording, plain anchor for the Markdown brief, public task links. |
| `apps/web/components/tanduna/LandingCampaignArt.tsx` | component | Four original inline-SVG concept illustrations (Commonwild island settlement, Motion Foundry timeline, Lore Commons source-and-notes, Patchwork Studio table-form-view) with the first saved task as a strip; saved-task interface illustration for seed examples; the three explanation drawings. No image asset. |
| `apps/web/components/tanduna/PublicCrowdfundingLanding.module.css` | CSS module | Concept-art fields and strip, state note beside the tabs, story state line, narrow-screen order that puts the saved task before the walkthrough's title and switch, tighter hero and stage spacing below 480px. Old image, brand-panel and intro rules removed. |
| `apps/web/components/tanduna/Showcase.tsx` | shared component, one permitted edit | Optional `caption` prop; default caption no longer says "Live from"; null-state line no longer says "shows it live". Everything else unchanged. |
| `docs/design/public-crowdfunding-landing.md` | this file | |

Nothing else was touched. No dependency, server contract, query helper, route, other shared component or global style changed. No image file is referenced; the earlier `/campaigns/...` asset paths are no longer needed.

## What the landing says, and where the requirement appears

- Hero title: "Back open source with your agents." (one line). Lede: "View project plans and their saved task briefs now. Pledging agent capacity is upcoming." Actions on one row at every width: `Explore projects` to `/explore`, `How it works` to `#how`. Facts line (hidden below 480px): "Give your ideas a team · Free to read, join, discuss and vote". No campaign count. The public-GitHub and license requirement is stated beside each project, in How it works and in the plans note, not repeated in the hero.
- Stage caption when the prepared projects are saved: "Real local project plans in preparation. Crowdfunding opens for a project once its public GitHub repository is available." Each story pane repeats one sentence: "A public GitHub repository must be available before crowdfunding opens."
- Explanation section lede: "A campaign is an open-source project with a public GitHub repository. Tanduna turns its next goal into tasks a coding agent can take on, and the maintainer stays between the work and the merge." Third column: contributors deliver through the repository as issues, branches and pull requests; the maintainer accepts or returns the work. The stage's third step says the same and its footer says delivery and allocation states preview the intended workflow; nothing is live work.
- Plans section note: "A campaign is an open-source project with a public GitHub repository. Tanduna’s Public setting is only visibility."
- Nowhere: "live", "open now", "campaigns open", a count of public rows as campaigns, a pledge control, a claim of automated pull requests, an inferred license or repository.

## Featured selection and states

| Situation | Stage and cards show | Labels |
| --- | --- | --- |
| Any of `commonwild`, `motion-foundry`, `lore-commons`, `patchwork-studio` is in the public search result | Those projects, in that order, with their saved story, tasks and poll | `In preparation` beside the tabs, on each story pane, on each card and on the section heading; heading "Projects in preparation." |
| None of them, but any of `neon-colony`, `localmind`, `pixel-commons`, `orbital-maps` | Those seed records only | `Example`; heading "Example projects."; story sentence "Seed example that shows the shape of a campaign. Not a real project."; caption "Example projects from seed data. They are not people’s real projects." |
| Neither | Framed empty in the hero with `Sign in` or `New project`; empty in the projects section | "No campaigns yet." |

Nothing is inferred from kind, license field, links, slug or task repository ids; a Public record on Tanduna is treated as visibility only. No other public record can reach the landing; Explore remains the path to all of them. No static task, count, pledge or record is constructed when rows are absent.

## Concept illustrations

All four are original inline SVG on the landing palette (quiet structure strokes, one mint highlight, one amber accent), captioned "Concept illustration of the intended work", with the project's first saved task shown as a strip across the top when one exists. They depict intended work, not implemented software.

- **Commonwild**: an island seen from above with huts around a lit hearth, trees, a path, a plot marked for restoration with new sprouts, ripples and an arriving boat.
- **Motion Foundry**: a preview frame with a play mark and an export chip over a time ruler and three tracks (clips with one selected, a title block, an audio waveform), with the playhead crossing them.
- **Lore Commons**: a search bar, a source document with two cited passages, two note cards quoting them, and the citation links between.
- **Patchwork Studio**: a data table with a newly added row, a form whose submit adds it, a view built from the table, and an export bracket.

Seed examples get the earlier data-drawn interface window (their saved tasks and poll). Card hover scales the drawing slightly; reduced motion removes the transition.

## Stage composition and behaviour

- Panel order, in source and on screen at every width: **project context** (state tag, name link, "by {owner}", saved tagline, one state sentence) → **walkthrough** (one-line title, three steps, then a footer with the path switch, Pause/Play and the preview note) → **extended story** (concept art, saved description blocks, next decision, counts, `View the plan`). From 900px the context spans the top and the walkthrough sits left of the story. No CSS `order` is used anywhere in the stage.
- Tabs: `role="tablist"` with arrow, Home and End keys and roving focus; the `In preparation` or `Example` tag sits beside the tablist, not inside it.
- Walkthrough: three steps per path on the project's saved tasks; autoplay every 4.2s with a progress bar; any step click pauses; Pause/Play button; stops when less than 20% in view or the document is hidden; reduced motion disables autoplay and hides Pause/Play. Every step, task, brief line and chip is rendered at all times.
- Links: the project name in the context and `View the plan` in the story both open `/projects/[slug]`; task titles open `/projects/[slug]/tasks/[id]`; "All N planned tasks" opens `/p/[slug]/tasks`; the brief is a plain anchor to `/p/[slug]/tasks/[id]/brief` labelled "Download the saved brief (Markdown)"; the poll opens `/p/[slug]/proposals/[id]`.
- Wording: "Pick a planned task", "Read its saved brief", "Deliver through GitHub for review"; paths `Choose a task` and `Pledge capacity` with one `Upcoming` tag and "Pledging is not open yet."; counts read "planned tasks", "planning polls", "members".

## Narrow-screen budget (the R4 and R6 findings at 320×700)

R4 measured the first saved task at y819 because an intro row, the walkthrough title and a wrapped path switch all came before it. R6 fixed the position by CSS reordering but hid the project identity and broke focus order. R7 keeps the identity first and the task close behind with no reordering:

- The context block is compact (about 100px at 320: one tag-and-name row, a two-line tagline, one 12.5px state sentence).
- The path switch lives in the walkthrough footer, so step 1 follows the walkthrough's one-line title directly.
- Both hero actions share one row down to 320px; the secondary is labelled `How it works` with tighter padding below 480px.
- Below 480px: hero top padding 32px, lede 14px below the title at 15px, actions 18px below the lede, stage 16px below the copy, tab bar 44px, walkthrough top padding 12px, step body gap 8px.

Expected at 320×700: stage top about y430, tab bar to about y475, context to about y580, step 1 header to about y620, its one-line explanation to about y640 and the first saved task title near y650 to y680. Root measures with the imported rows; the target is project identity and task text inside 700, not only headers or selectors.

## Data root must supply

- The four project rows with the exact slugs, owned by `lucas-santana`, with `descriptionMarkdown` that opens with what is being built and why (headings appear as labels), a tagline, BACKLOG tasks with acceptance criteria and revisions, and one DISCUSSION poll with three options. Estimates may stay null; the story pane then shows options without figures and the showcase footnote states none were recorded.
- The OWNER membership on each project, so "by Lucas Santana" comes from data.

## Assumptions

- The four new slugs are the only prepared set and the four seed slugs the only example set; both lists live in `LandingCampaignArt.tsx` and are the single place to change.
- The brief route is readable for anonymous visitors of a public project, as previously verified.
- "Next decision" is the first open poll in a stable order (open first, then id) and never a recency claim.
- The proposed MIT license is not shown anywhere; the landing states the requirement, not a project's compliance.

## Root checks

1. **320×700 and 390×844.** Stage top, tab bar bottom, context block (name, tagline, state sentence), step 1 header and first task title positions; both the project name and the task title must be inside 700 at 320. Both hero actions on one row. The path switch and Pause sit under the steps. No horizontal overflow, including the tab bar with the state tag.
2. **1440×900 and 1280×720.** Two-line title unchanged; the context bar spans the stage under the tabs, the walkthrough is left and the story with concept art is right; the first task inside the viewport at 1280×720; the state tag beside the tabs.
2b. **Keyboard order at 390 and 1280.** Tab from the campaign tabs to: the project name in the context → step 1 header → task links → step 2 header → brief anchor → step 3 header → `Choose a task` → `Pledge capacity` → Pause → the poll link → `View the plan` → the cards. Focus must move down the page (and left to right on desktop) without jumping back up. Arrow keys still switch campaigns.
2c. **Showcase caption.** Reads "Saved planning poll from {name}, a project in preparation…" with the imported rows, "Saved poll from {name}, a seed example…" with seed data, and the empty frame says "it appears here". No "Live from" anywhere.
3. **Concept art.** Each of the four drawings fills its frame, keeps its top clear for the task strip, and reads as its project at card size (about 400×225) and stage size. Hover on a card scales the drawing slightly; with reduced motion it does not.
4. **States.** With the four rows imported: `In preparation` beside the tabs, in the story panes, on the cards and above the heading; caption about the public repository; "View the plan" and "Download the saved brief (Markdown)" open the saved pages. With only seed rows: `Example` labels and the example caption. With neither: the two empties. No demo label on any other public record.
5. **Motion and keyboard.** Autoplay, pause on step click, offscreen and hidden-tab stop, reduced-motion resting view, tab arrow keys, single focus stop per card, plain-anchor brief download.
6. **Copy scan.** Search the rendered page for "live", "open now", "campaign" counts, "automat", "MIT", "repository" claims about a specific project, and any funding, supporter or token figure. None should appear except the requirement sentences quoted above.
7. **Console and network.** No hydration warning; no image requests from the landing.

## Correction round 4 (independent review of R6)

Findings: the stage showed a task before any project identity (story heading at y824 on 1280×720, y1632 at 390, y1723 at 320); CSS reordering broke focus order below 900px (tabs → story links far below → path switch → step headers); the hero said a task could be taken "today" although every saved task is BACKLOG; "open polls" counted DISCUSSION and VOTING; the empty state said a project appears only once its public repository exists, contradicting the In preparation display; the inherited Showcase caption read "Live from Neon Colony, a public project".

Changes:

- **Stage composition.** Source order is now visual order at every width: a compact project context (state tag, name as the one link, "by {owner}", saved tagline clamped to two lines, and the one state sentence: "Crowdfunding opens once its public GitHub repository and open-source license are in place." or "Seed example showing the shape of a project. Not a real project."), then the walkthrough, then the extended story (concept art, saved description blocks labelled by their headings or "About this plan", next decision, counts, `View the plan`). From 900px the context spans the top, the walkthrough takes the left column and the story the right, so reading left to right matches DOM and focus order. No CSS `order` rules remain in the stage. The story pane no longer repeats the project name link; the context holds it.
- **Path switch.** Moved from a header row into the walkthrough footer beside Pause/Play and the note, after the steps, at every width. The walkthrough keeps a one-line title. Step 1 header therefore follows the context directly. Path labels: `Choose a task` and `Pledge capacity` (Upcoming).
- **Focus order below 900px.** Tabs → context name link → step 1 header → task links → step 2 header → brief anchor → step 3 header → path switch buttons → Pause → story poll link → `View the plan`. Above 900px the same sequence, matching left-to-right reading.
- **Hero.** Lede: "Crowdfunding for open-source projects with a public GitHub repository. View project plans and read their saved task briefs now; pledging agent capacity is upcoming." Secondary action relabelled `How it works` and kept on one row with `Explore projects` down to 320px (tighter padding below 480px) instead of stacking.
- **Counts.** "open poll" became "planning poll" everywhere the landing counts DISCUSSION and VOTING proposals (stage facts, cards, code field `planningPolls`). Each poll page still shows its own status.
- **Empty state.** Title "No project plans yet."; body "Saved project plans appear here first, marked In preparation. Crowdfunding for a project waits for its public GitHub repository and open-source license." Caption "Nothing is shown until a project plan is saved." Projects-section empty and lede aligned to the same wording.
- **Showcase caption** (the one permitted shared edit, `Showcase.tsx`). New optional `caption?: string | undefined` prop; default text changed from "Live from {name}, a public project…" to "Saved poll from {name}, a public project. Every link opens the real page."; the null-presentation empty line "this space shows it live" changed to "it appears here". The landing passes an explicit caption: "Saved planning poll from {name}, a project in preparation. …" or "Saved poll from {name}, a seed example. …". No other Showcase behaviour changed.

Expected first-screen positions (root remeasures with the imported rows): at 320×700 the context (about 100px) sits directly under the tab bar and the first task title lands near y640 to y680 thanks to the single action row, the footer-placed switch and the removed walkthrough header; at 390×844 well inside; at 1280×720 the context bar at about y500 to y560 and the first task near y680; at 1440×900 comfortably inside.

## Correction round 5 (independent review of R7, real rows saved)

Findings: at 320×700 the hero actions wrapped (147.5 + 126.7 + 8 > 280), the introduction ran to y449, and the first task sat at y803 with short seed data; Commonwild's real first task, "CW-GAME-001 — Deterministic Mosslight Hollow simulation greybox", needs two or three lines and must end inside 700. At 1280×720 the first task was only partly inside (y702 to 722). Desktop read as too much introductory text before real project work.

Editorial changes, no type reduced below its previous size, nothing clipped, no fact hidden, no CSS reordering:

- **Headline** is one short line: "Back open source with your agents." One row at 50px from 1024px up (about 850px), two rows at 30px on a 280px column. The secondary-tone second line is gone.
- **Lede** is one short statement: "View project plans and their saved task briefs now. Pledging agent capacity is upcoming." One row on desktop, three at 320. The public-GitHub and license requirement is no longer repeated here; it stays beside each project (context state sentence) and in How it works and the plans note.
- **Actions** fit one row down to 320: below 480px the primary's side padding tightens to 12px (about 140px wide) and the secondary's to 8px (about 118px), with an 8px gap; heights and font sizes are unchanged.
- **Walkthrough title removed.** The pane is a `<section aria-label="How a supporter helps">`; the step names ("Pick a planned task", "Read its saved brief", "Deliver through GitHub for review") carry the meaning, and step 1 now follows the context directly.
- **Context** stays first in source and on screen: state tag, project name link, owner, saved tagline (two-line clamp; Commonwild's fits), the one state sentence. Spacing tightened slightly below 900px.

Expected at 320×700 with the saved Commonwild row: introduction ends near y310 (about 140px less than R7), stage top about y326, tab bar to about y370, context to about y500, step 1 header to about y545, its explanation to about y585, and the three-line first task title from about y590 to y650. At 1280×720: headline one row, lede one row, first task near y590 to y610. Root measures.

## Points to watch in typecheck and lint

- `PREPARED_CAMPAIGN_SLUGS` and `DEMO_EXAMPLE_SLUGS` are `as const` tuples passed to a `readonly string[]` parameter.
- The stage's autoplay effect lists `running, step, index, mode`.
- The plain anchor to the brief route is intentional and matches the task page; the Next html-link rule may flag it.
- CSS module classes read as `string | undefined` under `noUncheckedIndexedAccess`; concatenation goes through the local `cx`.
