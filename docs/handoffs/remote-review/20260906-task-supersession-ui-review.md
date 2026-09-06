# Independent review — supersession UI R2

APPROVED: the single R1 P2 input-retention finding is resolved by the exact frozen one-file delta `/tmp/tanduna-task-supersession-ui-prehydration.patch`, applied over unchanged `/tmp/tanduna-task-supersession-ui.patch` in the existing isolated review clone. No remaining actionable finding in this bounded review. Root combined integration, PostgreSQL/runtime and release verification remain required.

## R2 source and independent verification

Complete delta inspected. Native radio and textarea inputs are now uncontrolled. A form ref captures the actual checked browser choice on hydration and before page replacement/reload; the selected DTO remains bounded. Submission uses actual browser FormData rather than replacing reason/selection with initially empty React state. Expected revision/model remains the existing hidden controlled snapshot, changed only by explicit task reload. Existing backend, action, validation, persistence, claim and publication authority are untouched.

Independent exact10 ordinary tests, production build, standalone web typecheck, whitespace check and reverse-apply check PASS. Commands: `pnpm --filter @multiplayer/web exec vitest run tests/task-supersession-form.test.ts -t 'ordinary planning task supersession form'`; `pnpm --filter @multiplayer/web build`; `pnpm --filter @multiplayer/web exec tsc --noEmit --incremental false`. Logs `/tmp/tanduna-task-supersession-ui-review-r2-{tests,build,tsc}.log`. Existing build warning retained.

Actual R2 production browser, own synthetic file fixture,320px, held initial static JavaScript requests:

- Early reason entered before hydration, then hydration and explicit radio selection: text retained.
- Both reason and native radio choice entered before hydration: both retained afterward.
- Each case pages to Older plans (choice preserved as hidden field), returns to Newest plans (same radio checked), explicitly reloads saved task, then saves. DOM reason remains exactly entered through every state update. Durable CANCELLED annotation records the same chosen publication and exact native multipart reason; original fields/model/revision ID/hash/creation time remain unchanged. Saved Markdown GET200 includes the preserved reason.
- Additional enhanced and JavaScript-disabled invalid2001-character submissions both retain full reason and radio selection; corrected valid submissions save the exact intended reason and plan.

Four grouped cases PASS, page/console errors[]. Evidence `/tmp/tanduna-task-supersession-ui-review-r2-evidence/browser-transport.{cjs,json,log}` and `native.{cjs,json,log}`. Actual early-choice-retained-320.png visually inspected, selection and multiline reason visible. Own copied/rebased synthetic seed `/tmp/tanduna-task-supersession-ui-review-r2-seed.mjs`; fixture `/tmp/tanduna-task-supersession-ui-review-r2-data`, IDs `/tmp/tanduna-task-supersession-ui-review-r2-fixture.json`. Only local fixtures were written; no provider contacted.

Harness attribution: initial R2 browser.cjs run passed retention/paging/reload/save but failed its final expectation because textarea DOM uses LF while native multipart serializes CRLF. Preserved original `browser.json`/`browser.log` exactly. Corrected script obtains expected reason from the browser's actual native `Response(FormData)` multipart serialization and requires exact equality to stored text and Markdown; it does not trim/normalize the stored result or hide product errors. Both cases then pass. The actual R1 text-loss evidence below remains preserved and was not reclassified.

## Historical R1 review — correction now verified above

# Independent review — frozen planning supersession UI

CHANGES REQUESTED: one reproduced P2 input-retention finding. No other actionable finding from this bounded source/runtime review. Do not integrate this R1 UI as approved until the narrow correction is independently rechecked.

Subject `/tmp/tanduna-task-supersession-ui.patch`, nine web paths at `df88266613a1c5d9bd53b485d077467806449431`. Own isolated clone `/tmp/tanduna-task-supersession-ui-review`, with separately approved14-path backend and frozen readiness helper applied only as support. Complete UI normal diff and author handoff reviewed; no author or primary source modifications.

## P2 — Reason entered before hydration is silently discarded

`apps/web/components/tanduna/TaskSupersessionForm.tsx:46` initializes reason to an empty controlled React state, while the visible textarea may already contain native input before hydration. The first interactive state update rerenders its stale empty value. Enhanced submission also overwrites actual FormData with that state at line175 (and overwrites the selected plan at line174), so DOM input must be preserved throughout the form, not merely on final submit.

