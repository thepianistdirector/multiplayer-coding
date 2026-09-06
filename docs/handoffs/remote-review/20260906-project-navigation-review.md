# Independent project-navigation boundary review

**APPROVED for bounded source integration; no actionable source finding in the frozen two-path patch.** Visible navigation/rendering checks pass. **The overall hydration error gate remains FAILED on the separately reproduced overview body.** The sidebar correction is not established by a matched local Members baseline failure; production correction is NOT VERIFIED. This approval is not release approval or a claim that workspace hydration is fixed globally.

Subject: `/tmp/tanduna-r18-project-navigation-fix.patch`, base `a0d16da3f6f50309e2d42e7718697b6d4314d05c`. Independent clone: `/tmp/tanduna-project-navigation-review`. No source authorship or primary edits by this reviewer.

## Source and import review

The project layout differs from baseline only in its import target: ProjectNav → ProjectNavigation. Mechanical byte comparison confirms every existing read, viewer projection, not-found wrapper, layout prop and child slot is unchanged. The only new file is the five-line client re-export wrapper for ProjectSidebar and ProjectTabs.

ProjectNav itself is unchanged. Its pure `projectGroups` helper remains importable from the original module by Showcase, and the server overview still imports ProjectPeople from the original module. The wrapper does not mark those existing server imports as client references. The imported presentation graph contains synchronous components and existing client-safe helpers; no new backend getter, browser data fetch, action implementation, form authority, capability check or dependency is introduced. Independent production build succeeds across the complete app graph.

The new client sidebar reconstructs the original navigation from already loaded project/channel/switcher/viewer values. It retains the existing own-project versus public-rail selection, section targets, channel links, signed-in/out controls and public/About label. Desktop and mobile reuse of the sidebar remains as before. Page content stays an ordinary server child slot in AppFrame.

**Accepted data-shape tradeoff:** the layout passes a full scoped Project and full Project[] rail, although the navigation types consume fewer fields. Thus unused description/owner/organization/cover metadata is newly serialized with those records. Existing project/search getters already scope them to the viewer; no credential or new-read-authority finding was established. Root explicitly accepted keeping this frozen patch stable and treating narrow DTO projection as a later payload improvement. No projection was added by this reviewer. First-load JS in the author build remains106kB for Members/Treasury, with landing shared allocation133→134kB. No overall performance improvement is claimed.

## Independent verification

- Unchanged offline frozen-lockfile install, Node22.23.2; no downloads/new versions.
- **6 exact ordinary tests PASS,11 unselected:** `pnpm --filter @multiplayer/web exec vitest run tests/account-navigation.test.ts tests/task-voting-presentation.test.ts tests/task-publication-recovery.test.ts -t 'sends workspace brand|keeps a sign-in link|keeps the signed-out workspace|renders saved model and effort|describes unpublished Backlog|shows saved dependencies'`. These test ordinary presentation behavior, not the hydration timing property.
- **Production build PASS**, including compilation, lint/type validation, page generation and tracing. File/local/analytics-disabled/review-disabled configuration only. `/tmp/tanduna-project-navigation-review-build.log`. Existing Next ESLint-plugin configuration warning remains.
- `git diff --check` and layout import-only byte comparison PASS. Only the intended two paths differ from base.
- **Independent actual JS-disabled rendering:6 checks PASS** for Members/Treasury at1440/390/320 using the exact candidate build on4394 and a copied synthetic fixture. Main dimensions are positive; no hidden/display:none/hidden-visibility/zero-opacity ancestor; no document overflow. Desktop Members and320px Treasury screenshots visually inspected.
- **Three independent navigation checks PASS:** native JS-disabled menu→Members at390 and320; hydrated320 keyboard menu→Treasury updates the heading and closes the menu. Page errors empty. No account/record mutation performed.
- Evidence `/tmp/tanduna-project-navigation-review-evidence/visibility.cjs`, `visibility.json`, and `nojs-{members,treasury}-{1440,390,320}.png`. In that JSON, width/height are measured main bounds; configured viewport sequence is1440,390,320 as preserved in the script and screenshot filenames.

## Failure evidence and exact limits

The author captured actual emitted R18 React418 on Members visit29 with exact deployment assets `dpl_5kh56iQhiefgWpHyhK1zVN5qbB8R`. Expected fiber: `aside.td-sidebar[aria-label=Navigation]`; hydration cursor is already on that aside's first `div.td-sidebar-head`, with the correct aside present as parent. `/tmp/tanduna-r18-members-live-evidence/report.json` was read independently. This supports targeting the navigation presentation seam rather than changing the Members list. It does not prove the precise global framework cause.

Local baseline evidence must remain negative:40 instrumented +70 uninstrumented Members visits with normal whole-Flight-tag delays, then20 segmented Members visits, did **not** reproduce the sidebar error. Their reproduction assertions correctly fail. No baseline-failure→candidate-pass claim can be made for Members locally.

The author expanded candidate testing to54 document visits at1440/390/320 and12 Members→Treasury→Back cycles. Members/Treasury emitted no error in that run, but three React418 errors occurred on `/p/commonwild`; therefore `/tmp/tanduna-r18-members-segment-candidate.json` is an overall **FAILED** matrix, not a pass.

The subsequent corrected transport comparison reproduces the same overview failure on both sources: baseline visit3, navigation candidate visit7. Expected `ul.td-list`; cursor already at its first `li.td-row` containing the general channel. This is a separate body subtree, outside the two-path navigation change. Both `/tmp/tanduna-r18-overview-{baseline,candidate}-evidence/report.json` were read and their matching fiber/cursor shape confirmed. Root assigned that overview work separately; no overview edit is part of this review.

The segmented diagnostic parses Flight payload JSON and splits only text payloads while preserving sequence. This reviewer flagged possible UTF16 surrogate splitting in its first version; the corrected proxy now segments by codepoint and asserts both joined string equality and concatenated UTF8 byte equality. The author's six-payload audit found no split-surrogate differences in the prior fixture samples. The corrected paired overview evidence uses the fixed proxy. This is a diagnostic transport schedule with additional script segmentation, not a claim of byte-identical HTML or a production reproduction schedule.

Additional author-attributed evidence was read: baseline/candidate JS-disabled dimensions/text/sidebar parity across six cases each; keyboard menu/Escape/focus restoration; saved Markdown download matching title/ID/criteria, errors[]. See `/tmp/tanduna-r18-members-rendering-handoff.md`, `...candidate-visibility.json`, and `...controls.json`. These do not override the failed overview matrix or establish a local sidebar counterfactual.

## Disposition

Integrating this exact navigation boundary alongside the separately reviewed prerequisite change is acceptable from the bounded source/import/rendering review. Root must retain the failed overall error gate until the separate overview correction is reviewed and the exact combined candidate is reproduced. Root then owns external target verification. No global workspace fix, production correction, accessibility conformance or release readiness is asserted here.

No primary/backend/CSS edits, new dependency/provider, broad Auth/RLS/security/runner suite, production/user-record write, paid continuation, commit, push, deployment or delegation occurred. Reviewer runtime4394 is an isolated synthetic file fixture; earlier task runtimes are not relied upon for this candidate's independent source/build checks.
