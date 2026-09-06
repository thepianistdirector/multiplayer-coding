# Independent QA08 mobile-focus review

APPROVED for integration within the bounded mobile-focus/target scope. No blocking functional findings.

Stable source reviewed: `/tmp/tanduna-mobile-focus.patch`, checkout `/tmp/tanduna-mobile-focus`, base f66612b. Five changed paths: globals.css, root layout, new FocusScroll.tsx, Guide.module.css, DiscoveryCampaigns.module.css. Reviewer made no candidate-source edits and no production/provider calls.

Source assessment:
- FocusScroll reacts only to focus-visible HTMLElement targets. It waits until the next animation frame, checks the target is still focused, and adjusts each overflowing horizontal ancestor from inner to outer using fresh target bounds. The six-pixel inset leaves room for the current focus ring. It changes only scrollLeft and does not call focus or scroll the document.
- Cleanup cancels the queued frame and removes the exact focusin listener. Later focus events cannot affect removed component state.
- Mobile controls covered by the patch receive 44px dimensions/minimums. The workspace top bar grows to52px and its sticky subnav offset and menu height budget move consistently. Guide/discovery strip padding and project/task-view padding provide focus-ring space. Desktop breakpoints remain separate.
- No backend, account, task execution, publishing or provider changes are introduced.

Evidence independently inspected:
- Root report `/tmp/tanduna-mobile-focus-evidence/report.json`: exactly108 checks, errors=[], consoleErrors=[], failure=null, base127.0.0.1:3298. Root used its identified Commonwild legacy PG fixture so task-view controls were present. Earlier empty-fixture failure remains an honest fixture gap, not a passing run.
- Reviewed verification script assertions: Tab/ShiftTab preserve focus, minimum44px targets, viewport/container ring room, menu Escape focus return and no document overflow at320/390. Inspected task-view320 screenshot; focus ring and target remain visible.
- Report exercises one scrolling ancestor per focus target. Added independent browser fixture using the exact candidate FocusScroll source to exercise two nested horizontal ancestors, pending-frame cancellation, listener cleanup and focus after unmount. Result `/tmp/tanduna-mobile-focus-review/result.json`: inner scrollLeft636, outer378, both right gaps6px, scrollTop0, target still focused/focus-visible; after unmount listener count0 and both scroll positions remain0 even after later focus; errors=[]. Reproducer `/tmp/tanduna-mobile-focus-review/check.cjs`. No test or source changes to the candidate.
- `pnpm --filter @multiplayer/web exec vitest run tests/nav-routes.test.ts -t 'no Link or href points at a missing app route'`:1PASS,1excluded.
- `pnpm --filter @multiplayer/web exec tsc --noEmit --incremental false`:PASS.
- `git diff --check`:PASS.

Limits: Chrome/Playwright local browser evidence only; no physical-device, all-browser, full accessibility-conformance or production-release claim. Root owns integration/build3215 and deployment verification. This review does not review the task worker or forthcoming service/deployment wrapper.
