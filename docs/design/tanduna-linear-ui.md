# Tanduna visual reset on the Linear reference: implementation handoff

Author: Fable 5.1 XHigh (UI/UX owner). Date: 2026-09-04. Status: source frozen; NOT built, typechecked, linted, tested or rendered by the author. Root runs focused tests, web lint/type/build and browser flows, then arranges an independent critic.

Owner selection: Linear for landing and product ("i choice Linear Yes"). This pass rebuilds the visual system from that reference and applies it to the first connected slice: landing, discovery, public project, home, project workspace, proposals and polls, conversations, members, and project creation. The former serif/amber/graphite direction is gone from every owned file; shared CSS still leaves untouched routes readable.

## Paths written

| Path | Kind | What changed |
| --- | --- | --- |
| `apps/web/app/globals.css` | shared CSS | New token values, single sans-serif stack, marketing and workspace layout classes, rows, tags, controls, forms, poll, thread and composer styles. Token names unchanged. |
| `apps/web/components/Mark.tsx` | component | New Tanduna mark: rounded tile with the T glyph; accent and mono tones. |
| `apps/web/components/tanduna/Icon.tsx` | new | 29 stroke icons on a 16px grid for sidebar rows, bars and cards. |
| `apps/web/components/tanduna/Brand.tsx` | component | Mark + wordmark link. |
| `apps/web/components/tanduna/DisclosureMenu.tsx` | client | Label may be an icon; `summaryAriaLabel` names it. |
| `apps/web/components/tanduna/Frame.tsx` | component | `SiteFrame` (64px top navigation), `AppFrame` (220px sidebar + rounded content panel, 44px mobile strip with menu), `SidebarHeader`, `GlobalLinks`, compatibility `Frame`. `aside` prop removed; no caller used it after this pass. |
| `apps/web/components/tanduna/LocationBar.tsx` | new | `Bar` (breadcrumb + context actions, `preview` mode), `ViewBar`, `Seg`, `ContentTitle`, `Group`. |
| `apps/web/components/tanduna/Avatar.tsx` | new | Initials from the real display name. |
| `apps/web/components/tanduna/Tag.tsx` | component | Dot pill; `StatusTag`; new `StatusDot` for rows. |
| `apps/web/components/tanduna/ProjectListItem.tsx` | component | Linear-style row: icon, name, tagline, right-aligned meta. |
| `apps/web/components/tanduna/AppNav.tsx` | component | Home sidebar with icons and nested groups; accepts `viewer`. |
| `apps/web/components/tanduna/ProjectNav.tsx` | component | Project sidebar: sections nested under the project caption, channels, other/your projects. `projectGroups`, `projectSections`, `ProjectMenuLinks`, `ProjectTabs`, `ProjectPeople` kept. |
| `apps/web/components/tanduna/PollOptions.tsx` | component | Option cards with aligned fact rows (estimate, basis, source, risks) and tallies; outcome box. Exports unchanged. |
| `apps/web/components/tanduna/PollPolicy.tsx` | component | Restyled standing notice, weighting text and roster disclosure. Logic unchanged. |
| `apps/web/components/tanduna/PollAdvisory.tsx` | component | Box labelled "Saved recommendation" with an "Author input" tag. |
| `apps/web/components/tanduna/PollProposalForm.tsx` | client | Same behaviour and field names; new form primitives and classes. |
| `apps/web/components/tanduna/Composer.tsx` | new client | Channel composer with nonce, draft preservation and Cmd/Ctrl+Enter. |
| `apps/web/components/tanduna/ProjectCreateForm.tsx` | new client | Controlled new-project form on `useActionState`. |
| `apps/web/components/tanduna/Showcase.tsx` | new | Landing product presentation from real data; labelled illustrative example poll. |
| `apps/web/app/page.tsx` | route | Landing. |
| `apps/web/app/explore/page.tsx` | route | Discovery. |
| `apps/web/app/projects/[projectSlug]/page.tsx` | route + join action | Public project page. |
| `apps/web/app/app/page.tsx` | route | Home. |
| `apps/web/app/app/projects/new/page.tsx` | route + create action | New project. |
| `apps/web/app/p/[projectSlug]/layout.tsx` | layout | Workspace chrome only. |
| `apps/web/app/p/[projectSlug]/page.tsx` | route | Project overview with properties column. |
| `apps/web/app/p/[projectSlug]/proposals/page.tsx` | route | Proposal list grouped by state. |
| `apps/web/app/p/[projectSlug]/proposals/new/page.tsx` | route + action | Authoring. Action unchanged. |
| `apps/web/app/p/[projectSlug]/proposals/[proposalId]/page.tsx` | route + actions | Poll detail. `castBallotAction`, `openVotingAction`, `decideAction` unchanged; `toTaskAction` byte-identical. |
| `apps/web/app/p/[projectSlug]/channels/[channelId]/page.tsx` | route + send action | Thread and composer. |
| `apps/web/app/p/[projectSlug]/members/page.tsx` | route | Members grouped by role. |
| `apps/web/lib/conversation-form.ts` | new pure | Blank test, field reading, saved-draft resolution, nonce. |
| `apps/web/lib/project-create-form.ts` | new pure | Values, slug derivation, validation, pricing sentence, rejection wording. |
| `apps/web/tests/conversation-form.test.ts` | new vitest | Whitespace preservation, nonce handling, draft resolution. |
| `apps/web/tests/project-create-form.test.ts` | new vitest | Slugs, edited-slug protection, validation, input shape, pricing, rejections. |
| `docs/design/tanduna-linear-ui.md` | this file | |

