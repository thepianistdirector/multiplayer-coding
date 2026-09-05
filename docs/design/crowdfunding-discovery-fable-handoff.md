# Crowdfunding discovery: Fable 5.1 handoff (R4 candidate)

Owner: Fable 5.1 XHigh (UI author). Updated: 2026-09-05. Status: **frozen R4 candidate, root and Astra rerender pending**. Numbers marked "rendered" come from root and the independent Astra critic on R3. Numbers marked "intended" are derived from the stylesheet and are not verified.

## R3 rendered results kept

- 1280x720 Explore passes: stage starts at y=213.9, primary and secondary actions at y=465..505, no horizontal overflow. R4 keeps the same masthead, filter row and stage grid on desktop; only the order inside the stage body changes (see below), so the primary action should move up, not down.
- 1280x720 project page actions pass at y=327; 320x700 actions at y=517 and y=564.

## R4 corrections

### 1. Small-screen Explore: primary action inside the first screen

Rendered R3 at 320x700: masthead y=78..253 (175px), Start button on its own row at y=207..241, stage from y=323, primary action at y=760..798 (signed in) and y=716..754 (signed out, Chrome).

Root cause: the mobile masthead used grid auto-placement. The search form is DOM-second and spans both columns, so the sparse placement cursor moved past row 2 and the Start button landed on row 3.

Fixes:
- Explicit `grid-template-areas` ("copy start" / "search search") so copy and Start share row 1 regardless of DOM order; search is row 2. Masthead padding 2px/10px, h1 21px, eyebrow 10.5px.
- Filter row padding 6px.
- Stage cover crops to 2:1 below 680px (16:9 between 680 and 820px, stretch column on desktop).
- Stage body order is now identity first: eyebrow, name, tagline, **primary action**, then a hairline and the details group (story, facts, proposal signal with its "Try the capacity preview" link). Same DOM order on every viewport, so tab order equals visual order. Nothing is hidden; the secondary preview link is inside the proposal box below.

Intended at 320x700 (signed in or out): stage starts near y=264, cover ends near y=410, name from y=446, tagline from y=501, primary action y=550..588 with a two-line name, or y=525..563 with a one-line name. Intended at 390x700: about 20px higher.

### 2. Distinct scenes for the actual catalog

Rendered R3: Neon Colony=colony, LocalMind=workshop, Orbital Maps=orbit, Pixel Commons=colony, and a fifth project=colony because its tagline contains "simulation". Three of five identical compositions.

Fixes in `projectArt` (replaces `projectScene`):
- Weighted scoring instead of first-match. Words in the name and slug count 3, category words 2, tagline words 1. Every scene is scored and the highest wins; ties break toward the more specific scene (orbit, canvas, colony, workshop, atlas, signal).
- "simulation", "simulator", "physics", "metrics" and "telemetry" now belong to the signal scene, not colony. "sim" was removed.
- Expected: Pixel Commons scores canvas 3 from its name ("pixel") plus any tagline art words, beating a "game" category at 2. Neon Colony keeps colony from its name. Orbital Maps ties orbit and atlas on the name and the tie-break picks orbit. LocalMind keeps workshop through "local" (name) and its developer category. The simulation project moves to signal unless its own name or category says otherwise.
- Three stable variants per scene from the slug hash: 1 base, 2 new palette plus one composition change (night colony with lit windows and a lava channel; amber workshop with the terminal on the left; teal ship sprite on a navy board; amber orbit with the system shifted left and rings tilted the other way; violet mesh with shallow bars; sea-chart atlas with relocated route and marker), 3 new palette and mirrored (desert colony; blue workshop; amber creature; violet two-ring giant; green mesh; rose night survey). A project's scene and variant depend only on its own fields, so covers stay stable across search and filters.
- Limitation: two projects that share a scene can still share a variant (one chance in three). Catalog-aware assignment was rejected because it would change a project's cover when the visible set changes.

Labelling unchanged: "Concept illustration" badge on the featured cover, one line in the grid section head, caption on the project hero.

### 3. Project page: story before the first screen ends

Rendered R3: the story section began at y=719 (1280x720) and y=954 (320x700).

