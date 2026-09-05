# Tanduna product UI: design contract

Author: Fable 5.1 XHigh (UI/UX owner). Date: 2026-09-04. Status: batch 1, correction round. The author ran no checks. Root's production build, including lint and type validation, passed on the previous draft; root rendered the landing, the discovery kind and category filters, empty-search recovery and the public-project-to-workspace flow at 1280 and 1440 desktop widths and 390 and 320 mobile widths with no document overflow and no console errors. Root's finding set (overstated capability in copy, the Decisions call to action, unsupported recency ordering, a manufactured pull-request URL, missing actor identity in the home mobile menu, skip-link focus after pointer navigation) is corrected in this revision and awaits re-render. Full UI acceptance is pending.

This document is the single design contract for the Tanduna web product. Part A records the visual system and the first integration batch (landing, discovery, public project, signed-in home, project workspace). Part B specifies the capacity-allocation and rich-poll experiences in enough field, interaction and state detail for backend packets to be written against it. Part C lists integration needs, test expectations and open owner questions.

Part B is a design proposal for future packets, not accepted policy, and none of it exists as UI. Root has since integrated a poll backend with structured options, estimate ranges and risks, author-supplied advisory metadata, capped role and tenure snapshot weights, and an explicit legacy-equal mode; contribution-based weighting and live AI recommendations remain unavailable. Poll screens are a separate upcoming packet and will be authored against that integrated contract, revising B6 where the two differ. No screen in batch 1 renders a poll weight, a capacity balance, an AI recommendation, a cost or an execution result.

---

## Part A. System and batch 1

### A1. Direction in one paragraph

The living project is the object; everything else is a way in. The interface is a dense, legible working surface: graphite canvas, one warm amber accent used only for the primary action and the current location, serif display type for project and page names, mono uppercase labels for status and metadata, and outlined status tags whose text always carries the meaning the color suggests. Marketing and product share the same chrome, tokens and status language so a visitor who joins a project does not land in a different product.

References. Root observed github.com/login and linear.app/login for the sign-in packet (compact column, persistent labels, explicit focus, full-width action); those observations informed control sizing and focus treatment here, nothing more. For root inspection in later batches I propose three comparables, none of which I have inspected in this session: the GitHub repository header and pull-request list (familiar section navigation and review-state language), the Linear project overview and sidebar (concise navigation density and current-item treatment), and Open Collective budget and transaction pages (contribution transparency: who contributed what, when, to which initiative). They are references for judgment, not vendors to add.

### A2. Tokens

Token names are unchanged so every route keeps working. Values moved to the brand selected in `pitch/index.html`.

| Token | Dark value | Use |
| --- | --- | --- |
| `--bg-canvas` | `#0d1117` | page |
| `--bg-sidebar` | `#121922` | sidebar, context column, alternate bands |
| `--bg-surface` | `#182029` | lists, notices |
| `--bg-elevated` | `#1f2a35` | inputs, secondary buttons, current nav item |
| `--bg-hover` | `#26323f` | hover |
| `--border-subtle` / `--border-strong` | `#2c3844` / `#3d4b5b` | dividers / controls |
| `--text-primary` / `-secondary` / `-muted` | `#e9eef3` / `#b9c3cd` / `#8a97a5` | 3-step hierarchy; muted on canvas is about 6.4:1 |
| `--accent-primary` / `--accent-primary-hover` | `#f2b544` / `#f7c766` | primary action, current location, eyebrow |
| `--accent-ink` (new) | `#1a1206` | text on the accent (about 10.5:1) |
| `--accent-secondary` | `#82b9ff` | inline links |
| `--success` / `--warning` / `--danger` / `--info` | `#5fd49b` / `#f0a95b` / `#f2777a` / `#82b9ff` | status tones |
| `--focus-ring` | `#f2b544` | 2px outline, 2px offset, everywhere |
| `--font-sans` / `--font-serif` / `--font-mono` (new) | Plex Sans, Plex Serif, Plex Mono with system fallbacks | no font is downloaded; Georgia carries the serif where Plex is absent |

Base size stays 14px for product density; landing copy uses 15 to 17px explicitly. Radii stay 6px controls, 8px panels. The light theme block keeps its selector and gets a dark amber so contrast holds if it is ever switched on; no route switches it today.