Unchanged: `Shell.tsx`, `Empty.tsx`, `NavLink.tsx`, `PlainMarkdown.tsx`, `SubmitButton.tsx`, `labels.ts`, `lib/poll-form.ts`, `tests/poll-form.test.ts`, every package, migration, API route, actor/session/sign-in module, runner, lease and task execution code.

## Visual system and the reference details it matches

- Canvas `#08090a`, primary text `#f7f8f8` (reference: `rgb(8,9,10)` and `rgb(247,248,248)`). Content panel `#0f1011` with a 1px `#1f2023` border and 8px radius, inset 8px inside the app frame, matching the rounded panel in the header reference. Sidebar sits on the canvas.
- Type: `Inter Variable, Inter, -apple-system, SF Pro, Segoe UI, Roboto, Helvetica, Arial` from the machine; no font dependency. `--font-serif` now aliases the sans stack so nothing serif can render.
- Hero: `clamp(36px, 4.25vw, 64px)` at line-height 1, weight 510, tracking -0.022em (reference 64px/64px, 510, -1.408px). Container 1344px with 32px side padding: text starts at x=116 on 1512 and x=80 on 1440 (reference x=114). Top padding `clamp(96px, 13.75vw, 208px)` under a 64px nav puts the title at y≈272 on 1512.
- Sidebar rows 28px, 13px, 8px icon gap, 7px side padding, 8px radius; captions 12px/14px muted; selected row is a subtle lighter fill (reference sidebar comparison: smaller icons, muted inactive text, extra vertical padding).
- Location bar and view bar 40px each; content title 20px/26.6px weight 510 (reference structure image).
- Rows 40px with hover fill, status dot, 14px/500 title, 12.5px subtitle, right-aligned 12px meta; group headers 32px with count and one link.
- One accent, mint `#4cc9a2`, used for focus ring, selection, radios, meters and the workspace primary button. Marketing primary button is white on black like the reference hero. Status colours appear only as 7px dots inside tags.
- Small screens: sidebar folds into the 44px strip's menu; bars stay sticky; buttons grow to 38px, rows to 44px, inputs to 16px text.

## Chrome architecture

- `SiteFrame`: landing, Explore, public project page. Quiet top navigation (brand, Explore, Jams, one white button), no sidebar.
- `AppFrame`: home, new project, every `/p/[slug]` route. Sidebar with brand row (search → Explore, compose → New proposal or New project), account items, the project's sections nested under its name, channels, then other or your projects. Pages render `Bar` (breadcrumb + context actions) as the panel's first child. No marketing masthead, no project identity strip, no duplicate tab strip.
- Properties columns are page-level (`td-split`), used on the overview, the public project page and the poll detail.

## Data and actions connected