Fix: the hero identity now shows the first saved paragraph of the description under the tagline (`firstStoryParagraph`, three-line clamp, omitted when the description only repeats the tagline). The full story stays in section 01 with its heading. Nothing is invented: the excerpt is the project's own text. On small screens the hero cover crops to 2:1, tags, address and tagline spacing tighten, and h1 drops to 32px so the actions stay near y=545..595 at 320x700 with the excerpt visible around y=440..500 (intended, unverified).

## Changed paths in R4

| Path | Change |
| --- | --- |
| `apps/web/components/tanduna/DiscoveryCampaigns.tsx` | `projectArt` scoring + variants, `ProjectScene` variant prop, stage body reorder with details group and in-box preview link. |
| `apps/web/components/tanduna/DiscoveryCampaigns.module.css` | Mobile masthead grid areas, stage details group and link, 2:1 mobile cover, eighteen scene variant rules. |
| `apps/web/components/tanduna/CampaignProject.tsx` | Story excerpt in the hero; uses `projectArt`. |
| `apps/web/components/tanduna/CampaignProject.module.css` | `.heroStory`, tighter mobile hero, 2:1 mobile cover. |
| `docs/design/crowdfunding-discovery-fable-handoff.md` | This document. |

Unchanged since R3: `apps/web/components/tanduna/CampaignCapacityPreview.tsx` and `.module.css`, `apps/web/app/explore/page.tsx`, `apps/web/app/projects/[projectSlug]/page.tsx` (the `join` server action is byte-identical), `apps/web/lib/campaign-discovery.ts`, shared components, global CSS, other routes, backend.

## Behaviour preserved

- Search, kind and category filters, hidden inputs on submit, and Clear filters are unchanged.
- Featured selection is unchanged (first open proposal with a planning estimate, else first open proposal, else first campaign).
- Token estimates render as saved ranges or "token estimate not recorded"; the preview shows "Token estimate unavailable" with no slider for an unknown estimate; a zero maximum has no range to adjust.
- Native range min 0, max 300000 on the seeded estimate, step 1, initial value at the saved minimum, matching `output`.
- Recommendation source, model and provenance render exactly as stored.
- Alternatives are stated as non-additive in the preview legend and the project page note.
- No funding, pledge, speed or roadmap claims anywhere. Snapshot counts keep their caveat.

## Checks for root and Astra

1. 320x700 and 390x700 Explore, signed in and signed out: masthead height (intended about 120px), Start button beside the h1 on row 1, search on row 2, filter row single line, stage start, primary action bottom before y=650, project name and tagline visible above it.
2. 1280x720 Explore: stage still starts near y=214; primary action now above the details hairline; "Try the capacity preview" link inside the proposal box; no horizontal overflow.
3. Scene assignment for the five seeded projects: expect colony, workshop, orbit, canvas, and signal (or another non-colony scene) respectively, with visibly different variants where scenes repeat.
4. Project page 1280x720: excerpt visible under the tagline, actions still on the first screen. 320x700: cover 2:1, excerpt and first action row before y=600.
5. Keyboard: Explore tab order is site nav, search, Search button, chips, Clear filters, featured name link, "Explore the project", "Try the capacity preview" (proposal box), then card name links. Cover links keep `tabindex="-1"` and `aria-hidden="true"`.
6. Capacity preview unchanged from the verified R3 build; re-run the slider, radio and disclosure checks only for regression.
7. Reduced motion stops the workshop cursor blink; mirrored variants (`transform: scaleX(-1)`) must not create horizontal overflow, as the scene is absolutely positioned inside an overflow-hidden cover.

## Root runtime checks pending

No compilation, tests or rendering were run in this confined session. Root runs typecheck, focused tests and browsers at 1280x720, 390x844, 390x700 and 320x700; Astra inspects the actual rendering before integration.

## Root integration update — 2026-09-05

The frozen R4 candidate passed different-Astra review and is integrated into the protected primary checkout. Root reproduced 9/9 focused tests, web typecheck and production build. Actual-primary 320×700 rendering places the discovery action at y=525..563 with no document overflow. The five catalog entries use distinct scene/variant combinations. Root followed project → capacity preview → proposal; keyboard ArrowRight rendered exactly 50,001 tokens, and the unknown alternative removed the slider while retaining explicit 0m developer effort. The original join action remains unchanged. This records local integration and runtime evidence; owner visual acceptance and deployment are not claimed.
