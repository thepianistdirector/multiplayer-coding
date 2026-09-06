# Independent overview rendering review

Final disposition: **APPROVED for bounded R2 source integration and independently verified locale behavior.** R1 was rejected for an actual deterministic hydration regression; the frozen R2 corrects it. No remaining source blocker found. Root owns the separate combined streaming and release gates; no universal hydration or production claim. R1 findings/evidence are retained below as history.

## Frozen scope and isolation

Reviewed `/tmp/tanduna-overview-rendering.patch`, base `a0d16da3f6f50309e2d42e7718697b6d4314d05c`, in own isolated `/tmp/tanduna-overview-review`. The separately approved two-path `/tmp/tanduna-r18-project-navigation-fix.patch` was applied only as test context. Overview patch changes server `apps/web/app/p/[projectSlug]/page.tsx`, adds `apps/web/components/tanduna/ProjectOverviewPresentation.tsx`, and adds `apps/web/tests/project-overview-presentation.test.ts`. No reviewer source authorship, primary edits, production/provider actions, new dependencies, or broad suites.

## R1 finding P2, resolved in R2: browser locale changes People order during hydration

`ProjectOverviewPresentation.tsx:319` invokes `ProjectPeople` under its new client boundary. Existing `ProjectNav.tsx:250-253` sorts equal-role members using `displayName.localeCompare` without a locale. That helper previously executed on the server for the overview. With server en-US and browser sv-SE, equal-role names Åsa and Zed render in opposite orders. This is a new deterministic text hydration error, separate from the inherited streamed HTML cursor mismatch.

Independent actual production-runtime probe: `/tmp/tanduna-overview-review-evidence/locale.cjs`; raw report `/tmp/tanduna-overview-review-evidence/locale.json`; six screenshots alongside. Same owned synthetic fixture `/tmp/tanduna-overview-review-data/app.json`, copied from the existing ordinary fixture and changing only two local display names and roles to create an equal-role Åsa/Zed pair. Both runtimes used this same fixture. Nav-only baseline `/tmp/tanduna-project-navigation-review` at port4398; overview+Nav candidate `/tmp/tanduna-overview-review` at port4396. Direct GET `/p/commonwild`, no streaming proxy or debugger, viewport1280x900.

- Baseline sv-SE JS disabled, en-US JS enabled, and sv-SE JS enabled: HTTP200, People order Bob Maintainer/Åsa/Zed, errors[].
- Candidate sv-SE JS disabled and en-US JS enabled: HTTP200, same order, errors[].
- Candidate sv-SE JS enabled: HTTP200, order Bob Maintainer/Zed/Åsa; actual pageerror `Minified React error #418` with `args[]=text`, stack preserved in JSON.

Required correction: preserve server-resolved member ordering when the overview consumes `ProjectPeople`; avoid browser collation. Root authorized a minimal optional presorted input on that existing helper (default old behavior) plus the original role/name sort in the server overview. This expands the necessary scope to one narrow hunk in ProjectNav, without changing sidebar/tabs/grouping behavior. R2 must repeat the actual locale probe and retain R1 evidence.

## Full diff and data flow

No other source blocker found. Original server reads and viewer/project arguments remain: current actor/app, project home, tasks, proposals, pulls, releases, Build Slots, workspace, repository connection. Existing read failure handling remains. Task/proposal/run filters and limits, run title fallback, totals, readiness, membership, public visibility, repository capability, query-string status and UTC vote label are resolved on the server. The transitive People sort exception is the finding above.

The server passes selected plain project/member/channel fields, task summaries already consumed by the prior task list, prepared proposal/run rows and counts, membership role and signed-in boolean. No raw actor, app contract, arbitrary function or server query crosses the new boundary. GitHub `publicRepositoryConnection` sanitization and `GITHUB_CONNECTION_MODE` remain on the server. Existing repository widget/action behavior and links are preserved. No readiness or authority decision was moved to client data.