- Landing: `searchProjects(null)`; for the first public project with a proposal, `listProjectProposals`, `getScopedProposalView`, `loadProjectWorkspace`, `listProjectTasks`, all with a null viewer. The showcase renders that poll with the real sidebar, bar, option list, tallies and decision properties; every link opens the real page. When no public poll exists a plain empty state shows. The structured-poll section shows a clearly labelled illustrative example only when no public option carries an estimate.
- Explore: unchanged queries; filters are links (segmented kinds, category chips).
- Public project page: adds `listProjectProposals` for open proposals; join action unchanged.
- Home: unchanged queries; sidebar gets `viewer`.
- New project: `createProject` with name, slug, tagline, descriptionMarkdown, visibility, kind and optional category/licenseSpdx. Client validation mirrors interface rules; the server's CONFLICT (slug taken) and QUOTA_EXCEEDED (used/max from error details) are shown as recoverable notices with all fields kept. Redirect only after the write and `saveApp`. Slug follows the name until edited; an edited slug is never overwritten.
- Project layout: `loadProjectWorkspace` plus `listActorProjects` for the signed-in viewer's project list.
- Overview: previous queries plus `loadProjectWorkspace` for the people column.
- Proposals, new proposal, poll detail: behaviour unchanged (create, open voting, cast/replace ballot, approve/reject, create task). Estimates, basis, source, risks and tallies appear per option in the same order; advisory, running/final tally and decision are separate blocks.
- Channel: `getScopedChannel`, `capabilitiesFor` (composer only with `channel.write`), `postMessage(userId, channelId, body, nonce)`. Body is sent untouched; blank test trims only. A failed response keeps the draft and the same nonce. A saved response whose body equals the current draft clears it; a saved response with a different body (an earlier attempt already saved) keeps the draft, rotates the nonce and explains that an earlier version is in the thread.
- Members: `listProjectMembers`, grouped maintainers first; join link for non-members.

## Largest remaining reference-fidelity concern

The workspace depends on the sidebar-plus-panel proportion reading like the reference at 1440/1512, which I could not render. Specific things for the critic to judge: whether the 8px inset panel and its border read as Linear's content surface rather than as a card; whether 28px sidebar rows with 13px text and the muted caption tone match the reference's density; and whether the hero's two deliberate lines at 64px/1.0 and the white primary button hold the same weight as Linear's masthead. Second concern: the landing showcase is real DOM at natural height, not a cropped, perspective-tilted image, so it is taller and more literal than Linear's screenshot; if it dominates, cap its height in CSS rather than replacing it with an image.

## Unsupported or pending product behaviour

- `MessageSummary` carries no timestamp, so the thread shows author and body without time. Adding `createdAt` to `getScopedChannel` would complete the author/time hierarchy.
- No organization picker on New project; `organizationId` is not sent. No archive action exists in the web app for the quota message's advice.
- No decision actor or time, no per-ballot time, no turnout on `ProposalSummary` (unchanged from the previous poll packet).
- Private-project pricing and checkout: none configured; copy says so. Unlisted visibility is described from `canViewProject`: not listed, members and invitees can open it.
- Runner pairing exists as a preview; real Codex/Claude Code execution is described as in development everywhere it appears.
- Slug, name and tagline length rules are interface rules; the server enforces only uniqueness and quota.

## Routes still on the old visual outside this pass

`/p/[slug]/tasks`, `/p/[slug]/tasks/[taskId]`, `/p/[slug]/builds`, `/p/[slug]/builds/[buildSlotId]`, `/p/[slug]/pulls`, `/p/[slug]/pulls/[repositoryId]/[pullNumber]`, `/p/[slug]/releases`, `/p/[slug]/runs/[runId]`, `/p/[slug]/treasury`, `/projects/[slug]/releases/[releaseId]`, `/app/inbox`, `/app/runners`, `/app/organizations/new`, `/app/jams/new`, `/jams`, `/jams/[jamSlug]`, `/jams/[jamSlug]/submissions`, `/u/[username]`, `/o/[orgSlug]` and children, `/auth/sign-in`, `not-found`. Those under `/p/[slug]` already sit inside the new workspace chrome; their content is unstyled `p-6` markup and their accent buttons receive dark ink through the compatibility rule.

## Validation the author could not run

`pnpm typecheck`, `pnpm lint`, `pnpm test` (new `conversation-form.test.ts`, `project-create-form.test.ts`; existing `poll-form`, `server-actions`, `nav-routes`, `honesty` suites should pass: every action uses `requireActor` and its file uses `loadOrNotFound`; every href targets an existing route), `pnpm build`, and rendering. Worth a second look in typecheck: `useActionState` generics in `Composer` and `ProjectCreateForm`; `exactOptionalPropertyTypes` on `SidebarHeader.create`, `ProjectSidebar.yourProjects` and `DisclosureMenu.summaryAriaLabel`; the `AppContract`/`Project` type imports in `app/page.tsx`.

## Desktop and mobile interaction checklist

Seed accounts: `bob@local.test` (Neon Colony owner), `reviewer@local.test`, `observer@local.test`, `alice@local.test` (not a member). Password `password123`.

