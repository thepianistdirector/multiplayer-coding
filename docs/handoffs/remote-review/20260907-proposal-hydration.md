# Proposal hydration correction

Candidate runtime: `2428f58cb4b6513d16fd238155bec9221bb203e8`, based on main `7b8e306ec2f0646ae7411e1dbe9ecfeec5fa2a23`. Actual Claude Fable 5.1 Medium authored the five presentation paths; root integrated and verified them in an isolated checkout. This handoff records preparation evidence, not a production release claim.

Fresh mobile loads of published and voting proposals intermittently raised React418. Two production debugger captures locate the expected proposal `main` at its first title `header` while the document is loading. Server and recovered main text/structure match. The precise React scheduling cause is not established.

`ProposalDetailView` now renders the complete synchronous proposal presentation from explicit server-built display data. The accepted workspace layout, wording, body, ballot, maintainer controls, frozen plan and anchors are preserved. Scoped reads, capability/standing gates and all four server actions remain server-owned; the inline action block and hidden input tags match the baseline. The existing task-plan display projection excludes internal review/provider records. Roster ordering and frozen-time text are computed on the server so browser language cannot reorder the hydrated roster.

## Verified locally

- All849 existing web tests, web typecheck, lint, effective repository format check and production build pass.
- Two maintained boundary regression tests bring the focused orientation/decision run to20passing checks. They reject whole-record exposure and client-side locale/date calculations; representative faulty projections and the original client sorting path fail them.
- Independent immutable-source review reports no findings;23 focused differential/privacy/roster checks pass. Complete rendered HTML matches the baseline across five representative proposal states and legacy/missing-member cases.
- Identical-data paced browser replay: baseline2fail/2pass with React418; candidate4pass. Root's additional four-case comparison passes on both versions. This is finite evidence against an intermittent failure, not a universal timing claim.
- Eight browser locale cases (four languages, with/without JavaScript) preserve the complete main text, frozen time and roster order. The old comparator changes tied-name order in Turkish and Swedish browsers.
- The native75-case role/content run passes73cases; two task-pagination event gates retain canceled RSC200 responses after correct content. A focused two-case diagnostic passes with original assertions and a valid-content observation before Back. Original events remain retained; no zero-cancellation claim.
- Prepared deployment package:461 exact mapped sources,14 verified assets,250 transfer files. Materialization, frozen offline install and packed production build pass. Root verifies every mapped source and transfer file byte-for-byte after build.

Native ballot/decision/open/claim mutation acceptance, current PR checks and corrected production verification are still pending at this preparation checkpoint. No schema, provider settings, email/Feedback activation or production mutation is part of this code change.

## Evidence and reproduction

Root evidence: `/tmp/tanduna-proposal-hydration-root-evidence-1322/`. Independent source review: `/tmp/tanduna-proposal-hydration-review-1325/REPORT.md`. Hydration localization/replay: `/tmp/tanduna-hydration-source-review-1314/REPORT.md`. Fresh native fixture: `/tmp/tanduna-proposal-hydration-qa-1322/`. Preserve original failed attempts and private fixture sessions separately; never upload sessions or local data.

From the committed source with locked Node22/pnpm10 dependencies, run `pnpm --filter @multiplayer/web test`, `typecheck`, `lint`, and `build`; run root `pnpm format:check`. Release preparation uses `node scripts/release/prepare.mjs --commit <full-commit> --out <new-directory>`. Deployment still requires matching current-head checks and exact package/target verification under the existing release workflow.
