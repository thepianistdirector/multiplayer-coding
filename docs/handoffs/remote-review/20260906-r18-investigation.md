# Workspace and public-task rendering investigation — R17 / 2c2b115

**Concrete rendering failures captured; bounded two-module candidate IMPLEMENTED, AUTOMATED PASS and locally RUNTIME VERIFIED.** This is an investigation and candidate proposal, not independent approval of this newly authored patch or release verification. Root owns separate review, integration and external verification.

Frozen patch: `/tmp/tanduna-rendering-boundary-fix.patch`. Adds only `'use client';` and a blank line to:

- `apps/web/components/tanduna/Frame.tsx`
- `apps/web/components/tanduna/PublicTaskBrief.tsx`

Candidate source: `/tmp/tanduna-rendering-boundary-candidate`, base `2c2b1151ea8af12dbed82eb5dde46d1b3c15c2a8`. Mechanical comparison confirms both entire files remain byte-identical to that commit after the directive prefixes. No R17 landing/campaign extraction, route read, action implementation, CSS, dependency, metadata or prerequisite logic changed. The prerequisite author/root were notified of the disjoint top-of-file change.

## Captured failures

The original QA08 mobile observation was on R15 source369ccca, without component stack. Workspace layout, Members, Treasury and their reviewed frame/navigation helpers remain unchanged through frozen2c2b115; attributing that old report to a specific Treasury source expression was not justified.

**Live R17 workspace:** after root confirmed `dpl_4nyKFqyhu4QApLutpfFJ4FncisZV` on tanduna.com, an anonymous320×844 mobile/touch Chromium probe reached the pinned React418 throw function `rD` on its second visit, Members→Treasury. The expected fiber is `div.td-app[data-sidebar=true]`; React's `rN` hydration cursor already points at that div's first `aside.td-sidebar`. The correct outer div is present as the cursor's parent. This run recorded a throw-site breakpoint but no emitted page/console error, so it is not claimed as an emitted-error reproduction. The debugger pause/recovery/navigation timing can affect later error delivery. All40 document visits eventually rendered; the breakpoint prevents treating them as a clean hydration matrix. Evidence: `/tmp/tanduna-workspace-treasury-live-r17-evidence/report.json`, especially `breaks[0]`.

**Live R17 public task:** root separately reported a React418 on `/projects/commonwild/tasks/tsk_concept_commonwild_002` in `/home/codex/tanduna-handoff/live-r17.json` and extended this investigation. An independent task-only anonymous320px probe reproduced the emitted React418 on visit16, with its exact deployed JS asset stack and throw-site DOM/fiber capture. Expected fiber: `aside.PublicTaskBrief_aside[aria-label="Task details"]`. Cursor: that aside's first `section[aria-labelledby="contributing-title"]`. The correct aside remains present as parent. Evidence: `/tmp/tanduna-public-task-rendering-live-r17-evidence/report.json`.

**Local exact-source baseline:** isolated `/tmp/tanduna-workspace-treasury-review` at2c2b115, production build, synthetic file fixture. Its public legacy task reproduces an emitted React418 on visit8 under the GET-only delayed-Flight proxy. Earlier debugger captures also show `main.PublicTaskBrief_page` expected with cursor already on its first breadcrumb nav, followed by the same aside→first-section shape as live. Evidence: `/tmp/tanduna-public-task-rendering-local-baseline-evidence/report.json`.

Before extending to the task route, 80 local Members/Treasury direct visits at CPU1×/4× plus20 ordinary link navigations were clean. That local negative result did not erase the later live workspace capture. Root additionally reported its own uninstrumented exact-source baseline failure on visit2 at5ms delay, preserved separately in `/home/codex/tanduna-work/r18-root/baseline.json`; this is root-attributed evidence.

The shared observation is a hydration cursor advanced into an already existing host element when React retries that host fiber. It is consistent with the earlier streamed-presentation failure shape, not with a differing balance value or missing DOM node. The exact global React/Next cause remains an inference. No universal framework fix is claimed.

## Candidate behavior and boundaries

`Frame` now supplies its synchronous frame skeleton from a client entry while server-rendered page/sidebar content remains ordinary slots. `PublicTaskBrief` supplies the whole synchronous task presentation from the already loaded plain saved-task props; Frame alone was not assumed to fix the inner task aside. Both modules still receive server rendering through Next. There is no mounted-only gate, empty fallback, suppression, new dependency, error swallowing or relaxation of a product check.

Runtime imports were inspected for the ordinary presentation boundary; server imports are type-only. Full production compilation/type validation succeeds. Task source and reads remain unchanged. Existing R17 landing/campaign client presentations remain intact. This is not a broad security or serialization audit; the separate reviewer/root owns final acceptance of the wider Frame import boundary.

## Candidate evidence

**AUTOMATED PASS** under Node22.23.2, unchanged offline frozen lockfile:

