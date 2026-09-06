# Independent QA2 presentation correction review

APPROVE frozen `/tmp/tanduna-qa2-presentation.patch` against `17c6f5565c2df44345fba7f41830d0351f7283a6`. Seven paths reviewed in isolated `/tmp/tanduna-qa2-presentation-review-source`; no subject/source amendments.

Source conclusions:
- Both campaign CTAs reuse existing capacitySlider to distinguish usable token estimates from null/zero estimates. Existing preview calculations are unchanged. The frozen test fixture includes `status: 'ACTIVE'` as requested.
- Native estimate/recommendation summary controls get44px minimum height plus clickable padding. Normal native disclosure and keyboard behavior remain.
- Poll page passes actual LEGACY_EQUAL mode explicitly. Only the nonmember open-poll explanation/action changes for legacy mode; snapshot polls retain frozen-roster wording. No membership or voting rule changed.
- Internal poll-analysis document now describes selective transfer plus separate save and distinguishes implemented UI from disabled/unverified provider generation. No new provider success claim or runtime configuration change.

Independent checks:

1. Offline locked dependency installation and `git diff --check`:PASS.
2. `pnpm --filter @multiplayer/web exec vitest run tests/campaign-discovery.test.ts -t 'campaign contribution actions'`:1 PASS,11 intentionally unselected. Fixture covers null, zero and positive estimates, both CTAs.
3. `pnpm --filter @multiplayer/web exec vitest run tests/task-voting-presentation.test.ts -t 'task and voting presentation'`:4 PASS. Total5 selected tests, not4.
4. `PERSISTENCE_MODE=file DATA_DIR=/tmp/tanduna-qa2-presentation-review-data TANDUNA_TASK_REVIEW_MODE=disabled pnpm --filter @multiplayer/web build`:PASS, including TypeScript validation. Log `/tmp/tanduna-qa2-presentation-review-build.log`.
5. Own actual production-build runtime3351 with disposable file fixture containing three public campaigns: null, zero, positive estimates. Anonymous Chromium at1440/390/320:9 HTTP200 campaign visits; both CTA labels correct; keyboard CTA anchor reaches capacity; positive case has slider, null/zero cases do not.
6. In all9 cases the disclosure target measured44 or60px. Pointer activation three pixels above its lower edge opened it; Enter closed and Space reopened. No document overflow; final errors[]. Visually inspected390-null and320-positive screenshots.

Evidence `/tmp/tanduna-qa2-presentation-review-evidence/browser-report.json`, `browser.cjs`, `seed.mjs`, nine viewport screenshots. Initial harness attempt saw404 because concurrent build initialization overwrote the disposable seed with default fixtures. Stopped own runtime, seeded again after build, restarted, and full9-case run passed. This was fixture ordering, with no source correction and no claimed product404 fix.

Limits: legacy mode has source/static-render evidence here, not an independently completed join/ballot mutation. No authenticated/production browser mutation, real provider, client login, migration, broad suite or primary write. Anonymous local clean checks do not resolve the separate live R16 intermittent React418 investigation. This approves the bounded presentation patch, not a production release claim.
