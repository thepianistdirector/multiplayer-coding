# R30 unlimited free project beta release

R30 is deployed on tanduna.com. During beta, everyone may create unlimited public or private projects for free. Existing after-beta prices and the public-project grandfathering promise are unchanged. Authenticated hosted creation and full v1 remain unfinished.

## Candidate and review

[PR #13](https://github.com/thepianistdirector/multiplayer-coding/pull/13) contains source `483f4b41ff86d61fb267126a1a330f0b9045c26c`, tree `e3f8cb1bae8ebeb35be00091b78eb5b6ff4cf279`. Its 34 paths comprise 16 backend/test paths, 10 actual Fable 5.1 Medium UI/test paths, and eight documentation paths. Independent review checked the complete frozen subject and its final source binding. Existing status summaries are preserved; this release adds no navigation or status controls.

The beta phase is operator controlled. File and native PostgreSQL creation bypass project-count quotas only during beta while retaining actor, organization, repository, slug and visibility guards. Checkout is disabled before configuration or provider calls, including attempts to inject a future-phase quote. Only public projects created during beta retain the existing free-after-beta marker. No new private grandfathering or post-beta terms are introduced. PR #12's bounded published-plan reads are also in this release; the current UI does not yet consume them.

Root validation passed 625 file tests, 853 PostgreSQL 18 tests (including 24 RLS cases), 38 domain tests, 39 billing tests, 705 web tests, workspace types/lint, configured formatting and production build. The earlier full PostgreSQL run had one stale paid-quota fixture failure; its correction retains the paid race assertions under an explicit operator phase and adds the beta race. Original failures remain retained. Local browser evidence includes 15 flow checks and 14 copy checks. The candidate handoff records those fixtures and limits.

PR #13 merged at **2026-09-07 00:00:59 UTC** to `2e5669e6ea6c89a27e36642cd1e5e6879b4a7b2c`, parents `47592046c90bd7f3b9c5629041f225da4f3ec41d` and the reviewed source. Root fetched and verified the actual objects and tree. All 16 checks passed. Both actual integration logs, jobs 101579601781 and 101579753731, show 625 file PASS/249 skip, 853 PostgreSQL PASS/21 skip, and a separate 24-case RLS PASS. The separate run is repeated boundary coverage, not 24 additional unique tests. Fresh merge readback found zero open PRs.

## Migration and production database evidence

Reviewed migration `0049_beta_unlimited_projects.sql` was applied through the existing Supabase migration route. Actual phase and creation function definitions match the local rehearsal's PostgreSQL deparser output byte for byte. The existing creation signature, owner, security-definer configuration, search path and ACL are preserved. Production's pre-existing creation ACL includes postgres, anon, authenticated, service_role and app_service; do not substitute the narrower local fixture's grant description for this target evidence. The new no-argument phase function exposes the fixed BETA value and does not grant creation authority.

The original rollback-only production probe failed because the management connector cannot `SET ROLE app_service` (42501). An immediate ROLLBACK and readback found zero probe users and projects. No role grant or credential was changed to bypass that limitation. The original failure and cleanup are preserved.

A separately reviewed replacement probe exercised the native creation guard as the existing operator: eight public/private projects, exact beta markers, actor mismatch denial and the existing visibility predicate for owner, outsider and anonymous fixtures, followed by full rollback. It passed and retained zero probe users/projects. This proves those native guard and predicate cases; it is **not** actual production app_service/app_user execution, RLS enforcement or an authenticated browser/GitHub creation journey. Actual role boundaries passed locally and in CI. Hosted authenticated acceptance remains NOT TESTED.

Production counts before and after remain 14 projects, 520 tasks, 19 publications, 520 entries, zero organizations and zero organization memberships. The latest migration is 0049. No historical row was rewritten.

## Package and deployment

The existing preparation process maps 431 committed source files and 14 reviewed assets into 294 transfer files. Serialized `{files}` is 3,280,838 bytes. Materialization restores 131 workspace sources; locked offline installation and the packed production build pass. All mapped source, asset and transfer bytes match after building.

Vercel deployment `dpl_F5zeC2NwAv4MSs8B4wSzsDmHroFq` became READY at **2026-09-07 00:12:12.978 UTC**, with tanduna.com and no alias error. [R30 deployment](https://tanduna-othhsdtkr-lucassanbarin-7854s-projects.vercel.app). Fresh alias readback confirms that exact deployment. The retained dispatch names source and merge commits and includes the complete verified package. Provider metadata does not return the submitted custom source fields, so this is package/dispatch provenance, not a platform Git checkout attestation. The existing Git integration remains disconnected; merging alone did not deploy.

Read-only target checks passed:

- 18 roadmap hydration cases: two affected plans, 1440/390/320 widths, none/early/normal interaction timing; no overflow or page/console errors.
- 63 public-surface checks, including 42 roadmap views, 284 task links and 22 emitted assets; no page/console errors.
- Six anonymous organization settings/creation checks redirect to sign-in without exposing Save/Create controls.
- 14 beta-copy checks across start, guide, docs and both LLM text routes. Root inspected the 320px pricing capture; beta and after-beta terms remain readable.

The exact deployment error/fatal query for 00:12:12.978–00:14:32 UTC returned no entries. This is a bounded observation, not a guarantee for untested requests.

## Recovery and remaining work

Prefer a reviewed forward correction. R29 uses a compatible creation function signature but contains the superseded beta policy/copy, so reverting the application does not preserve this release's policy. Do not revert 0049, change private visibility or rewrite creation intents to fit old code. Preserve existing 0047 recovery fences and subsequent organization guards.

Durable raw evidence, original failures, independent review, SQL, exact package and production reports are under `/home/codex/tanduna-unified-20260906/r30-unlimited-beta-2327/`. The isolated release candidate remains available separately from the protected dirty primary. Hosted authenticated creation, T007 initiative lifecycle, T008 consumption, T156 decision authority, after-beta activation/accounting, owner acceptance and full v1 remain unfinished.