- Production build: `PERSISTENCE_MODE=file DATA_DIR=/tmp/tanduna-rendering-boundary-candidate-fixture AUTH_MODE=local ANALYTICS_MODE=disabled TANDUNA_TASK_REVIEW_MODE=disabled pnpm --filter @multiplayer/web build`. Compilation, lint/type validation, generation and tracing pass. Log `/tmp/tanduna-rendering-boundary-candidate-build.log`; existing Next ESLint-plugin configuration warning remains.
- Six exact ordinary cases PASS (11 unrelated cases unselected): `pnpm --filter @multiplayer/web exec vitest run tests/account-navigation.test.ts tests/task-voting-presentation.test.ts tests/task-publication-recovery.test.ts -t 'sends workspace brand|keeps a sign-in link|keeps the signed-out workspace|renders saved model and effort|describes unpublished Backlog|shows saved dependencies'`.
- `git diff --check` and directive-only byte parity PASS.

**RUNTIME VERIFIED on local candidate:**

- **60/60 direct visits PASS** across Members, Treasury and public task at320px mobile/touch, CPU1× and4×, with0/5/20/40/80ms delays between existing Flight script chunks. **20/20 Members→Treasury ordinary link navigations PASS**. No page errors, console errors or hydration throw-site breakpoints. Heading visibility and horizontal bounds pass. `/tmp/tanduna-rendering-boundary-candidate-evidence/report.json`.
- **30/30 additional task-only visits PASS** using the same synthetic fixture and proxy delay method as the failing local task baseline; no errors, console errors or throw-site breakpoints. `/tmp/tanduna-public-task-rendering-local-candidate-evidence/report.json`. Proxy schedules follow the same repeating delays; browser/system scheduling is not claimed to be deterministically identical.
- **12/12 actual JavaScript-disabled visibility checks PASS:** baseline versus candidate, Members/Treasury/task at1440 and320px. Every main/h1 has positive bounds and no hidden/display:none/hidden-visibility/zero-opacity ancestor. Visible body text and main bounds match baseline exactly on all six comparisons. No page overflow. All six candidate screenshots were visually inspected. `/tmp/tanduna-rendering-boundary-candidate-evidence/visibility.json` and `nojs-{members,treasury,task}-{1440,320}.png`. Unlike rejected R1, the actual public response is visible without JavaScript.

Measured local build tradeoff: public-task first-load JavaScript108→117kB; landing132→133kB; Members/Treasury106kB unchanged. Other Frame consumers can shift shared bundle allocation; this is not a performance improvement claim.

## Reproduction materials and fixture scope

- Baseline server3362: `/tmp/tanduna-workspace-treasury-review`; fixture `/tmp/tanduna-workspace-treasury-fixture/app.json`.
- Candidate server3364: `/tmp/tanduna-rendering-boundary-candidate`; identical fixture `/tmp/tanduna-rendering-boundary-candidate-fixture/app.json`.
- Fixture is a copy of the earlier local seed only. To model the observed public legacy surface, its Commonwild seeded task `tsk_998f32cd9b161cdfb2ac5dd145f3180c` has explicit `LEGACY_UNREVIEWED` publication state. The initial DRAFT fixture correctly returned404; product read rules were not altered. No production configuration or account data was copied.
- GET-only proxies3363→3362 and3365→3364: `/tmp/tanduna-workspace-treasury-evidence/proxy.cjs` and `candidate-proxy.cjs`. Preserve request headers for Next navigation and use identity encoding; only delay existing Flight script pieces, preserving HTML content/order. An initial diagnostic compression-handling failure was corrected before the recorded valid matrices; it was a harness failure, not product evidence.
- Browser scripts in that directory: `probe.cjs`, `live-r17.cjs`, `task-live-r17.cjs`, `task-local-baseline.cjs`, `candidate.cjs`, `task-local-candidate.cjs`, `visibility.cjs`. Copy scripts/change outputs when reproducing so existing evidence is preserved.
- Browser environment: `LD_LIBRARY_PATH=/home/codex/tanduna-work/browser-libs/root/usr/lib64 FONTCONFIG_FILE=/home/codex/tanduna-work/browser-libs/fonts.conf`. Node path `/home/codex/tanduna-work/node-v22.23.2-linux-x64/bin` plus existing `/opt/founderos-tools/bin`.

The reviewer used the existing installed Playwright after finding the browser CLI unavailable. No new versions, provider invocation, paid continuation, login, production/user-record write, commit, push, deployment, primary edit, delegation, or broad Auth/RLS/security/runner suite occurred. Only owned synthetic fixture preparation and the frozen two-module candidate changed.

Safe next step: separate stable-source review and root reproduction/integration, preserving prerequisite metadata changes; then exact candidate deployment evidence under root's existing owner authorization. Remaining sitewide routes, authenticated mutations, complete accessibility and universal hydration behavior are NOT TESTED by this bounded proposal. Earlier R2 SSR artifacts overwritten by root are not relied upon here; all evidence in the directories above is separately attributable.