1. Landing at 1512 and 1440: hero title at x≈116/80, two lines, 64px; white "Explore projects" then ghost "Sign in"; showcase shows Neon Colony's "Autonomous Alien Ecosystems" poll in the framed workspace; "Open this poll" and every crumb link work. At 390 and 320: no horizontal overflow, sidebar of the showcase hidden, sections stack.
2. Explore: search submits with GET; kind segmented control and category chips filter; clear link; rows open `/projects/[slug]`.
3. Public project (anonymous, Alice, Bob): properties column, open proposals, tasks, releases, maintainers; join button posts and re-renders as "Member as Member" without reload.
4. Home as Bob: sidebar with Your projects; bar "New project" action; groups for projects, inbox, runners.
5. New project as Bob: type a name and watch the address follow; edit the address, then change the name and confirm the address stays; submit blank to see the error summary focus and links; use `neon-colony` as the address to see the CONFLICT notice with fields kept; create a valid public open-source project and land on its overview. If Bob's plan limit is reached the QUOTA notice names used/max.
6. Workspace overview: sidebar Proposals/Tasks/Members rows highlight per route; bar shows the project name; "About" and "New proposal" actions; properties column with counts.
7. Proposals list: grouped Open / Decided and closed; status dot and tag; "New proposal" primary in the bar.
8. Poll detail as Bob: standing notice in accent tone, radios inside option cards, Replace ballot, running result box, Decision properties, Approve/Reject box, weighting and roster disclosure. As Alice: join prompt, no radios. As Observer: role-excluded. Recommendation section carries "Author input".
9. Channel as Bob: type a two-paragraph message with leading spaces, press Cmd/Ctrl+Enter, see it appear with indentation kept and the draft cleared; submit an empty draft to see the alert; as Alice see "Join Neon Colony to write"; anonymous sees "Sign in".
10. Members: maintainers then members, "you" marker, sponsored tag, join action for non-members.
11. Small screens (390/320) on every workspace route: 44px strip with brand and menu; menu lists the whole sidebar; location bar sticks under the strip; rows wrap meta beneath titles; composer stays at the bottom; buttons at least 38px.
12. Keyboard: skip link to the panel; Tab order brand → sidebar rows → bar actions → content; focus ring on every control; radios move with arrow keys; `role="alert"` summaries receive focus after a failed submit; `role="status"` announces composer results and join membership.

## Corrections round 1 (critic linear-ui-critic-r1)

Files touched: `globals.css`, `LocationBar.tsx`, `Composer.tsx`, `ProjectCreateForm.tsx`, `Showcase.tsx`, `PollOptions.tsx` (new `outcomeSentence` export), `app/page.tsx`, `lib/conversation-form.ts`, `lib/project-create-form.ts` (`transport` rejection reason), `tests/conversation-form.test.ts`, this file. `toTaskAction` untouched.

