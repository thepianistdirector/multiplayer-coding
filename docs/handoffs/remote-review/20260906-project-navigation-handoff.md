# R18 Members rendering investigation and navigation candidate

Frozen candidate `/tmp/tanduna-r18-project-navigation-fix.patch`; source `/tmp/tanduna-r18-members`, basea0d16da3f6f50309e2d42e7718697b6d4314d05c. Two paths only: new5-line client re-export module ProjectNavigation.tsx and one project-layout import replacement. IMPLEMENTED / build and focused tests PASS / bounded visible rendering and controls PASS. Expanded hydration matrix FAILED on a separately reproduced preexisting overview subtree. No universal or release-ready claim.

## Actual captured cause

Anonymous GET-only liveR18 probe reproduced emitted React418 on Members visit29. Exact assets identify deploymentdpl_5kh56iQhiefgWpHyhK1zVN5qbB8R. Expected fiber: `aside.td-sidebar[aria-label=Navigation]`; hydration cursor already points at its first `div.td-sidebar-head`, and the correct aside exists as that node's parent. Evidence `/tmp/tanduna-r18-members-live-evidence/report.json`, script `/tmp/tanduna-r18-members-live.cjs`.

This implicates the shared project sidebar's streamed JSX, not the Members list. Root explicitly extended ownership to the implicated ProjectNav presentation seam. No speculative Members edit was made.

## Proposed source

ProjectNavigation.tsx marks only ProjectSidebar/ProjectTabs presentation exports as client entry points, reusing their complete unchanged implementation from ProjectNav. Project layout imports that wrapper. ProjectNav's pure helpers/types remain available to server callers. Layout reads, project/member sorting, memberships, data policies, Frame, server action implementations, markup, CSS and dependencies remain unchanged. This avoids sending the sidebar's nested server JSX descendants into the client Frame while preserving normal SSR.

The existing props include the already scoped project/rail/channel data. The full project object is serialized at this boundary; narrowing it to the four displayed fields is a possible later payload improvement, not a new read capability. Root accepted this ordinary architecture tradeoff during source review. First-load JS reported Members/Treasury106kB unchanged; landing shared allocation133→134kB. No performance improvement claimed.

## Evidence and limitations

- Own unchangedR18 production fixture:40instrumented and70uninstrumented Members visits under varied whole-Flight-tag delays found no errors. The70-run correctly FAILS its requirement to reproduce the baseline, retained in `/tmp/tanduna-r18-members-baseline-uninstrumented.json`. Do not represent these as a baseline-failure→candidate-pass comparison.
- Stronger transport probe splits JSON-parsed `[1,payload]` Flight strings into short pieces while preserving payload sequence. Original V1 sliced UTF16; independent reviewer requested codepoint preservation. Corrected `/tmp/tanduna-r18-members-segment-proxy.cjs` uses Array.from and asserts both string and concatenatedUTF8 byte equality. V1 retained as `...proxy-v1.cjs`; audit `/tmp/tanduna-r18-members-v1-payload-audit.json` confirms no split-surrogate byte differences in the six actual baseline/candidate fixture payloads used. Never evals HTML; GET only; other HTML order/content retained.
- V1 segmented baseline20Members visits remained clean, so its reproduction assertion also correctly FAILED: `/tmp/tanduna-r18-members-segment-baseline.json`.
- Expanded candidate matrix:54document visits across Members/Treasury/project overview at1440/390/320, plus12Members→Treasury→Back cycles. It completed navigation but FAILED zero-errors: three418 events on overview `/p/commonwild`. No Members/Treasury error was emitted in this run. `/tmp/tanduna-r18-members-segment-candidate.json`. Do not call the full matrix passed.
- Corrected byte-preserving paired overview capture establishes that failure already exists without this patch: baselineFAILSvisit3, candidateFAILSvisit7 with the same exact expected `ul.td-list` and cursor at its first `li.td-row` containing the general channel. Both reports `/tmp/tanduna-r18-overview-{baseline,candidate}-evidence/report.json`. This is a different body subtree from the live sidebar capture. No overview fix is included; root informed before any release decision.
- Genuine JS-disabled SSR:6baseline plus6candidate checks across Members/Treasury at1440/390/320. Main bounds, visible text and sidebar text match exactly; all positive dimensions/no hidden ancestor/no document overflow. Native menus open and expose project links. `/tmp/tanduna-r18-members-{baseline,candidate}-visibility.json`; candidate320Members screenshot visually inspected. No null fallback or mounted-only gate.
- Actual keyboard menu opening/Escape/focus return on Members and Treasury and saved Markdown download matching task title/ID/criteria PASS, errors[]: `/tmp/tanduna-r18-members-controls.json`.
- Production build including lint/type validation PASS: `/tmp/tanduna-r18-members-candidate-build.log`.
- Exact6ordinary tests PASS (11unselected): `pnpm --filter @multiplayer/web exec vitest run tests/account-navigation.test.ts tests/task-voting-presentation.test.ts tests/task-publication-recovery.test.ts -t 'sends workspace brand|keeps a sign-in link|keeps the signed-out workspace|renders saved model and effort|describes unpublished Backlog|shows saved dependencies'`. Log `/tmp/tanduna-r18-members-candidate-tests.log`. These are unchanged presentation/ordinary action smoke checks, not proof of the hydration property.
- git diff --check PASS. Source frozen before runtime; no later source changes.

