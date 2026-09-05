# R15 ordinary hydration investigation

Outcome: UNREPRODUCED within the bounded checks below. The initial one-off React 418 remains unexplained; it is not marked resolved and no speculative product fix is proposed.

Root's first public 42-check run completed its navigation/content assertions but collected one minified 418 without a route/stack. It is preserved at `/home/codex/tanduna-handoff/live-r15-initial-react-error.json`. Root's second identical run, now recording URL/stack, passed 42 checks with errors[]. This leaf then ran a separate targeted public check against https://tanduna.com, source 369ccca.

## Independent runtime evidence

`/tmp/tanduna-r15-hydration-check.cjs` ran from 22:49:06 to22:49:39 UTC on 2026-09-05, using the existing Playwright Chromium and Node 22 installation. Anonymous fresh browser contexts; no identities, sign-in, record mutations or provider activity.

36 assertions/checks passed: two iterations in each 1440/en-US/UTC, 390/en-US/UTC, 320/en-US/UTC and 390/pt-BR/America-Sao_Paulo context. Each iteration loaded `/p/commonwild/tasks?view=all`, reloaded, applied a native GET text filter and checked retained filter value; then navigated Home→Explore→Commonwild→Back→Back and required the correct Home heading under `/app`. Final workspace screenshots cover each context. Recorded pageerrors[], consoleErrors[], failure:null. 359 captured document/RSC responses all returned 200.

Raw evidence: `/tmp/tanduna-r15-hydration/report.json` includes request order, timestamps, step names and URLs. Screenshots are in the same directory. The 1440 and 320 screenshots were visually inspected and show the expected task list/filter layout. One initial script attempt expected the heading's accessible name to be exactly Tasks, overlooking its rendered count 6; that selector error is preserved as `initial-selector-failure.json`. The corrected assertion explicitly includes the rendered count; no product assertion was relaxed.

## Bounded source diagnosis

Read exact Git source 369ccca for the workspace task page, TaskFilters, ProjectWorkList task rows, LocationBar, Frame, NavLink, DisclosureMenu, PublicTaskBrief and HomeHistoryRecovery. No definite invalid nesting or changing server/client input was identified in these inspected paths.

- TaskFilters is a server component using a native GET form and saved default values; no random/time/locale rendering branch was found there.
- Task list rows use saved RSC values and ordinary list/block markup. The inspected count/subtitle path is deterministic saved data.
- NavLink changes an aria-current attribute from the pathname while retaining the same element tree. DisclosureMenu's close-on-navigation behavior runs in an effect.
- HomeHistoryRecovery returns null and registers its reload logic in effects; it has no server-rendered subtree to mismatch. This does not prove it cannot interact with routing timing, but no such connection was reproduced.

React's official 418 explanation identifies an SSR/client hydration mismatch and client regeneration; it lists several possible triggers, not a diagnosis of this occurrence: https://react.dev/errors/418. Current evidence does not identify which page or trigger caused the original error, nor establish that it shares the previous pinned-Next Home mismatch cause.

No further soak, source change, service/runtime rebuild, auth investigation or deployment was performed. If 418 recurs, retain the newly instrumented route, step, stack and request ordering before assigning a targeted fix. Current repeated public navigation evidence is clean within these limits.
