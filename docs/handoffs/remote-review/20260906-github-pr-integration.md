# GitHub PR and history integration

## Actual remote access and PR

The owner-requested diagnostic task `01a076e3-4945-7431-a67a-16a876bd7d57` used the existing GitHub connector and confirmed authenticated `thepianistdirector`, repository `thepianistdirector/multiplayer-coding` (1342795799), PRIVATE visibility and existing admin/push permission. No login, personal token or key transfer was used.

Lucas explicitly approved GitHub-specific **Allow all actions**. Plugin Management applied and read back that override, leaving the global low-risk default unchanged. The diagnostic CLI still required tool approval until its separate documented connector setting was set to `apps.connector_76869538009648d5b282a4bb21c3d157.default_tools_approval_mode="approve"` for that invocation only. Filesystem access stayed read-only; no blanket bypass flag or global config edit was used. Failed attempts and fresh empty-PR reads are retained.

[PR #1](https://github.com/thepianistdirector/multiplayer-coding/pull/1) was actually created at 2026-09-06T13:39:04Z, non-draft, from `codex/tanduna-r25-repository-first` at `909b4abe813f9bcbe4080e589b661657d0ef7c4c` into `main` at `9a9e4915acdff9d147b8ea28ec7354c50dd3a251`. Root checked the actual tool result and exact submitted body against `/tmp/tanduna-r25-pr-050344/body.md`. JSON events/readbacks are in `/tmp/tanduna-github-connector-probe-050344/scoped-pr-events.jsonl`.

## History reconciliation

GitHub reported `mergeable_state:dirty`. Root cloned the exact candidate into `/tmp/tanduna-r25-main-integration-050344` and attempted an ordinary noncommitting merge of main. It produced76 conflicts, largely add/add from independently preserved release histories, and automatically introduced a duplicate Home import. Primary66ef remains clean at909; original protected worktrees are untouched.

The decisive immutable-object comparison is main9a9e491 against feature ancestordf88266: all844 main paths are present; all package/script/workflow source bytes and modes match. The only app differences are Home import ordering and a test's formatting. Other differences are three planning files, updated MCP documentation and additional historical evidence. Independent review checked all24 main-only release commits and found no missing main-only artifact or behavior. df88266 is an ancestor of909.

On that evidence, root retained exact reviewed909 content for the76 conflict paths and corrected the duplicate automatic import. Root reproduced the complete844-path comparison and exact resolved-index tree equality. Merge commit `8fe856a3540de8c1d7d3648466e9e4bffc3ca602` retains both exact parents and the identical909 tree. Joining histories introduces no source change. Exact resolution inventory: `/tmp/tanduna-r25-main-resolution-050344.json`; root check: `/tmp/tanduna-main-history-root-check-050344.json`. Independent immutable-source report: `/tmp/tanduna-r25-merge-history-review-050344/`.

## CI setup failure and correction

GitHub run34035476267 failed all seven JavaScript jobs at `pnpm/action-setup@v4`; install, build and test steps were skipped. Both observed Rust runs passed. Root inspected actual logs from five representative jobs: each rejected duplicate versions, action `10` versus package manifest `pnpm@10.0.0`. This is a setup failure, not evidence that the test suites ran and failed.

The correction deletes only the seven `with: version:10` declarations in `.github/workflows/ci.yml`. The action uses the existing exact packageManager value. Independent review and root reproduction pass exact text and parsed-YAML equivalence checks: jobs, commands, Node22, frozen install, services, environments and all test/audit gates remain unchanged. Review: `/tmp/tanduna-ci-setup-review-050344/REVIEW.md`; root check: `/tmp/tanduna-ci-setup-root-check-050344.json`. Actual remote rerun remains required after pushing this correction. Raw logs, job step readbacks and diagnosis: `/tmp/tanduna-github-connector-probe-050344/ci-diagnostic-events.jsonl` and `CI-DIAGNOSTIC-RESULT.md`.

Main branch metadata reports `protected:false`. Detailed protection read was403; ruleset read reported that the private repository's current plan does not support that feature. No visibility, subscription or branch-protection setting was changed, and no protection claim is made.

## Current limits

This record accepts PR creation and the documented local reconciliation only. Actual CI rerun, reviewed main merge, default-branch transition, ordered0041/0043/0044/0045 migrations and R25 production deployment still require matching evidence. Production remains the verified R24 release. The prior exact909 package/build/browser acceptance remains in `20260906-git-workflow-validation.md`; a later commit must be packaged and compared explicitly before release. No live284 task update, hosted authenticated acceptance or full-v1 completion is claimed.

## Narrow release-preparation follow-up

The exactbb27391 preparation initially failed before output because the optional R24 delta check did not yet classify `.github/workflows/ci.yml`. The two-file follow-up adds only an exact-path nondeployment disposition and its README explanation. Root12focused tests pass; independent review and root comparison reproduce the entire accepted909 upload byte-for-byte:405sources,14assets,5transforms,271files,3,072,474-byte files object. Independent probes retain rejection of three adjacent workflow paths and two unknown runtime paths. Source selection, baseline-independent runtime inventory, asset materializer and all size limits remain unchanged. Evidence: `/tmp/tanduna-ci-packager-review-050344/REVIEW.md`, `/tmp/tanduna-ci-packager-root-tests-050344.log`, `/tmp/tanduna-release-bb27391-reviewed-ci-050344/`.

Actual GitHub reads afterbb27391 show both push/PR runs passing format,lint,audit,typecheck,unit,Rust and web-build; integration is still running. pnpm setup and locked installation now pass. GitHub reports mergeable:true. These partial results do not yet accept the final CI gate. The connector has no repository-default-branch update capability; changing that setting will need the owner's existing GitHub UI after the reviewed main merge, while contributors can explicitly clone `--branch main`. No token or subscription change is required.

## Integration teardown failure

The bb27391 push/PR runs passed580file tests and777PostgreSQL tests with17expected skips. The PostgreSQL step still exited1 because Vitest caught57P01errors during temporary-database teardown in `poll-resources.pg.test.ts` and `structured-polls.pg.test.ts`; RLS was consequently skipped. Root traced this to forced deletion while a pool's client socket was still completing shutdown. The locked pg-pool removes clients before its end callback finishes.

Both helpers now await their pool shutdown and use ordinary DROP DATABASE, without FORCE, so a lingering connection remains a failure rather than being killed and hidden. A finally block closes the administrative pool on teardown failure. All poll/migration assertions and error reporting remain unchanged. Root focused verification passes5PostgreSQL tests in a fresh task-specific database, with no unhandled errors; source formatter and diff checks pass. Actual final GitHub integration/RLS must rerun before merge. Evidence: `/tmp/tanduna-polls-ci-root-focused-050344.log`; independent review `/tmp/tanduna-poll-ci-review-050344/`.

The c3eed19 run reached the same777passing PostgreSQL assertions but exposed the identical teardown race in the remaining `named-waves-upgrade.pg.test.ts` and `proposal-decision.pg.test.ts` helpers. A complete server-test search found these were the last two forced database drops. They now use the same ordinary-drop/admin-finally correction. All four affected files pass together:9tests, no unhandled errors, with existing assertions preserved. Root log: `/tmp/tanduna-four-upgrades-ci-root-focused-050344.log`; independent review: `/tmp/tanduna-four-upgrades-ci-review-050344/`. Final remote acceptance remains pending its new run.

## Migration overlap compatibility

Before applying pending0043, a populated0040 upgrade exposed two R24 write incompatibilities: its connection-state INSERT omits the new required purpose, and its public-candidate INSERT omits visibility. The pending migration now derives only omitted purpose from project presence through a row-only SECURITY INVOKER trigger, and defaults omitted candidate visibility to PUBLIC. Explicit R25 intent/visibility and all consistency checks remain authoritative. Candidate schema metadata matches that default. No production migration history was rewritten.

Root reproduced10fresh PostgreSQL upgrade tests, including exact legacy INSERT column lists, preserved existing rows/privileges, explicit PRIVATE/project_creation values, invalid-input transaction rollback and denied direct actor access. Original0043 and a missing-default mutation fail the representative regression. Server typecheck passes. Root evidence: `/tmp/tanduna-r25-rollout-root-pg-050344.log` and `/tmp/tanduna-r25-rollout-root-type-050344.log`; stable independent review: `/tmp/tanduna-r25-rollout-review-050344/`.

This accepts SQL overlap compatibility only. R24 cannot correctly consume new project_creation callbacks or render PRIVATE connections. After those R25 states are admitted, recovery must use an R25-compatible forward fix; an R24 rollback is limited to before those new states exist. Never relabel private repositories or rewrite creation intent to fit an old release. Actual final CI, migration readback and deployed candidate verification remain required.