## Reproduction environment

Candidate3372, source `/tmp/tanduna-r18-members`. Baseline3378, independent source `/tmp/tanduna-r18-members-baseline-source` ata0d16da using copied previously verifiedR18-equivalent build from `/tmp/tanduna-rendering-boundary-candidate` (2c2b115plus the exact twoR18directives). Earlier110baseline probes used this task's own unchangeda0d16da build before candidate rebuild. Both runtimes use only synthetic seed fixture `/tmp/tanduna-r18-members-fixture/app.json`, copied from prior local fixture; no production data/configuration.

Whole-Flight proxy3373→3372; corrected segmented3377→3378baseline and3379→3372candidate. Reserved root/prerequisite ports3374–3376 untouched. Scripts under `/tmp/tanduna-r18-members-*` and `/tmp/tanduna-r18-overview-*`; copy scripts/change report paths before reruns. Node22 path `/home/codex/tanduna-work/node-v22.23.2-linux-x64/bin`; browser LD_LIBRARY_PATH `/home/codex/tanduna-work/browser-libs/root/usr/lib64`, FONTCONFIG_FILE `/home/codex/tanduna-work/browser-libs/fonts.conf`.

Root/different-author review and root reproduction remain required. Candidate targets captured sidebar failure; no local sidebar baseline reproduction was obtained and production correction is NOT VERIFIED. Separate overview failure is positively reproduced on both sources and remains unresolved. No suppression, tolerance change, framework change, paid/provider invocation, production write, broad Auth/RLS/security/runner suite or delegation occurred. Only isolated source/fixture/evidence changed.

## Final targeted run

`/tmp/tanduna-r18-members-targeted-candidate.json`:54/54 Members document visits (18each1440/390/320) plus12/12 Members→Treasury→Back cycles PASS using the corrected codepoint/UTF8-asserted segmented proxy3379. Zero page errors and console errors; heading visibility and document width checks pass. Script `/tmp/tanduna-r18-members-targeted-check.cjs`; stdout `/tmp/tanduna-r18-members-targeted.log`; target screenshots `...targeted-{1440,390,320}.png`. This provides the dedicated sidebar/Members target assessment requested by root. It does not turn the separate54-visit expanded overview matrix into a pass, prove universal rendering correctness, or manufacture a local sidebar baseline failure.

The candidate is now complete for independent bounded review: exact frozen2-path patch, build6tests/visibleSSR/native controls/targeted54+12navigation evidence, positive liveR18 sidebar capture, and all negative/failed experiments retained. Root assigned the existing overview mismatch to a separate author. No additional source edit was made.