Compatibility rule in `globals.css`: routes outside this batch still write `text-white` on `bg-[var(--accent-primary)]`. That pairing fails contrast on amber, so a two-class rule gives those legacy buttons `--accent-ink` until they adopt `.td-btn-primary`. Root should decide whether to migrate the unowned routes in an engineering packet or keep the rule.

### A3. Components (all under `apps/web/components/tanduna/`)

| File | Kind | Purpose |
| --- | --- | --- |
| `labels.ts` | pure | status words and tones for task, run, slot, proposal, runner; visibility, kind, role labels; pricing fact; date formatting |
| `Tag.tsx` | server | outlined mono tag; `StatusTag` applies the shared tone map |
| `Brand.tsx`, `../Mark.tsx` | server | wordmark and the "T" mark from the pitch, `currentColor` |
| `Frame.tsx` | server | the one chrome: top bar, optional sidebar from 768px, optional context column from 1280px, skip link, mobile menu |
| `NavLink.tsx` | client | `aria-current="page"` from `usePathname`; `exact` for hubs |
| `DisclosureMenu.tsx` | client | native `<details>`; closes on route change; works without JS |
| `SubmitButton.tsx` | client | `useFormStatus`: disabled while pending, polite status, never claims success |
| `AppNav.tsx` | server | account hubs, your projects, create links |
| `ProjectNav.tsx` | server | section groups (Overview; Steer: Proposals; Build: Tasks, Builds, Pulls, Releases; Project: Members, Treasury), channels, switcher, mobile tab strip, people column |
| `ProjectListItem.tsx` | server | list row: name link, tagline, kind, non-public visibility, "Free" only for public open source, category |
| `Empty.tsx` | server | title, reason, safe next action |
| `PlainMarkdown.tsx` | server | headings, bullets, paragraphs as text; no HTML injection |

Control classes live in `globals.css` under `@layer components` (`td-btn`, `td-input`, `td-tag`, `td-list`, `td-row`, `td-facts`, `td-nav-link`, `td-tabs`, `td-chip`, `td-empty`, `td-notice`, landing bands). Buttons are 40px tall (44px for landing primaries), nav links 36px, tabs 44px, chips 32px.

### A4. Status language

| Domain | Accent | Info | Success | Warning | Danger | Muted |
| --- | --- | --- | --- | --- | --- | --- |
| Task | Claimed, In progress, In review | Ready | Done | Blocked | | Backlog, Cancelled |
| Run | | Leased, Starting, Running | Completed | Queued, Paused, Blocked: provider limit / policy / input | Failed, Timed out, Lost | Cancelled |
| Build slot | In review | Active | Completed | Queued, Paused, Blocked | | Cancelled |
| Proposal | Voting | Discussion, Implementing | Approved, Delivered | Deferred | Rejected | Draft, Superseded, Cancelled |
| Runner | | Busy | Online | Pairing, Degraded, Update required | Revoked | Offline |
| Pull request | Draft | Ready | | | | state (open, closed) |

Rules: a tone never appears without its word; "Blocked" always says why when the enum says why; lost contact is danger, not neutral, because the product may not assume execution stopped.

### A5. Navigation model

- Top bar on every page: brand (to `/` anonymous, `/app` signed in), Explore, Jams; right side Sign in, or "Signed in as", Inbox, Home. Under 768px the right side collapses into a native Menu disclosure that opens with a "Signed in as" line for a signed-in viewer, then the same links plus the page's contextual navigation.
- Signed-in home: sidebar with Home, Inbox, Runners, Explore, Jams; Your projects; Create (New project, New organization, New build jam only when the account is a jam host).
- Project workspace: sidebar with project identity, grouped sections, channels, and a "Switch project" disclosure listing the viewer-visible projects the contract already returns; a one-line project bar (name, visibility, kind, About link) above the page; under 768px a horizontally scrolling tab strip of the sections; from 1280px a People column with roles, maintainers first.
- Public project page and Explore use the plain frame (no sidebar) so anonymous and signed-in visitors see the same structure.

### A6. Batch 1 screens

