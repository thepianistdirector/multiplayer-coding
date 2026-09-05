# Independent QA2 repository picker review

REQUEST CHANGES — one reproduced P2 recovery race.

Stable subject `/tmp/tanduna-qa2-repository-review`, base17c6f5565c2df44345fba7f41830d0351f7283a6 + exact `/tmp/tanduna-qa2-repository.patch`. Only the reviewed two-file patch applied; no subject edits, root-primary writes, provider calls or production actions.

Finding: `apps/web/components/tanduna/GitHubRepositoryConnection.tsx` lines101–104 adopt a fresh initialConnection, but the already pending loadCandidates request at127–136 has only an unmount guard. Its older GET result can subsequently replace the fresh server prop, clear uncertainty, and present an obsolete absence as authoritative. Request ordering reproduced independently:
1. Initial saved-connection GET starts with captured null response; hold it.
2. Fresh authoritative server prop supplies fixture/newly-saved; verify its link appears.
3. Release the original GET with null; wait until Reload choices is enabled.
4. UI now says “No repository connected.” and no longer displays the newer connection; zero browser JavaScript errors.

This contradicts the patch's intended fresh-prop/readback recovery behavior. Invalidate/cancel older requests when initialConnection/project changes, and ignore obsolete completion/error/finally updates. A small request generation or equivalent effect cleanup is sufficient. Preserve current busy/expiry checks and avoid replaying a selection POST during recovery. Add the deferred-read ordering above to the browser regression and assert the fresh connection remains.

Independent artifact: `/tmp/tanduna-qa2-repository-race-review.cjs`, report `/tmp/tanduna-qa2-repository-review-evidence/report.json`, screenshot `/tmp/tanduna-qa2-repository-review-evidence/late-read.png`. Browser component bundle uses the exact frozen source with only Next router and fetch response fixtures; it is ordinary rendered state evidence, not actual GitHub/provider integration. Local harness stopped after run.

Focused test reproduction: Node22 + frozen offline install, then
```
corepack pnpm --filter @multiplayer/web exec vitest run tests/github-repository-connection.test.ts -t 'ordinary GitHub repository picker'
```
7PASS. Root supplied browser evidence was read: baseline recovery failure and three viewport corrections/fresh prop/onePOST/errors[]. That test supplies fresh props only after all requests settled, so it does not exercise the identified ordering.

Other reviewed behavior is coherent: missing/failed saved status does not masquerade as authoritative null; recovery reads without another POST; explicit null is accepted; select success still requires matching saved id/repositoryId; uncertain display distinguishes the last confirmed repository; candidate expiry is rechecked immediately on save and selection reset timer/cleanup remains unchanged. No other actionable findings in this bounded review. No broad Auth/RLS/security tests run.
