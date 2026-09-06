# R25 production evidence — September 6, 2026

**RUNTIME VERIFIED on the public production surfaces described below.** Authenticated hosted creation, gallery writes and Codex/Claude helper login/write/readback remain NOT TESTED. This release does not complete the inherited product objective or implement the 284 planned tasks.

## Source and GitHub

[PR #1](https://github.com/thepianistdirector/multiplayer-coding/pull/1) merged at14:49:15UTC. Main is `1f7003a56b9ca2b0773ff45cdd3df4721873013e`, with parents9a9e491 and reviewed candidate `e0d0615a1cd4d46b933c948fd432a54904dae208`. Root independently fetched main and verified its tree exactly equals the candidate. Both histories remain; no branch was deleted and no auto-merge setting was enabled.

All16checks passed in GitHub runs34039844212 and34039838920: format, lint, audit, typecheck, unit, Rust, web build and integration in both runs. Actual logs in each show580file tests passed/224skipped,787PostgreSQL tests passed/17skipped, and24RLS tests passed. Root inspected actual connector events and reproduced the exact head/check/count assertions. Prior setup and teardown failures remain documented in [GitHub integration evidence](20260906-github-pr-integration.md).

The repository remains private. README, CONTRIBUTING and operations guides now document independent clones, feature branches, PRs to main, local setup, exact deployment preparation and recovery. The repository default branch still needs its owner setting changed from `codex/tanduna-remote-20260905` to `main`; the connected GitHub tool catalog has no default-branch update operation. Existing collaborators can clone explicitly with `--branch main`. No token, subscription or visibility change is needed.

## Exact package and database

Prepared `/tmp/tanduna-release-e0d0615-050344`:405committed sources,14assets,five configuration transforms,271transfer files. The complete production request is3,072,955bytes. Root and independent review verified the mapping and post-build files; only the candidate visibility default changes deployed runtime bytes from c3. Offline locked install and production build passed. Provider metadata did not retain sourceCommit; provenance is the exact root dispatch and accepted package, not an invented provider field.

Applied the reviewed pending0041,0043,0044,0045 SQL in order through the existing Supabase project, each with its real application filename recorded in `_migrations`. Readback verifies all four, nine affected function definitions/authority metadata, the candidate PUBLIC default, and forced RLS on media/publication tables. Existing app_user/app_service grants remain unchanged. Counts stayed14projects,356tasks,five publications; media and existing planning metadata were empty before task application. No reset, fixture seed or historical publication rewrite occurred.

Exact database and deployment evidence is `/tmp/tanduna-r25-production-release-e0d0615-050344/`. This release record precedes the separate actual task-contract application; do not infer those writes from migrations or local rehearsal.

## Actual production result

Deployment `dpl_AafZf9G5CaDLEjgruf82bEpfPXtP` became READY at14:53:32UTC in existing project `prj_SdcmqPGcg7xrMERrm0opwqEdjhwR`, team `team_YGxYnFNwpjrcWTt02Ol2Ay7K`. Readback confirms production target, `tanduna.com` and existing aliases with no alias error. Build logs show successful materialization/build/output deployment.

Root checked15route/layout combinations at1440/390/320, plus the live documentation listing all27MCP tools:16checks total. Keyboard guide navigation, signed-out protected-route behavior, no horizontal overflow,19actual emitted Next assets and14exact PNG responses passed. Page and console errors were empty. A separate scroll/decode check loaded all14Explore images; root inspected the rendered result. Evidence: `/tmp/tanduna-r25-public-verified-050344/`, the public verification logs and `/tmp/tanduna-r25-agent-browser-050344.txt`.

The existing review-service wrapper now imports exact R25 source from `/home/codex/tanduna-work/task-review-service-r25-e0d0615-050344`. Its only change is that import path. Astra Low/default, public-entry scope, batch1,300000ms timeout, cursor and timer remain unchanged. Independent review checked138source/config files. The actual14:56run exited0, processed0 and returned no outcomes; this confirms service operation, not a new textual-review pass.

## Recovery and remaining limits

Previous R24 deployment is `dpl_AVg2AGM19xhQ3sKxxSUnQRzMrLGY`. Pending0043 was corrected before application to preserve its legacy SQL writes. R24 cannot interpret new project_creation callbacks or PRIVATE connections; once those R25 states exist, use an R25-compatible forward fix. Do not relabel visibility or rewrite intent to fit an old build. Web rollback never reverses SQL or task changes.

The 284-task draft operator passed full local rehearsal and its final saved-state binding review. Actual production application, actual source observations, real textual reviews, maintainer poll decisions and public readbacks remain separate next-stage evidence. Hosted authenticated interaction and full v1 acceptance remain unproven. The owner’s autonomous window still ends17:03:44UTC.