Each entry lists data actually read, actions that actually work, states, and what root should inspect.

**Landing `/`.** Data: `searchProjects(null)` first four (anonymous enumeration on purpose, so a signed-in viewer's private projects never appear here). Copy separates what works today from the agent loop at the point of each claim: the hero lede says "today" for project coordination and "next" for authorized agent runs; the three facts read open source free, private paid with pricing not yet published, agent runs next; each How-it-works step carries an "Available now" tag (Join, Decide) or an "In development" tag (Contribute, Review); the Model band says private projects will be paid and lists three ground rules; Who it's for and "Where Tanduna is today" keep the same today/next split. No follow action is mentioned because the web supports join only. Sections: hero with the real "Building in the open" list; How it works; Model; Who it's for; status; footer. Empty: no public projects. Inspect: 320, 390, 768, 1280 widths; hero grid collapses under 1024; step tags sit under their headings at 320; tab order brand, Explore, Jams, Sign in, hero buttons, list links; skip link appears on first Tab.

**Explore `/explore`.** Data: `searchProjects(viewerId, q)` (matches name, tagline, slug; visibility rules applied by the server), `listPublicJams`. Filters: kind and category chips derived from the returned set and applied server-side on that set, all through `?q=&kind=&category=` links; search form is a native GET to `/explore` preserving active chips as hidden inputs. States: result count line; no matches with Clear search; no public projects; jams shown only while open. Inspect: chip `aria-current`, focus on the search field, 320px with three chips wrapping, anonymous view never lists Project Aster.

**Public project `/projects/[slug]`.** Data: `listPublicProjectOverview` plus `loadProjectWorkspace` under the same viewer scope, both wrapped in the 404 collapse. Header: visibility, kind, "Free for open source" only when public and open source; name; tagline; facts (members, open tasks, category, license or "Not declared", pricing fact). Actions: member sees "You are a member as Role" and Open workspace; signed-in non-member sees the existing `join` server action with a pending-disabled submit and a note that maintainers grant further roles; anonymous sees Sign in to join. Success is never announced ahead of the write: after `joinCommunity` and `saveApp` succeed, the action revalidates this page, the project workspace layout and home, so the same action response carries the re-rendered page and the join control is replaced by the member notice (a status region) with the updated member count, without a reload. Root reproduced the earlier gap: without that revalidation the action response skipped the re-render and the stale join button remained until reload. Sections: About (only when the description says more than the tagline), Tasks (open first, status, revision, criteria count), Releases, Conversation (channels), People (maintainers, count of others). Inspect: pending label "Joining…" then the member notice; keyboard submit; 404 identity for private versus missing remains byte-identical; 320px header stacks with the action column below the facts.

**Signed-in home `/app`.** Data: `listActorProjects`, `inbox`, `listPersonalRunners`. Sections: Your projects (rows link to the workspace), Inbox (six newest by `createdAt`, unread marked visually and with screen-reader text), Your runners (real status tags; ownership; the empty state says pairing is a preview and real execution is still being built). Empty states point to Explore, New project, Runners. Anonymous: sign-in prompt in the plain frame. Inspect: sidebar current item on `/app` only (exact match), mobile menu opens with "Signed in as", unread emphasis.

**Workspace layout `/p/[slug]/layout`.** Data: `loadProjectWorkspace`. Provides the frame, sidebar, mobile menu (site links plus project sections and channels), project bar, tab strip, People column. Child pages keep their own `<main>` and `h1`. Inspect: private project as anonymous still 404 before any chrome renders; tab strip scrolls horizontally without page overflow at 320px; sidebar and People column are sticky and scroll independently; "Switch project" lists other visible projects and closes after navigation.

**Workspace overview `/p/[slug]`.** Data: `listProjectHome` (runs, member count) plus tasks, proposals, pulls, releases and build slots through the scoped helpers, in parallel, each in the 404 collapse. At a glance: members, open proposals, open tasks, build slots in use of entitlement max, active runs; all real counts. Sections: Decisions (open proposals; the empty state offers a neutral "Go to proposals" link because the query does not say whether the viewer may create one), Work (open tasks), Execution (up to five runs, active first then stable id order, with a "Showing n of m" line when truncated; Build slots is the complete section because no runs index route exists), Review (up to five pull requests by highest GitHub number; titles link to each pull's own `htmlUrl` and "All pull requests" is the complete list), Releases (up to three as returned; nothing is called latest because `ReleaseSummary` has no timestamp). Empty copy says runs today are simulated previews and that pull requests linked to the project appear here. Inspect: run status tones, external pull links, count lines, single-column reading order at all widths.

### A7. Accessibility and quality rules applied

Skip link to `#content`; every nav has a label; one `h1` per page; headings carry counts as text; focus ring on every interactive element; touch targets 40px or larger except filter chips at 32px; no horizontal overflow (grid children `min-width: 0`, `overflow-wrap: anywhere` on titles, scrolling tab strip); reduced motion disables the only transitions; the disclosure menu and search form work without JavaScript; server actions collapse denials to the shared 404; no `title`-only information. The skip link is revealed on `:focus-visible` only: the app router focuses the first node of a new route segment after client navigation, which is this link, so a pointer navigation must not leave it on screen; keyboard users still see it on Tab and after keyboard-initiated navigation.

---

## Part B. Capacity allocation and rich polls

Terminology follows `docs/product/2026-09-04-capacity-direction.md`. A **project allowance** is a contributor's standing, revocable authorization for a project to use bounded agent capacity in a named execution environment. A **task authorization** is derived from an allowance for one immutable task revision. An **initiative** is a proposal or poll option that work can be directed toward. **Estimates** are ranges with a stated basis; **measured usage** carries provenance from the runner. These four are never rendered with the same visual treatment.

### B1. Where capacity appears

| Route (new) | Audience | Purpose |
| --- | --- | --- |
| `/p/[slug]/capacity` | everyone who can view the project | Project capacity: active allowances (aggregate for members, own rows in full), initiatives with directed capacity, dispatch queue for maintainers |
| `/p/[slug]/capacity/new` | signed-in members | Create an allowance |
| `/p/[slug]/capacity/[allowanceId]` | contributor, maintainers | Allowance detail: limits, usage with provenance, task authorizations, pause, revoke |
| `/app/capacity` | signed-in | My allowances across projects, runner health, revoke anywhere |
| task page (existing `/p/[slug]/tasks/[id]`) | maintainers | "Dispatch" replaces manual pledge acceptance when an eligible allowance exists |

Section nav gains "Capacity" under Build, after Tasks. The overview's at-a-glance row gains "Capacity committed" once the aggregate query exists; until then it must not appear.

### B2. Create an allowance (form)

Single page, one column, labels above fields, 40px controls, summary sentence updates as fields change, one primary action. Fields in order:

1. **Agent**: radio, Codex or Claude Code. Help: "Uses the account already configured on the selected runner." Options the backend reports as unsupported are rendered disabled with the reason, never hidden.
2. **Where it runs**: radio. My computer (select one of the viewer's paired personal runners; if none, inline link to Runners with "Pair a runner first", form remains usable but cannot submit). Team runner (project runners the viewer may use; hidden entirely when the project has none, since membership does not imply visibility of runners). Hosted runner: shown as "Not available" with the reason from the server; never selectable while no hosted lane exists.
3. **Per-run ceilings**: runtime minutes (integer, 1 to 120, default 60) and, only if the server reports token accounting as enforceable for this agent and environment, token ceiling (integer, default 100,000). When token accounting is not enforceable the field is replaced by a sentence: "Token limits cannot be enforced for this agent here yet; runtime and attempt limits apply."
4. **Standing limits**: maximum concurrent runs (1 to 3, default 1), total runtime per week (minutes), optional total tokens per week (same enforceability rule), expiry date (default 30 days, max 180).
5. **Scope**: radio. Any eligible task in this project (default), or only tasks I direct capacity to (see B4). Help states what "eligible" means: task revision has acceptance criteria, allowed paths, and permissions within the runner policy.
6. **Permissions ceiling**: read-only list rendered from the runner policy the server returns (workspace write, network policy, secret scope). The form cannot widen them.
7. **Consent**: checkbox with the exact sentence: "I authorize {project} to dispatch eligible tasks to {agent} on {runner} automatically, within the limits above, until {expiry}. I can pause or revoke this at any time; work already running finishes within its ceilings."
8. **Primary action**: "Authorize capacity". Disabled until consent is checked and all fields validate. Pending label "Authorizing…". Validation errors appear under the field and in a summary at the top with links to the fields; input is preserved.

Result: redirect to the allowance detail with status Active and a notice "Nothing has been dispatched yet. Maintainers can now dispatch eligible tasks within these limits." No count of future work is shown.

### B3. Allowance states and detail page

| State | Cause | What the contributor sees | Available actions |
| --- | --- | --- | --- |
| Active | created, runner reachable | limits, remaining totals as "remaining of limit", next expiry | Pause, Revoke, Edit expiry (narrowing only) |
| Active, runner offline | runner heartbeat stale | same, plus "Runner offline: dispatched work queues and starts once, when it reconnects" | same |
| Paused | contributor paused | "No new dispatch. Running work finishes within its ceilings." | Resume, Revoke |
| Exhausted | a standing limit reached | which limit, when it resets | Raise limit (new consent), Revoke |
| Expired | expiry passed | date, no dispatch | Renew (new consent) |
| Revoked | contributor revoked | date; task authorizations not yet leased were invalidated (count) | none |
| Superseded | task revision changed | shown per task authorization, not on the allowance | none |

Usage block: two rows per limit, "Measured" from runner reports with provenance ("reported by {runner} at {time}") and "Reserved" for authorizations not yet finished. If the provider gives no authoritative count, the cell reads "Not reported", never zero. A timeline lists each task authorization: task title and revision, reserved amounts, status (Reserved, Leased, Running, Completed, Failed, Invalidated, Expired), link to the run.

### B4. Directing capacity to initiatives (community view)

On the project capacity page, initiatives are the open proposals and poll options that maintainers marked as fundable. For each initiative: title, link to its discussion or poll, status, and a capacity bar with three labeled segments: **Directed** (sum of allowance shares contributors pointed here), **Reserved** (authorizations created), **Used** (measured). Next to the bar, if a recommendation exists, "Estimated need: {low} to {high} minutes" with the estimate badge; no bar segment is ever drawn from an estimate.

A contributor directs capacity with a per-initiative field on their own allowance: "Up to {percent}% of my weekly runtime" or an absolute minutes cap, summing to at most 100 percent across initiatives; the remainder stays in "Any eligible task" if that scope was chosen. Changing shares takes effect for future dispatch only and is logged. Directed capacity is authorization, not a vote and not funding; the page says so in one sentence under the heading.

### B5. Dispatch (maintainer view)

Dispatch queue on the capacity page: eligible tasks in rows (title, revision, required permissions, estimated need if any, matching allowances count). Row action "Dispatch" opens a confirmation listing the allowance that would be used (contributor, agent, runner, remaining), the reservation (runtime, optional tokens), the exact revision hash, and the permissions. Confirm creates the task authorization and lease. Pending label "Dispatching…"; the row then shows Reserved or Queued (runner offline). Errors that must be handled inline: allowance exhausted since load, revision changed since load (stale revision, reload row), runner revoked, policy mismatch. After a stale-revision error the row shows the new revision and requires a fresh confirmation.

### B6. Rich polls

A poll is a first-class decision object alongside proposals under Steer, in a shared "Decisions" list. A proposal may have at most one open poll; a poll may exist without a proposal for quick direction-setting.

**Poll object (product view).** Question; description; options (2 to 8, each with title, one-paragraph rationale, optional linked task or initiative); rule set (see below); opens at, closes at; quorum (optional: minimum distinct voters or minimum total weight); result method (plurality; approval voting as a project option); visibility of live totals (hidden until close, or live); status.

**Rule set.** Eligibility: members at poll open (default), or members with a minimum tenure, or roles listed. Weight formula: `weight = min(cap, base + capacity_component + tenure_component + role_component)` where each component is project-configurable with its own cap; the capacity component counts only verified contributed capacity (measured usage attributed to this project) as of the snapshot, never account spending elsewhere. Snapshot: all weights are computed and frozen when the poll opens; the snapshot time and the formula version are displayed on the poll. Rule sets are authored on the project's Decisions settings page and are labeled **Proposed** until a maintainer with `proposal.decide` approves them; a poll cannot open on a proposed rule set. Defaults are an open owner decision (see C3), so the interface ships with the fields visible and empty rather than with silent defaults.

**Statuses.** Draft, Scheduled, Open, Closed (result computed), Decided (maintainer decision recorded: approved, rejected, deferred, approved with conditions), Superseded, Cancelled. A Closed poll with a clear winner is still not a decision; the Decided step is explicit and attributed.

**Poll page layout (desktop: two columns, 1.5fr and 1fr; mobile: single column in this order).**
1. Header: status tag, question, "Closes {date}" or "Closed {date}", rule set name with a "How weight works" disclosure showing the formula, caps, snapshot time and formula version.
2. Your eligibility and weight: "You can vote. Your weight is {w}: base {b}, contributed capacity {c} (cap {cc}), tenure {t}, role {r}." Or: "You joined after the snapshot at {time}, so you cannot vote in this poll." Or: "Sign in to see whether you can vote." Every component links to where it comes from (capacity page, membership).
3. Options: radio group (or checkboxes for approval voting), each option with title, rationale, linked task or initiative, and, if a recommendation exists, a compact estimate line "Estimated {low} to {high} minutes, {n} assumptions" opening the recommendation panel scrolled to that option. Vote button "Cast vote" (pending "Casting…"); after the server confirms, the page shows "Your vote: {option}, weight {w}, recorded {time}" and, if the rule set allows changes, "Change vote" until close. Never shows a vote as recorded before the response.
4. Results: hidden until close when configured so ("Results are hidden until the poll closes"); otherwise bars per option with weight totals and distinct voter counts side by side, because the two can disagree and both matter. After close: winner or "No option met quorum", quorum status, turnout as distinct voters over eligible voters.
5. AI recommendation panel (collapsed by default, labeled **Advisory recommendation**): basis (which documents, tasks and discussion it read), assumptions as a list, per-option estimate ranges (tokens and minutes) each marked "estimate", risks with severity words, uncertainty statement, model identifier and generation time, and the sentence "This is advice for voters and maintainers. It is not a vote, a result, funding or authorization to run anything." Regenerate is maintainer-only and creates a new dated version; old versions stay readable. If no recommendation exists the panel does not render; there is no placeholder.
6. Decision panel (maintainers after close): options approve, approve with conditions (text), reject, defer (until date). Recording a decision shows the actor and time. Approved decisions offer the existing "Create task from proposal" path and, new, "Mark as fundable initiative" which makes the option appear on the capacity page. Nothing in this panel dispatches work.
7. Discussion: link to the poll's channel thread; comment count.

**Poll creation (maintainers, and members where the rule set allows).** Question; options with rationale; rule set (select from approved sets only, proposed sets listed disabled with "awaiting approval"); open and close times (close at least 24 hours after open by default); quorum; results visibility; request advisory recommendation (checkbox; explains that a recommendation is generated on open and marked advisory). Primary action "Open poll" or "Schedule poll". Validation: at least two distinct options, close after open, rule set approved.

### B7. Private-team allocation view (later batch)

For private projects the Decisions list gains a "Plan" tab: initiatives as rows with estimated tokens (range), estimated developer hours (entered by the team, not generated), risk words, recommendation link, decision status and directed team-runner capacity. Sorting and a side-by-side compare of two initiatives. Same estimate and provenance rules as above. No spend figures appear until a billing contract exists.

### B8. Connector status on the web

The personal-computer connector is not a web screen, but the web shows its truth: on `/app/runners` and in the workspace runner picker, each runner shows Online, Busy, Offline (with last heartbeat), Degraded, Update required, Revoked; "Paused by owner" when the connector's local pause is active; and the current run link when Busy. Pause and stop are performed in the connector; the web offers Revoke only. A lost heartbeat during a run renders the run as "Contact lost" with the sentence from the direction document: the platform cannot tell whether execution continued.

---

## Part C. Integration needs, tests, questions

### C1. Backend contracts needed for Part B (status as of this revision)

- Allowances: create, list by project (aggregate and own), get, pause, resume, revoke, narrow expiry; fields per B2; enforceability flags per agent and environment; runner policy ceilings; server-side validation messages.
- Task authorizations: list by allowance and by task; states per B3; reservation and measured usage with provenance; invalidation on revision change.
- Dispatch: eligible-task query with matching allowances; dispatch action returning the authorization and lease id; typed errors for exhausted, stale revision, runner revoked, policy mismatch.
- Initiatives: mark option or proposal fundable; directed shares per allowance; aggregate directed, reserved, used per initiative.
- Polls: root has integrated structured options, estimate ranges and risks, author-supplied advisory metadata, capped role and tenure snapshot weights, and a legacy-equal mode. Still needed for B6: rule-set propose, approve and version flow; viewer eligibility and weight breakdown; a contribution-based weight component; hidden-until-close enforcement server-side; decision recording; live advisory recommendation versions with basis, assumptions, ranges, risks, uncertainty, model and time.
- Runner heartbeat and pause state exposed through `RunnerSummary` (last heartbeat time, paused flag, current run id).

### C2. Smaller integration needs surfaced by batch 1

- No sign-out route exists; the chrome therefore offers none. A `POST` sign-out endpoint is needed before a "Sign out" control can be added.
- `apps/web/app/layout.tsx` still defaults the document title to MULTIPLAYER and carries the old description; owned by engineering.
- `apps/web/app/p/[projectSlug]/channels/[channelId]/page.tsx` uses `h-screen`, which now exceeds the viewport inside the frame; a `min-h` or flex-fill fix belongs to that route's owner.
- Unowned routes should migrate `bg-[var(--accent-primary)] text-white` to `td-btn td-btn-primary` so the compatibility rule in `globals.css` can be removed.
- The workspace overview issues six contract queries; a single `listProjectOverview` aggregate would reduce round trips on Postgres.
- `ProposalSummary` has no `createdAt` or vote counts; the Decisions list orders by insertion and cannot show "closes in".
- `PullSummary` exposes `htmlUrl` but no repository id; the overview links to GitHub directly. A pull-detail route keyed by a real repository id is needed before internal deep links are safe.
- No runs index route exists; the overview points to Build slots as the complete section.
- `RunSummary` and `ReleaseSummary` carry no timestamps, so no screen claims recency; add `createdAt` to the summaries if time ordering is wanted.
- The web supports join only. There is no follow or unfollow action, and copy avoids the word.
- Private pricing and a purchase flow are not configured; copy says private projects will be paid and pricing is not yet published.

### C3. Tests and expectations affected

- `tests/e2e/smoke.spec.ts` still passes as written: the landing keeps a heading containing "Join a project" (the How-it-works `h2`, "Join a project. Decide together. Then let agents do the bounded work."), Explore keeps an `h1` named exactly "Explore" and lists Neon Colony once, and Project Aster is not listed anonymously.
- `apps/web/tests/nav-routes.test.ts`: every new `href` targets an existing route; templates normalize to existing dynamic routes.
- `apps/web/tests/server-actions.test.ts`: the only server action in owned files (`join`) keeps `requireActor` and `loadOrNotFound`.
- `apps/web/tests/honesty.test.ts`: no page reads `app.db` or uses the banned phrases.
- New tests root should add: `labels.ts` tone and label maps (pure functions); `PlainMarkdown.parseBlocks` and `markdownBodyText`; `exploreHref` query building; Playwright checks for the mobile menu (open, navigate, closed), tab strip overflow at 320px, join pending state and member notice, and 404 identity on `/p/project-aster` versus `/p/does-not-exist` after several route transitions (the open runtime defect in the handoff).
- Formatting: the author could not run Prettier; run `pnpm format` before lint if `format:check` is part of the gate.

### C4. Open questions for Lucas

1. Default poll weight components and caps (the interface ships with the fields empty and rule sets marked Proposed).
2. Whether live poll totals are visible by default or hidden until close.
3. Whether the "Free for open source" tag should also apply to public community-jam projects, or only to projects whose kind is open source (current behavior).
4. Whether the compatibility rule for legacy amber buttons stays until routes migrate, or engineering migrates them in the next packet.