Independently reproduced against the frozen production build at local port4432,320px:

1. Hold initial `/_next/static/**/*.js` requests while server HTML renders.
2. Type `Reason entered before hydration` in the visible reason textarea.
3. Release scripts and allow hydration. The text remains visible.
4. Select the explicitly listed published replacement plan.
5. The textarea becomes empty without a submission or warning.

Exact observation in `/tmp/tanduna-task-supersession-ui-review-evidence/browser.json`:

```
{"before":"Reason entered before hydration","afterHydration":"Reason entered before hydration","afterSelection":""}
```

Reproduction `/tmp/tanduna-task-supersession-ui-review-evidence/browser.cjs`, log `browser.log`, visually inspected screenshot `early-input-320.png`. Page errors []. This is actual user-input loss, not a harness timeout or speculative hydration claim. Sent to root and author `/root/ui_corrections` for correction. Requested behavior: preserve native prehydration reason and explicit selection through enhanced operations, without replacing actual entered values with stale initial React state; retain existing invalid/stale/uncertain recovery and off-page choice behavior. Reviewer did not author a fix.

## Other conclusions and evidence

- Explicit selection has no preselected latest/default plan. Existing same-project listPublishedTaskPlans getter uses ten rows/cursor; server projects only ID, frozen title, proposal ID and publishedAt. One page plus selected DTO is retained; picker is not new authorization. Mutation still checks actual published bound pass, approved option and original-task eligibility in the separately reviewed backend.
- Actual original revision ID/hash/status/model is carried from getScopedTask. Conflict/unknown results retain it; only explicit Reload saved task adopts new expected values. Original reason/selected metadata are retained in handler error results. Ordinary claim/status gates are unchanged; superseded notices/edit restrictions do not invent execution authority.
- Server action awaits backend mutation, saveApp and matching scoped status/annotation readback before success. Failed persistence or unknown outcomes do not return saved. Framework control exceptions propagate normally. Bound server actions preserve slug/task identity; client has type-only server imports.
- Superseded workspace/public/edit surfaces preserve original instructions and legacy-unreviewed information, link the frozen replacement poll, and say Superseded/Not completed. No old task is claimed reviewed/completed; no future runner revocation is asserted. Actual domain CANCELLED remains intact. Readiness helper changes badges only.
- New source preserves existing client presentation boundaries. No migration/provider/dependency/production changes belong to the nine-path UI patch.

Independent exact ordinary tests: `pnpm --filter @multiplayer/web exec vitest run tests/task-supersession-form.test.ts -t 'ordinary'` selected all10 tests in the sole ordinary planning task supersession form describe: PASS10. Production build and `pnpm --filter @multiplayer/web exec tsc --noEmit --incremental false`: PASS. Diff whitespace and frozen UI reverse-apply checks: PASS. Logs `/tmp/tanduna-task-supersession-ui-review-{tests,build,tsc}.log`. Existing Next ESLint-plugin warning retained. These automated checks did not cover the prehydration transition and do not override the finding.

Own native JavaScript-disabled browser at320px additionally PASS: explicitly selected plan plus2001-character reason submitted; validation response retains the full reason and checked selection. Corrected valid reason then submits successfully through the native server action, displays saved supersession and the original frozen replacement title/reason, and ordinary saved brief GET returns200. Evidence is in the same browser JSON, plus `native-saved-320.png`. Dynamic pagination/reload are JS-only, as explicitly documented by author; no broader JS-off claim. The browser used only a new synthetic local file fixture created with ordinary AppContract methods and a deterministic provider-shaped review adapter; no actual provider invocation. Seed source `/tmp/tanduna-task-supersession-ui-review/ui-review-fixture.ts`, local data `/tmp/tanduna-task-supersession-ui-review-fixture`; seed is not release source. Runtime log `/tmp/tanduna-task-supersession-ui-review-runtime.log`.

Author's13 grouped enhanced browser checks, Markdown checks and corresponding screenshots were read as attributed evidence, not reproduced wholesale here. Root owns fresh PG/combined integration/runtime and production migration/release gates. No broad security/Auth/RLS/runner suites, new dependencies, provider or production configuration/data access, source changes, commits, deployment or delegation occurred in this review.
