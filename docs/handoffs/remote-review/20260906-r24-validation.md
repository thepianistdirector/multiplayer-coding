# R24 maintainer correction validation

Source candidate: inherited23cee784 plus correction UI and exact Fable two-component fix. This report precedes release commit assignment. Production is still R23;0040 and R24 not dispatched/applied.

## Implemented

Maintainers see required findings separately from advisory suggestions and technical failures; rejected plans can create an editable corrected copy, edit saved task instructions, preserve the original frozen review, and submit the new plan. Retry and full-reload recovery use the same operation identity without duplicate drafts. Submitted corrected plans now show original findings as history with no unavailable task-editor links. Fable authored the final two-component correction via restricted included Claude Max, explicit claude-fable-5-1/medium; actual main modelUsage matched. Session c6bc670b-ba42-4ca5-8d4f-5c42436761b5, no permission denials or paid fallback. Root reviewed/integrated exact diff, independently tested and viewed renderings.

## Automated pass

Node22.23.2, locked pnpm10 dependencies reused offline. Web typecheck and production build pass. Selected web suites39/39; file server28pass/3backend-specific skips; fresh PostgreSQL28pass/3backend-specific skips. Exact named files: task-publication-corrections, task-review-messages, task-supersession (server); task-publication-correction-form, task-publication-ui, task-wave-editor, task-review-messages, task-supersession-form (web). No broad unrelated suites ran.

Regression evidence: fully populated submitted/approved/closed-poll fixtures pass final source; against original UI all3 fail the intended absent-edit-link assertion. Earlier incomplete fixture and missing-dependency attempts failed before proper reproduction and are not credited as mutation evidence. Logs under20260906-r24-validation and original /tmp/tanduna-r24-history-regression-baseline.log.

## Runtime verified — local only

New database tanduna_r24_browser_050344 on local55439, separate from tests and production. Production Next build on3466. Eight browser groups pass: desktop1440/mobile390/320 keyboard copy→readback→task revision→reload→wave save→submit; pre-write failure/input/key retention; lost-after-write response/reload yields same saved draft; stale-review refusal retains title; prehydration input survives; no-JS invalid/valid native submit at320. Three supplemental widths confirm historical findings retain provenance without editor links after submission. No page errors or unexpected console errors; exactly2 intentionally injected failed-request console errors retained.

Root visually inspected1440creation,320submitted-history and checklist screenshots. agent-browser loaded checklist and exposed guide links/headings without page errors after using existing VPS browser libraries/fonts. Initial browser launches without correct per-command library path failed; they were environment errors and are not product passes.

## Independent review and limits

Independent source reviewer P2 closed after same-primary Fable correction and reproducible regression. Existing backend/supersession/migration reviews retained. Exact packaging, production migration, deployment READY/domain/source and live interaction proof remain required before release verification. Local synthetic reviews do not count as actual provider approvals. Human validation and full-product completion are not claimed.
