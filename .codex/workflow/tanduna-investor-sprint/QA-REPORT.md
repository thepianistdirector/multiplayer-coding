# Tanduna investor preview — QA

Date: 2026-09-04. Base: `main`, HEAD `d9299a946ec243cf2de1f1c2c103e05a2f72ab40`. The protected pre-existing Wave 2 tree remains unfinished. This report covers the investor presentation and local example, not production platform acceptance.

## Automated evidence

- `node --test pitch/demo-model.test.cjs`: **12 PASS**, including automatic dispatch, reconnect exactly once, invalidation/revocation, bounded integers, stage order, insufficient capacity, offline delivery refusal, deterministic immutable replay, and reset. Reproduced on the integrated files.
- Inline controller: `node --check` **PASS**. Engine syntax **PASS**.
- HTML references: **89 unique IDs**, no duplicates or missing anchor, label, ARIA, or controller targets. Independent reviewer reproduced the reference checks.
- `git diff --check`: **PASS**.
- Existing web tests: **30 PASS / 8 files**. The package command forwarded the requested file arguments after `--`, so the full web suite ran instead of only the three named files.
- Existing Next.js production build: **PASS** using an isolated copied file fixture and explicit local/mock environment configuration. A Next ESLint-plugin warning remains. This is build evidence, not production authentication or runner integration evidence.
- Two-file ZIP: contains only `index.html` and `demo-model.js`; archive integrity check passed.

## Browser evidence

CUA browser checks ran against the candidate at `127.0.0.1:8792` and the integrated landing at `127.0.0.1:8791`. Screenshots are in the task's tool outputs. Tested 1440×900 desktop, 390×844 mobile, and the app's default viewport; the temporary viewport override was reset.

- Desktop commitment → automatic dispatch → illustrative delivery → acceptance: **RUNTIME VERIFIED**; repeated on the integrated landing.
- Mobile queue → reconnect → automatic start → request changes: **RUNTIME VERIFIED**.
- Offline queued commitment → revoke → reconnect remains open with no commitment: **RUNTIME VERIFIED**.
- Task revision invalidates commitment and now clears old consent; attempting to recommit without fresh consent is rejected: **RUNTIME VERIFIED**.
- Missing consent leaves task open and focuses the checkbox: **RUNTIME VERIFIED**.
- 1,000-token allowance cannot deliver the 42,000-token example; no result appears: **RUNTIME VERIFIED**.
- Completed lifecycle has five done steps, zero active steps, and no `aria-current`: **RUNTIME VERIFIED**.
- Hosted offline scenario and its note agree: **RUNTIME VERIFIED**.
- Missing local engine shows the unavailable notice and hides the interactive shell: **RUNTIME VERIFIED** on a disposable copy with the engine deliberately absent.
- Keyboard: Tab reaches Skip to content; Enter follows its anchor; Space toggles consent; Tab and Enter submit the commitment; focus moves to the new stage heading: **RUNTIME VERIFIED**.
- No horizontal document overflow at tested widths. All inputs have labels. Final integrated happy path reported no console errors or warnings.
- Final page references only its local JavaScript file; remote fonts were removed. Full browser network tracing was not available through the evaluated page API; DOM/source resource inspection and local server behavior were used. No provider, account, payment, or hosted runner is contacted by the demo code.
- Representative color ratios: muted text 6.35:1 on background, 5.52:1 on surface, 4.89:1 on secondary surface; button text 10.12:1; error text 6.02:1 on surface. Full automated accessibility scanning, screen-reader testing, and cross-browser/device coverage: **NOT TESTED**.

## Independent review and disposition

Read-only Codex review of the complete frozen HTML/controller/engine found four issues. All were returned to Fable 5.1 XHigh and corrected: hosted credential overclaim (**HIGH**), remote font dependency/disclosure inconsistency (**MEDIUM**), hosted online wording (**LOW**), and completed-step semantics (**LOW**). Root additionally corrected retained consent after task revision/withdrawal through Fable. The final independent static recheck returned **NO FINDINGS**. Root reproduced each affected interaction in the browser.

Integration matched the reviewed candidate except for one final newline added by the patch application. No behavioral difference was introduced. The original landing remains preserved in the task's temporary baseline directory; pre-existing unrelated code was not rewritten.

## Limits

No real provider execution, production database, OAuth, RLS deployment, hosted VM, hard provider token meter, payment, GitHub write, or multi-tenant isolation is established by this preview. Pricing, commercial provider eligibility, and pilot adoption remain unvalidated. Deployment status is tracked in `.planning/STATE.md`.
