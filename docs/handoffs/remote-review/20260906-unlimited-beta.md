# Unlimited project beta — integration candidate

Lucas explicitly directed that everyone may create unlimited public and private projects for free during beta. The former private project cap rejected a fourth owned project, and the pricing page advertised one published campaign. This candidate removes those beta count gates, blocks beta checkout and aligns the existing pricing, creation and guide copy. The [decision record](../../product/2026-09-06-unlimited-beta.md) preserves campaign eligibility, private authorization and existing after-beta terms.

Based on main `47592046c90bd7f3b9c5629041f225da4f3ec41d`, including merged PR12's bounded frozen-plan backend reads. Those reads still have no UI consumer. The beta change is 16 backend/test paths plus 10 Fable-authored UI/test paths and related documentation. Exact source, original failures, complete patches and raw checks are retained at `/home/codex/tanduna-unified-20260906/r30-unlimited-beta-2327/`. The PR records the final source commit; deployment evidence will be recorded separately after the actual release.

## Behavior and boundaries

The trusted deployment function `getProjectPricingPhase()` and operator-owned SQL `project_pricing_phase()` both return `BETA`. Creation skips only the owned-active-project quota. Existing actor, organization, repository, visibility, replay and atomicity rules remain; runner, storage and other capacity grants are unchanged. No actor request or GUC chooses the phase.

Migration0049 retains the guarded creation function's signature, owner, execute grants, search path and row effects. Historical rows are untouched. The existing public beta grandfathering marker remains public-only; private/unlisted beta projects do not gain a forever-free promise. Future after-beta creation and pricing branches remain distinct. Ending beta requires an owner-approved coordinated source, SQL and copy release.

Default public pricing previews use zero fees, no upgrade requirement and `null` for unlimited included capacity. Explicit after-beta previews preserve the existing $25/month for three active published campaigns and $10 per additional campaign. A future quote cannot enable checkout: both configured live and mock adapters reject beta checkout before dispatch. No payment provider was contacted by validation.

Fable 5.1 Medium authored the UI through the existing restricted included-subscription route. The final revision replaces existing pricing/creation/docs copy and retains the existing onboarding status summaries. No navigation or status control was added. Private repositories do not become public crowdfunding campaigns.

## Verification

- Root complete server file run: **625 passed**. It preceded the final PostgreSQL-only concurrency test correction; file runtime source is unchanged by that correction.
- Root final complete PostgreSQL18/LLVM run: **853 passed, 21 skipped**, 96 files, 200.91 seconds. This includes the 24 RLS matrix tests.
- Root domain **38**, billing **39**, web **705** tests passed; workspace TypeScript and lint passed. Production web build passed.
- Independent backend/migration review passed all 16 paths after the stale quota test was corrected. Its checks include 39 billing, 17 file, 17 PostgreSQL and six additional boundary groups; separate correction verification passed 10 PostgreSQL tests. Counts describe separate runs and must not be summed as unique coverage.
- Actual local Next.js/actions/PostgreSQL browser verification: **15 passed**. One ordinary local account creates four private and four public repository-backed projects through the form, reloads exact persisted results, makes exactly eight creation POSTs and no checkout request, and preserves private isolation for anonymous/other viewers. Layout/keyboard checks pass at 1440, 390 and 320 pixels with no unexpected browser errors. The GitHub adapter and local identities are synthetic; this is not hosted OAuth acceptance.
- Local guide/start/docs checks: **14 passed**, including three widths and both machine-readable documentation routes. Root inspected the 320-pixel pricing, creation and guide-table screenshots.
- Native repository-first tests exceed both former count limits with 22 private and four public projects, exact replay/readback, unchanged entitlements and zero checkout calls. A paid-phase rejection retains its candidate; restoring beta allows the same candidate to succeed.
- Populated0048-to0049 tests preserve captured rows and guarded authority. The exact production wrapper was rehearsed on a fresh PostgreSQL18 database, including refusal of repeated application. A separate rollback-only SQL probe creates eight synthetic projects through the native service guard and checks owner/outsider/anonymous RLS, then confirms zero retained probe users/projects. It has been reviewed and rehearsed locally, not yet run on production.

The first integrated PostgreSQL run had **851 passed, 21 skipped and one failed** stale concurrency test. Its original one-success/one-quota-rejection assertions are retained under an explicit after-beta operator fixture with beta restoration in `finally`. A separate beta test now requires both concurrent private/unlisted creations to succeed. The final full run above passes. Initial author/reviewer fixture mistakes and the original failure log remain preserved; no timeout or acceptance threshold was relaxed.

## Release still required

At this checkpoint production remains R29/0048. The exact candidate must pass GitHub checks and merge before the reviewed0049 wrapper is applied and read back on the existing Supabase project. The prepared source package must then deploy to the existing Vercel project, reach READY and pass target checks. Actual hosted authenticated repository-first creation, real GitHub consent, user validation and full v1 remain unverified.

R29's PostgreSQL runtime uses the retained creation signature and can run with0049, but its old beta copy is superseded. A web rollback does not reverse SQL or restore policy consistency; prefer a reviewed forward fix. Do not flip production to after-beta as a test, backfill private forever markers, seed/reset production or publish launch posts from this task.