Mechanical comparison found the original server function head through membership preserved byte-for-byte. The copied next-step/host JSX is byte-identical after the explicit DTO substitutions (membership role/signed-in boolean, prepared readiness/proposal vote labels, projected run titles and counts, connection and environment props, and server-applied task limit). Route targets, content strings, forms and copied display markup are preserved. This mechanical parity did not imply parity of transitive helper execution, which the locale test falsified.

## Verification and limits

Independent AUTOMATED PASS: `pnpm --filter @multiplayer/web exec vitest run tests/project-overview-presentation.test.ts -t 'ordinary project overview presentation boundary'` — 3 passed. Independent production web build passed, including lint/typecheck/page collection/tracing; log `/tmp/tanduna-overview-review-build.log`. Existing Next ESLint plugin warning retained. Frozen offline dependency install only, no version changes. Tests do not cover the locale hydration property.

Author evidence, attribution retained: `/tmp/tanduna-overview-nav-baseline-evidence/report.json` reproduces overview React418 on Nav-only baseline visit16. `/tmp/tanduna-overview-nav-combined-evidence/report.json` records 75 candidate document visits plus3 Overview→Members→Back journeys, errors[]/consoleErrors[] under the corrected byte-preserving streaming proxy. Author SSR equivalence `/tmp/tanduna-overview-nav-ssr-equivalence.json` is positive for its fixture. First standalone overview candidate inherited the separately captured Nav sidebar failure; that failed artifact is retained. These are bounded author observations, not independent proof or a universal fix.

Build tradeoff reported by author: overview first-load JS113kB→120kB and route2.98kB→7.44kB. No new dependency. This review makes no production, release or universal hydration claim. Root owns integration and representative combined-runtime reproduction. R1 was not approved because of the locale regression.

## Frozen R2 correction and independent verification

Reviewed `/tmp/tanduna-overview-rendering-r2.patch` and applied `/tmp/tanduna-overview-rendering-r2-delta.patch` in the same isolated clone after stopping its R1 runtime. Full R2 reverse-apply check and diff whitespace check pass. R2 is four overview paths: the original three plus the minimal ProjectNav hunk explicitly authorized by root. ProjectPeople adds optional `presorted = false`; with this input true it uses the supplied order and does not call browser collation. Existing callers retain the original default sort. The server overview copies members, applies exactly the original roleRank/name.localeCompare comparator, and then maps selected DTO fields. The client overview supplies `presorted`. No mutation of the loaded array; original slice8/count/remaining/host markup are unchanged. Sidebar, Tabs and navigation grouping are byte-unchanged. No additional authority, server-read, GitHub environment or serialized actor changes.

Independent AUTOMATED PASS: same exact ordinary Vitest command now passes4 tests, including a meaningful regression case that replaces browser-side localeCompare with Swedish collation while asserting original server order and unchanged default behavior for another ProjectPeople caller. Independent production build passes: `/tmp/tanduna-overview-review-r2-build.log`.

Independent RUNTIME VERIFIED for the introduced locale regression: `/tmp/tanduna-overview-review-evidence/locale-r2.cjs` repeats the identical six baseline/candidate cases, fixture, route, viewport and locale settings used for R1. `/tmp/tanduna-overview-review-evidence/locale-r2.json` records all6 HTTP200, exact Bob Maintainer/Åsa/Zed order, errors[]. In particular, sv-SE still resolves native collation as Zed/Åsa while candidate hydration preserves the server order without React418. The script asserts status, order and zero errors after writing evidence. Screenshots use separate r2-* paths; original R1 JSON and screenshots remain untouched. The candidate sv-SE JavaScript-disabled screenshot was independently viewed and confirms actual visible overview content and member names, not merely hidden DOM existence.

This closes the P2 for the exact frozen R2 and representative differing-locale case. The independently reproduced historical streamed overview failure and author R1 combined-stream successes remain separate evidence. R2 changes rendering order handling only; it still requires root's final combined candidate streaming/navigation reproduction and any external target verification before release claims. The review does not authorize provider changes, production writes, commit/push/deploy or further scope.