1. **Landing.** The bordered card bands are gone. Below the hero the page now runs: a three-note feature row about polls; "Discuss, vote, decide." with a live discussion scene (the public channel with the most messages beside the poll's status, result, decision line and frozen roster); "Decisions become exact work." with a live work scene (open tasks beside linked pull requests and releases, honest empties when none); a short "In development" capacity section with three notes; a two-column open-source/private comparison on a hairline; and "Building in the open" as a single framed list. Copy is cut to product sentences; the only qualifications kept are the one In-development label, the one "Author recommendation" tag with its source in the decision properties, and "Pricing not yet published". The illustrative example poll and the partnership and process paragraphs are removed. Hero selection now scores every public proposal (estimates, explanations, risks, recommendation, open vote, turnout) across the first four public projects and shows the richest one; nothing is keyed to an id and nothing is invented.
2. **Mobile location bar.** The bar is static and wraps below 768px; actions move to their own full-width row. The current location takes the remaining width and truncates with an ellipsis (title attribute keeps the full text); the direct parent stays as a link and deeper ancestors are hidden below 640px. Chevrons follow ancestors so nothing dangles. The open small-screen menu no longer repeats the brand: only the search and create actions remain in its header.
3. **CRLF versus LF.** `resolveSavedDraft` compares after normalizing `\r\n` and `\r` to `\n` on both sides; indentation and every other character still count. Regression tests cover the reproduced case, a whitespace-only difference and an extra line.
4. **Connection loss.** `guardFormAction` wraps the server action before `useActionState` in both the composer and the project form: a rejected call becomes an error state, framework redirect and not-found signals are rethrown by digest. The composer keeps draft and nonce and says the outcome is unknown and a resend cannot double-post; the project form keeps every field and says that if the project was created the address will show as taken. Failure notices receive focus. Tests exercise a thrown `TypeError('Failed to fetch')`, a pass-through success and a rethrown `NEXT_REDIRECT` digest.

Root checks to repeat: browser connection loss on both forms (page stays, fields and draft kept, retry works after the server returns), a successful project creation still redirects, Cmd/Ctrl+Enter multi-line send clears the draft, landing and rich-poll bars at 390 and 320 with the long proposal title, and the hero showing the three-option poll with estimates and risks rather than the legacy yes/no poll.

## Follow-up after round 1

Files touched: `app/p/[projectSlug]/members/page.tsx`, `components/tanduna/DisclosureMenu.tsx`, `AppNav.tsx`, `ProjectNav.tsx`, `Showcase.tsx`, this file.

- Members subtitle no longer claims that a sponsored member is a seat paid for by the project. The Sponsored tag still reflects the server's `sponsored` flag and makes no payment claim.
- The disclosure menu closes on Escape from the summary or any link inside it and returns focus to the summary. Tab and link navigation and closing on route change are unchanged.
- Sidebar group captions ("Your projects", "Create", "Channels", "Projects") no longer show a down chevron, since they do not collapse. The project caption keeps its box icon; the landing preview's mirrored caption matches.

## Follow-up after R3

Files touched: `components/tanduna/PollOptions.tsx`, `Showcase.tsx`, `Composer.tsx`, this file.

- `PollOptionList` takes an optional `recommendationHref` (default `#recommendation`, so the proposal page keeps its local anchor). The landing preview passes the selected proposal's own page plus the anchor, derived from the same link the "Open this poll" action uses, so "Recommended" reaches the saved recommendation instead of a dead fragment on `/`.
- The composer's connection-failure notice drops the internal "retry token" wording: outcome unknown, draft kept, send again and it will not post twice. Logic unchanged.

## Corrections round 2 (fresh critic on R3)

Files touched: `globals.css`, `components/tanduna/Showcase.tsx`, `ProjectCreateForm.tsx`, `LocationBar.tsx`, new `MessageTime.tsx`, `app/p/[projectSlug]/channels/[channelId]/page.tsx`, this file. Form field names, values, validation, the guarded action and the server actions are unchanged.

1. **Mobile landing preview.** Below 900px the hero preview is a deliberate miniature of the same real poll: tags, clamped title, phase line, the first two options with their label, clamped meaning, estimate range and risk count (and tally once voting has opened), a line naming how many more options exist, and a full-width "Open the full poll" link. The full composition (option list, result box, decision properties) renders only at and above 900px, where the sidebar also renders. No duplicate ids: the miniature is its own compact markup, not a second option list. Desktop composition is unchanged.
2. **Short project form.** Name, address and tagline stay visible. Visibility and kind are compact radio pills side by side with one help line for the current choice (the real radio inputs remain for keyboard and readers; ids unchanged). The cost sentence is one line. Description, category and license sit behind one "More details" disclosure that opens itself when any of them holds a value or an error, with the toggle read synchronously. One short line under Create/Cancel replaces the paragraph.
3. **Location bar hierarchy.** Passive metadata (`meta`) stays inline in the location row in muted 12px. On small screens a single action stays inline beside the truncated location, and the location keeps at least 160px; two or more actions (counted through fragments) move to their own row. If a single action does not fit, the row wraps naturally. The channel page's message count is now `meta`, so its bar matches the others.
4. **Message times.** `MessageTime` renders an explicit UTC `<time datetime>` next to the author in the channel thread and the discussion scene, using `formatMoment`, formatted on the server. It reads `createdAt` defensively from the summary, so the thread renders with or without root's projection change and nothing is invented when the field is absent.

## Correction round 3 (R5: mobile preview geometry)

Files touched: `globals.css`, `components/tanduna/Showcase.tsx`, this file. Below 768px the landing preview is edge-to-edge (the frame cancels the page padding and drops its side borders and radius). Below 900px the preview is a fixed 400px product stage that crops the real poll (static location trail, tags, title, phase, every option with its key facts) under a bottom fade; nothing inside the stage is a link, so the crop leaves no hidden keyboard stops. A footer row below the crop holds the full-width "Open the full poll" link and the option count. Desktop at and above 900px is unchanged.
