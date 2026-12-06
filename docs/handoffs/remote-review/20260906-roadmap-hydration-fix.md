# Roadmap requirements hydration correction

Status at 17:42 UTC: IMPLEMENTED and RUNTIME VERIFIED in an isolated source fixture. Production still runs the prior R25 source; no deployment or hosted closure is claimed here.

Public Commonwild and Motion Foundry roadmaps previously emitted React hydration error 418. The original 84-case rollout result remains 82 PASS / 2 FAIL. Those failures are retained in the earlier rollout evidence.

## Cause and narrow change

A fresh anonymous Commonwild trace captured the requirements wrapper during React's retry. React had already claimed the `div.space-y-4.text-sm` and advanced its hydration cursor to the first `p.td-muted`. Some server-rendered section children were still lazy Flight records. Retrying reset the host fiber's DOM reference without rewinding that cursor; the next host claim compared the wrapper with its own paragraph and threw 418. The trace includes the same task, CW-006, and both retry and mismatch frames. It establishes the immediate failure mechanism, not a general failure rate.

The installed Next 15.5.23 app uses its compiled React/ReactDOM `19.2.0-canary-0bdb9206-20250818`. The workspace's top-level React 19.1.1 version alone does not identify this reconciler.

Fable 5.1 Medium proposed making `TaskPlanningRequirementsView.tsx` an explicit client boundary. Its synchronous helpers now construct the requirements subtree from plain saved requirements/evidence props. Existing markup, text, UTC date formatting, links and fallbacks are unchanged. Server rendering remains enabled. The only source change is the directive and its explanatory comment; no framework patch, dependency update or error suppression is included.

The direct caller remains `TaskPublicationPlan`, used by the public roadmap, scoped proposal and client editor. Reads still pass through their existing project/publication boundaries. The component's server import is type-only. The emitted requirements client module is 7,564 bytes and imports only the JSX runtime. Its public-route client reference is present in the production build manifest. The new boundary serializes the closed planning/public-source metadata rather than only rendered text, so whole HTML documents and Flight payloads are expected to differ.

## Evidence and limits

Root reviewed the complete Fable proposal and independent source review, then reproduced the candidate in an isolated Next production app using exact original/candidate component source and the actually published Commonwild/Motion snapshots. No database, hosted mutation or synthetic task approval was used.

- Existing publication UI checks: 25 tests PASS. Web typecheck, focused ESLint and the full web production build PASS.
- Exact-source compatibility matrix: 24 cases across both projects, original/candidate rendering, buffered/chunked delivery and 1440/390/320 widths. Every case returned 200, preserved task counts, exact selected requirements DOM/text/link values, keyboard expansion/focus and no horizontal overflow or browser/console/HTTP errors. This matrix did not reproduce the old defect; its required-positive-control gate correctly remained inconclusive with exit 1.
- Holding a native Flight row for 5–2,000 ms produced another 12 clean cases, also inconclusive because the original did not fail.
- The diagnostic matrix with DevTools enabled reproduced the same original wrapper/paragraph mismatch at a 100 ms row delay. All four paired candidate cases at 20/100/500/1,000 ms were clean, with complete saved task content and no console/HTTP errors. The eight-case gate passed. The delayed bytes came from the actual Next-rendered source fixture; task content was not changed. Debugger overhead changes timing, so this is a causal regression check, not an ordinary failure-rate estimate.
- Independent static subtree probes match for absent, empty and populated/mismatched-baseline inputs. All twelve month strings match the tested Node22 and Chromium140 runtimes. These checks do not establish behavior in every browser.

All failed and non-reproducing exploratory runs remain preserved. The smaller development Flight fixture also reproduced the same retry stack intermittently; its stricter per-attempt matrices remain failed when the original does not reproduce. No tolerance or error list was widened to obtain a pass.

The boundary removes the observed lazy-child shape inside the requirements wrapper. Other server-rendered ancestors and siblings still exist; actual post-deployment public roadmap checks remain required before closing the hosted defect. Hosted authenticated creation/gallery/helper acceptance and the broader product goal remain unfinished.

Durable evidence: `/home/codex/tanduna-unified-20260906/r26-hydration-1709/`, containing the author result, independent review, original/retry traces, exact-source fixtures and scripts, every probe result, screenshots, full web build log and emitted client-module evidence. The isolated candidate is `/tmp/tanduna-r25-hydration-candidate-1709`; its only tracked source change is the reviewed fourteen-line prefix.
