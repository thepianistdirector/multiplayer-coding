# R27 production release — September 6, 2026

The reviewed UI, roadmap hydration projection, security corrections and editable profiles are merged into `main` and deployed to the existing Tanduna production project. Production verification passes the bounded checks below. This is not full v1 completion or authenticated hosted acceptance of every feature.

## Source and merge

- Private repository: [thepianistdirector/multiplayer-coding](https://github.com/thepianistdirector/multiplayer-coding).
- [PR #2](https://github.com/thepianistdirector/multiplayer-coding/pull/2) merged at19:55:25UTC. [PR #7](https://github.com/thepianistdirector/multiplayer-coding/pull/7) and [PR #8](https://github.com/thepianistdirector/multiplayer-coding/pull/8) were automatically marked merged through its ancestry.
- Reviewed head: `67bc13f276b52dacccbd476cec3a18793128b510`; resulting main: `4da08fde2b7203b2746d1c47c328142ebe2ad89c`.
- Merge parents: `6a1cc72011c80d887b44d131d3dd7474b16e87fe` and the reviewed head. Both trees equal `7ddfe89f540df403e892ef9b30da9dc547bdf750`.
- All16 checks passed. Both actual integration job logs independently report597 file tests passed/241 skipped and821 PostgreSQL tests passed/17 skipped. The24 RLS cases are included in the PostgreSQL count. Root inspected provider tool results and actual logs, then fetched main through Git.

The joint source also passes602 web tests, workspace typechecks/lint, formatting and production build. Independent reviews cover the complete integration, profile authorization/recovery, PostgreSQL overview parity, security fixes and the release tool correction. Earlier failed fixtures, formatter checks and hydration candidates remain in evidence; they were corrected before this release.

## Exact preparation and deployment

The final release maps420 committed source files and14 existing image assets into285 transfer files. The serialized files object is3,146,353 bytes. The locked offline install and flattened production build passed for runtime-equivalent candidate369d8c. Final67bc13f changes only excluded release tooling/documentation: every transfer file and all420 source mappings match the built candidate exactly. Post-build comparison confirms the materialized source and transfer inventory remain unchanged.

The release tool now explicitly accounts for six historical edge/Rust paths in its non-web inventory. Thirteen focused tests and independent real-Git probes pass; unrecognized paths still reject preparation. This web upload does not deploy the edge gateway or Rust runner.

- Existing Vercel project: `prj_SdcmqPGcg7xrMERrm0opwqEdjhwR`.
- Deployment: `dpl_68NYs4aHh4KcSAgbRRzwiYgv1z86`, READY at20:04:14.573UTC.
- Target: production; verified alias [tanduna.com](https://tanduna.com).
- Deployment URL: [R27 deployment](https://tanduna-h8kadnh2k-lucassanbarin-7854s-projects.vercel.app).

The dispatched payload records reviewed source67bc13f and merge4da08fd. Vercel does not return that custom metadata; provenance rests on the retained exact dispatch/payload and Git tree comparison, not an invented provider Git attestation. Vercel Git integration remains disconnected, so merging alone does not deploy.

## Database

Reviewed0046 profile details and0047 password recovery migrations were applied, in order, to existing Supabase project `yzqxepaddjbachpwqylj`. Each operator transaction checked its predecessor ledger entry and rejected duplicate application. Before production, an independent review and fresh local rehearsal covered ordered application, out-of-order/duplicate rejection and schema/grant readback.

Production readback confirms both ledger records, ENABLE/FORCE RLS, owner-only profile inserts/updates and the intended public profile reads. Recovery fences grant neither app_user nor app_service direct table access; both recovery/session functions retain restricted execution, SECURITY DEFINER and fixed search_path. Both function bodies match the reviewed0047 source byte for byte, including the prior account-transfer guard.

After application, counts remain14 projects,520 tasks,19 publications and520 task entries:284 PUBLISHED,212 SUBMITTED and24 LEGACY_UNREVIEWED. No project/task data was rewritten by these migrations. Organization migration0048 is separate local work and is not part of this release.

## Runtime verification and limits

- **36/36 production hydration cases pass:** Commonwild and Motion Foundry,1440/390/320px, no/early/normal interaction and two repetitions. Every case checks HTTP200, expected task count, overflow, errors and keyboard expansion when applicable. The preceding R26 run failed seven cases with React418. R27 has no page or console errors in this run.
- **63/63 public-surface checks pass:**18 home/discovery/start/pricing/how/profile cases,42 roadmap views,284 unique published task links,22 emitted static assets and the error aggregate. Public beta wording, pricing, absence of checkout, ARIA references, heading count and anonymous absence of profile Edit are checked where applicable. Root inspected narrow rendered evidence.
- **Local profile recovery:**14 final recovery, legacy-field and layout browser cases pass through real Next server actions and a fresh local PostgreSQL database. Earlier cases separately pass stale-conflict and lost-successful-response recovery; that initial run had nine passes and one public-navigation readiness failure. The final run corrects the readiness probe and verifies persistence, multiline fields, ordering, failed reload and retained draft. Independent backend and legacy-field probes also pass.
- **Local hydration causality:** paired streamed-response proofs reproduce the previous wrapper failure and keep the final candidate clean. The server projection excludes unused provider evidence; independent sentinels confirm it is absent from actual candidate Flight output.

The observed outer-plan hydration defect is closed within these tested paths and timings. Hosted authenticated profile/project/gallery writes and Codex/Claude helper login/write/readback remain NOT TESTED. The security source merged here includes edge/Rust corrections, but this Vercel deployment does not establish those runtimes' target acceptance. No universal accessibility, security or production-readiness claim follows from this release.

## Recovery and retained evidence

Prefer a reviewed forward fix. A web rollback does not revert database migrations or published tasks. Preserve recovery fences and the account-transfer/session security contract; the prior R26 web deployment is not a security-equivalent fallback. Do not reset or down-migrate production to fit old code.

Durable local evidence: `/home/codex/tanduna-unified-20260906/r27-integration-1920/`, including actual GitHub merge/log results, preparation/equivalence reports, migration operators/reviews/readbacks, exact Vercel dispatch/READY result and `production-browser/`. Current roadmap status remains in [STATE](../../../.planning/STATE.md); original failures and earlier releases remain historical evidence.
