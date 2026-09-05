# Tanduna visual reset — reference shortlist

Research date: 2026-09-04. Owner selection: **LINEAR FOR LANDING AND PRODUCT**, confirmed by Lucas: “i choice Linear Yes.” This selects the reference, not acceptance of an implementation. Mutable project status remains in `.planning/STATE.md`.

## Owner brief

Lucas rejected the complete current landing and product interface after Chrome review. Restart the visual design from zero and closely follow an excellent existing reference, approximately 95% of its layout and interaction language, with limited Tanduna identity changes. Preserve the existing engineering and working product behavior. Fable 5.1 XHigh authors all resulting UI/UX; root supplies references, integrates and verifies. Earlier visual drafts are superseded.

## Inspected shortlist

| Direction | Primary references | Observed visual qualities | Fit and limitation |
| --- | --- | --- | --- |
| **A. Linear — recommended** | [Landing](https://linear.app/homepage), [UI refresh](https://linear.app/changelog/2026-03-12-ui-refresh), [design rationale](https://linear.app/now/behind-the-latest-design-refresh) | Left-aligned sans-serif hero, near-black neutral canvas, generous headline area followed by a large working-product presentation. Compact grouped sidebar, restrained icons, focused center content, contextual properties and discussion. | Closest match to coordinating projects, people and agents. A coherent reference across marketing and daily work. Tanduna still needs explicit public discovery, contribution and poll comparison surfaces. |
| **B. Dub — light alternative** | [Landing](https://dub.co/), [dashboard views](https://dub.co/blog/new-links-dashboard) | White canvas, centered headline, clear paired actions, subtle grid, selectable product previews. Compact rows and richer cards with aligned metadata and local filter/display controls. | Strong for approachable discovery, project lists and contribution summaries. Its marketing/attribution information model requires more adaptation than Linear's project model. |
| **C. Raycast landing + Linear product** | [Raycast landing](https://www.raycast.com/), [Linear product presentation](https://linear.app/homepage) | Raycast uses a floating navigation frame, a centered headline and bold red/blue material behind the hero. Product demonstrations and focused feature sections follow. | Stronger expressive identity for marketing. The launcher itself is not a suitable primary web-workspace reference; use Linear for the working product if this direction is selected. More visual systems to reconcile. |

Root visually inspected these pages in actual Chrome at a 1512 × 771 viewport. The sources show real published product presentations, not a design-gallery concept. The Linear design-rationale article failed in Chrome on the first attempt; its text was available through web retrieval. The separate UI-refresh article and homepage rendered successfully. No authenticated product account was opened or changed. This research establishes inspectable examples and observed qualities, not proof of their conversion performance or complete usability.

Native screenshots of the three landing directions and published interface examples were shown in the task. The original Chrome reference group disappeared during the local runtime interruption. Linear's homepage has since been reopened and measured in the in-app browser. Use the links above to reopen the published references; current runtime status is recorded in `.planning/STATE.md`.

## Meaning of close adherence

Linear is the selected authority for composition and interaction language. Dub and Raycast remain comparison history and must not dilute the selected system. The former graphite/amber/serif direction has no visual authority.

Root measured the actual Linear homepage at 1512 × 771: canvas `rgb(8,9,10)`; primary text `rgb(247,248,248)`; sans-serif family starting with Inter Variable and SF Pro Display; hero 64px/64px, weight 510, tracking -1.408px, left x114 and top y272. Its outer hero container is 1344px wide with 32px horizontal padding. Demo sidebar rows are 208 × 28px, 13px type, 8px icon gap, 7px horizontal padding and 8px radius. Sidebar group captions are 12px/14px; demo issue heading is 20px/26.6px. These are inspected reference measurements, not a requirement to load a new font dependency or preserve illegible low-contrast captions.

Root also inspected the live homepage at 390 × 844: document width390, headline starts x23/y196 with width343, font38px/41.8px and tracking -0.836px. The mobile header keeps identity left and account actions/menu right; the hero remains left aligned. The product presentation appears below its description with a deliberately cropped miniature workspace. A miniature marketing preview does not justify compressing Tanduna's working mobile controls to that scale.

Follow the chosen reference's composition, width relationships, type scale, line lengths, spacing rhythm, surface hierarchy, list density, action placement and disclosure behavior. Use one primary reference per surface and compare actual rendered screens directly. A dark palette alone, a similar hero sentence or a collection of vaguely similar cards does not meet the request. The approximate percentage is an owner expression of fidelity, not a measured pixel-equivalence claim.

Tanduna uses its own name, mark, copy and actual project data. Reference logos, customer claims, testimonials and proprietary illustrations do not become Tanduna content. A change of identity does not require inventing another page structure. Final accent/color choices and original visual assets belong to Fable's selected-direction implementation.

## Product content and interaction constraints

- Brand: **Tanduna**. Domain: **tanduna.com**. Tagline: **Give your ideas a team.** Publication remains unauthorized.
- A living project is the main object. People discover or create projects, discuss options, vote, contribute capacity and review work.
- Open-source projects receive free platform services; contributors supply compute. Private projects pay. Prices and a usable hosted purchase flow are not yet configured.
- Personal computers connect through a small installable connector; collaboration and governance happen on the web.
- Poll options can carry estimated token ranges, uncertainty, risks and advisory provenance. Current saved recommendations are author input, not a live AI run. Unknown estimates remain unknown.
- Configurable capped role/tenure/contribution weights use a fixed opening snapshot. Contribution metering is currently unavailable. Vote results and maintainer decisions remain distinct.
- Actual end-to-end agent execution is not verified. No fabricated work results, measured token totals, customer logos, testimonials, or traction figures.

## Reference-to-product comparison targets

These identify what the reference must help solve; Fable owns the final screen design.

| Tanduna surface | Comparison target |
| --- | --- |
| Landing | Hero scale and line breaks, navigation, primary action clarity, prominence of the actual product, disciplined section pacing |
| Discovery and Home | Search/filter placement, project row hierarchy, useful metadata, empty state and a clear create/join path |
| Project workspace | Stable project context, compact local navigation, clear current location and one dominant work area |
| Conversations | Readable thread width, lightweight composer, author/time hierarchy, multiline input and retained drafts on failure |
| Poll list and detail | Scannable status, comparable options, estimates/risks visible at the decision point, separate advisory/result/decision, clear vote feedback |
| Creation forms | Short visible path, grouped fields, contextual help, focused errors and preservation of entered work |

## Delivery and comparison bar

First prepare the selected landing, one populated project workspace and a rich poll detail as a connected, inspectable candidate. Compare them with the reference at desktop and mobile sizes before expanding the design across remaining routes. This is the first implementation slice of the complete redesign, not a substitute for it.

Required evidence: actual desktop and 390/320px rendering; legible content without horizontal overflow; keyboard navigation and focus; ordinary loading, empty and validation/error recovery states; preserved authoritative actions and entered text; console/runtime errors on the changed ordinary flows. Judge fidelity of hierarchy, spacing and density explicitly. Keep meaningful dissent from the fresh critic. Passing functional checks does not establish owner acceptance of visual quality.

All work remains local and private, in an independent Fable clone before integration. No cyber work, sign-in changes, execution-protocol work, provider mutations, new production dependencies, deployment or Git publication.

## Shared-system integration checks

The first pass also affects ordinary pages that have not yet been redesigned: task/build lists, pull requests, releases, treasury, organizations, profiles, Jams and Inbox. Their source currently relies on the global color variables, `rounded-control` / `rounded-panel`, and accent-button foreground compatibility. Check these pages after the shared stylesheet and layout freeze. Preserve imported shared exports until their consumers migrate.

Existing URLs and plain-form fields are functional contracts: pull detail includes the repository segment and `?tab=` navigation; project release links cross into `/projects/{slug}/releases/{id}`; organization links distinguish public and workspace project views; organization and Jam creation retain their current field names and persisted-result redirects. The remaining visual pass must preserve these behaviors. This inventory concerns ordinary presentation and does not expand the paused execution or sign-in scope.
