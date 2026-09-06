# Independent R16 hydration R2 review

**NO FINDINGS for the bounded four-file R2 presentation change.** Suitable for root integration and reproduction; this is not deployment or release verification. R1 remains rejected and must not be substituted.

Reviewed frozen candidate `/tmp/tanduna-r16-hydration-r2-fix.patch` against `69bc253d50233ae7566f7bd802d91337d1fb0f84`, applied in independent disposable clone `/tmp/tanduna-r16-hydration-review-r2`. No candidate source edits were made by this reviewer. Final status contains exactly the two changed routes and two new presentation components, with `git diff --check` passing.

## Source review

- `apps/web/app/page.tsx` retains byte-identical selection, anonymous reads, loading, data projection and helper logic. A mechanical extraction comparison confirms the entire moved landing JSX plus `cx` and `CampaignCard` is byte-identical after the one `featured.state` → `featuredState` substitution.
- `apps/web/components/tanduna/LandingPresentation.tsx` establishes the synchronous client presentation entry. The loaded data and viewer are passed directly. There is no mounted-only rendering, null fallback, new Suspense wrapper, warning filtering or dependency change.
- `apps/web/app/projects/[projectSlug]/page.tsx` retains byte-identical follow/join action definitions and all server reads/selection through the viewer projection. Server action references are passed as references; actor lookup, authoritative write/persist and revalidation remain in their original server bodies.
- `apps/web/components/tanduna/PublicProjectPresentation.tsx` preserves the original membership, signed-in/signed-out join, published-plan and public follow branches. `membership !== null` is equivalent to the former nullable membership test; `viewer` tracks the same nullable user used by the former branches. Campaign data, repository projection, membership label and join hints match the former component props.
- Reviewed the component import/prop boundary: runtime server reads remain outside the client entry, server types are type-only imports, and the existing presentation DTOs consist of plain loaded values. Broader DTO serialization and additional browser JavaScript are costs of this approach; no new query authority is introduced. This is not a broad security audit.

## Independent evidence

**AUTOMATED PASS:** existing dependencies installed offline with the unchanged frozen lockfile; zero downloads/new versions. Node 22.23.2.

- `pnpm --filter @multiplayer/web exec vitest run tests/campaign-discovery.test.ts tests/landing-stage-links.test.ts -t 'campaign discovery helpers|landing stage project links'`: **14/14 PASS**. These ordinary helper/link tests are not evidence for the timing defect.
- `PERSISTENCE_MODE=file DATA_DIR=/tmp/tanduna-r16-hydration-r2-review-build-data AUTH_MODE=local ANALYTICS_MODE=disabled TANDUNA_TASK_REVIEW_MODE=disabled pnpm --filter @multiplayer/web build`: **PASS**, including compilation, lint/type checking, page generation and tracing. Existing Next ESLint-plugin configuration warning remains; no gate was bypassed. Log: `/tmp/tanduna-r16-hydration-r2-review-evidence/build.log`.
- `git diff --check`: **PASS**.

**RUNTIME VERIFIED on the provided local candidate production runtime only:** independent Playwright scripts performed GET-only checks against 3328 and the inspected GET-only proxy 3330. The proxy preserves HTML byte order and spaces existing Flight script chunks by 40ms. No fixture records or accounts were mutated.

- **48/48 stressed visits PASS**, alternating landing and Patchwork Studio: 16 visits each at 320, 1440 and 390px. Every landing visit changes the active campaign tab and checks its selected panel. Every campaign visit checks the published-task-plans link. Heading visibility and horizontal bounds checked throughout. **Zero page errors, zero console errors.** Script and detailed results: `/tmp/tanduna-r16-hydration-r2-review-evidence/check.cjs` and `report.json`.
- **Four JavaScript-disabled actual-visibility checks PASS**, landing and campaign at 1440 and 320px. Main and h1 have nonzero bounds; ancestor traversal finds no hidden attribute, display:none, hidden/collapsed visibility or zero opacity. Ordinary content links have nonzero bounds and no hidden ancestors; body visible text is present. All four full-page screenshots were visually inspected. Landing main is 1440×5743.89 and 320×8381.72; campaign main is 1280×2209.36 and 320×4018.69. This explicitly addresses the R1 invisible-server-content regression.
- **Keyboard/client-navigation PASS at 320px:** focused campaign tab → ArrowRight/Enter changes selection; focused real project link → Enter navigates to populated Commonwild campaign; saved proposal content appears; browser Back returns to visible landing. Zero page/console errors. `/tmp/tanduna-r16-hydration-r2-review-evidence/navigation.cjs`, `navigation.json`, and `commonwild-320.png`.
- Screenshots: `nojs-{1440,320}-{landing,project}.png` in the same evidence directory. The installed browser CLI was unavailable; the repository's existing Playwright was used with the documented local browser libraries. No new browser dependency was installed.

## Limits and disposition

The earlier independent baseline reproduction (React418 on visit 2) remains preserved in `/tmp/tanduna-hydration-review-evidence/baseline-reproduction.json` and the R1 independent review. This R2 pass did not rerun the rejected R1 or repeat baseline work. The exact global React/Next cause remains an inference; 48 clean stressed visits establish a useful bounded regression result, not a proof that every hydration fault is eliminated.

Follow/unfollow/join mutation runtime evidence remains **author-attributed**, at `/tmp/tanduna-r16-hydration-r2-actions.json`; this reviewer checked unchanged server implementations and references but intentionally performed no account/record writes. Root owns reproduction on its own fixture and exact integrated candidate. No full accessibility audit, workspace Treasury diagnosis, production browser verification or release verification was performed. The separate Members→Treasury report remains unresolved by this two-route patch.

The author's measured first-load JavaScript increase (landing 120→132kB, campaign 113→123kB) remains an explicit tradeoff, not a performance improvement. Independent build succeeds with the new client boundaries.

Safe next step: root integrates exactly these four paths, preserves independently accepted newer presentation changes, reproduces material behavior, and verifies the exact deployment under existing owner authorization. This report itself authorizes no commit, push, deployment, provider invocation or production mutation. No paid continuation, alternate model/provider, account change, quota refusal, delegation or broad security/Auth/RLS/runner suite occurred in this review.

## Evidence precision addendum from reviewer

Subsequent proxy inspection found the older3330 proxy omitted incoming RSC request headers. The earlier link/Back check therefore establishes ordinary browser navigation, not an independently distinguished Next client transition. Direct delayed-stream48 visits and visible JavaScript-disabled checks are unaffected. The separate workspace investigation uses a proxy preserving those headers. No stronger navigation claim is made.
