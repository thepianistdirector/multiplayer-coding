# Independent Fable image integration review

Disposition: **APPROVED with root's exact alt-text correction included.** No other actionable finding. Corrected isolated build, focused checks and bounded local browser matrix pass. Full PNG transfer size is a material limitation, recorded below; no assets were transformed.

## Frozen subject and isolation

Reviewed `/home/codex/tanduna-handoff/campaign-refresh-20260906/image-integration.patch` and `image-assets.tar.gz` against `b3e2b6999e2231197882f766172d95f1a82a9541` in own `/tmp/tanduna-fable-images-review`. Six source paths: CampaignProject.tsx, DiscoveryCampaigns.tsx, LandingCampaignArt.tsx, PublicCrowdfundingLanding.module.css, new GeneratedCover.tsx and GeneratedCover.module.css; four PNGs under apps/web/public/project-references. Archive contains exactly those ordinary image files; path/type checks passed before extraction. Initial normal patch apply-check passed. No author/primary edits, provider/storage/database/production action or delegation. Existing frozen-lock dependencies were installed offline, without scripts or version changes.

Root subsequently supplied one correction: GeneratedCover Commonwild alt “a shared well” → “a season bell”. Applied that exact correction only in reviewer-owned copy, rebuilt, and verified the corrected alt in runtime. No image pixels changed.

## Findings and source review

**Resolved P3 — Commonwild alt description.** All four actual source PNGs were independently viewed. Commonwild's central structure is visibly a bell, so “shared well” was inaccurate. Root's corrected “season bell” resolves it. Motion Foundry's preview/timeline/audio interface, Lore Commons' source/highlight/linked-note interface, and Patchwork Studio's form/action/signup-table interface match their corresponding descriptions. Their labels explicitly identify AI-generated references and planned products, not functioning screenshots.

The map contains only commonwild, motion-foundry, lore-commons and patchwork-studio. An own-property lookup returns null for other slugs, preserving existing decorative artwork selection. The entire SavedWorkArt fallback function and following source are byte-identical to b3e2b69; original ProjectScene/projectArt fallback remains. The CampaignProject diff is limited to hero-art selection, image rendering and caption; saved story rendering, links/actions and other content remain outside those hunks. Root must keep applying these normal hunks around its newer T143 changes, rather than replacing CampaignProject wholesale.

The component is synchronous, with local static URLs, explicit1672×941 dimensions, eager featured/hero loading and lazy card loading. No hooks, dates, locale sorting, new authority, provider call, upload or stored cover mutation. Captions occupy a separate flex row below the image. Existing enclosing image frames own cropping and clipping. At320px the public project hero uses its existing2:1 frame: image286×115.61px plus26.39px caption; this is a centered crop, not a full-resolution inspection view. Observed caption text fits and stays within its frame. Existing Explore decorative cover links remain aria-hidden/non-tab-stop, with the project title/action as the navigation path; this review makes no broader accessibility-conformance claim.

## Independent verification

Both original and corrected web builds passed. Final corrected log `/tmp/tanduna-fable-images-review-corrected-build.log` (existing Next ESLint-plugin notice only); original `/tmp/tanduna-fable-images-review-build.log`. `git diff --check` passed. Exact ordinary check:

`pnpm --filter @multiplayer/web exec vitest run tests/campaign-discovery.test.ts -t 'lists every public project by visibility alone|shows a public project|keeps non-public results'`

Result3PASS/9unselected skips; `/tmp/tanduna-fable-images-review-tests.log`. No new tests or broad suites.

Own production runtime4418 uses only `/tmp/tanduna-fable-images-review-data/app.json`, copied from the existing synthetic fixture. Project Aster's visibility was changed to PUBLIC only in that owned local fixture to exercise an unmapped slug; no original fixture or actual project changed. Synthetic fixture text is not evidence for current production campaign content.

Evidence directory `/tmp/tanduna-fable-images-review-evidence`:

- `check.cjs` / `report.json`:14 completed JS-on cases, landing, Explore, all four public project routes and unmapped fallback route at1440/320. All completed cases: HTTP200, generated-image natural dimensions1672×941, image responses200, positive image/caption bounds, caption inside frame without scroll clipping, no horizontal overflow, pageerrors[]/consoleErrors[].
- The initial script later stalled during the first JS-off Playwright stable-scroll operation; interrupted run preserves its harness “Element is not attached” failure after14 completed cases. This is not represented as a wholly passing initial script.
- `check-supplemental.cjs` / `report-supplemental.json`: reran only3 JS-off320 cases (landing/Explore/Commonwild) using direct scroll and bounded native-load polling, plus actual keyboard title-link navigation from Explore to Commonwild. **4PASS, failure:null**, no page/console errors. No application error was hidden or suppressed.
- Screenshots alongside. Independently viewed corrected320px JS-off Commonwild and Explore first screens: image, AI-reference caption, project identity and usable actions visibly rendered. Viewed landing320px JS-off and desktop Motion Foundry as well. All four full source PNGs viewed separately.

These total17 page/layout/JS cases plus1keyboard journey. They are ordinary local checks, not stressed hydration or production evidence. Root owns final combined-source build/runtime and release packaging.

## Transfer-cost limitation

The four unchanged full-source PNGs total **7,133,783 bytes (~6.80MiB)**: Commonwild2,703,210; Motion Foundry1,820,328; Lore Commons1,495,479; Patchwork Studio1,114,766. A plain img with no srcset serves the same full PNG at320px and desktop widths. Lazy loading defers cards but does not reduce bytes when visited/scrolled. Root explicitly requested this cost be retained as a limitation; no automatic optimization, image generation, provider route or unreviewed format conversion was performed. This approval does not claim mobile network performance was optimized.
