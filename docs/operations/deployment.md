# Deployment and rollback

This runbook targets the existing Tanduna installation. It does not create a new Vercel project, database, domain or automatic deployment pipeline. Read the latest [.planning/STATE.md](../../.planning/STATE.md) entry for the current candidate, deployed release, outstanding checks and authority to proceed.

## Existing target and build layout

The September 7 R32 release is verified at [tanduna.com](https://tanduna.com); see its [release evidence](../handoffs/remote-review/20260907-r32-production-release.md). Later merged source is not proof of deployment. Confirm the actual target and latest STATE checkpoint immediately before each release.

| Setting                     | Existing value                                                              |
| --------------------------- | --------------------------------------------------------------------------- |
| Vercel project ID           | `prj_SdcmqPGcg7xrMERrm0opwqEdjhwR`                                          |
| Vercel organization/team ID | `team_YGxYnFNwpjrcWTt02Ol2Ay7K`                                             |
| Supabase project reference  | `yzqxepaddjbachpwqylj`                                                      |
| Vercel root directory       | `apps/web`                                                                  |
| Install command             | `node materialize-workspace.mjs && corepack pnpm install --frozen-lockfile` |
| Build command               | `corepack pnpm build`                                                       |
| Node.js                     | `22.x`                                                                      |
| Next.js output              | `.next`                                                                     |
| Git integration             | Disconnected; a branch push or `main` merge does not deploy                 |

The provider builds a **prepared workspace**: the deployment root contains `apps/web`, and the existing provider root-directory setting enters that app. This is not a raw monorepo upload and not an upload rooted directly at the flattened app. Do not change the provider's root/install/build settings to compensate for packaging the wrong directory.

Preserve the existing environment values through the authorized owner/provider configuration. Variable names and requirements must come from current config/runtime code and the exact feature being released. `DATABASE_MIGRATIONS_MODE=external` keeps hosted startup from applying SQL; the release operator applies reviewed migrations first. PostgreSQL app/service credentials, Supabase authentication and GitHub repository connection configuration are separate concerns. Do not invent new production requirements for R2, billing, runner gateway or hosted capacity just to deploy the web candidate; those capabilities need their own scope and evidence.

## Prepare an exact source candidate

1. Confirm the intended commit is preserved in the repository and review the complete diff. Use a clean checkout owned by this release task; preserve other working trees and their unfinished files.
2. Install Node 22 and the locked pnpm dependencies. Run the checks appropriate to the changed source, including the web production build, relevant server/adapter tests and typecheck/lint. Schema/authorization changes need fresh and populated-migration evidence plus affected PG boundaries. User-visible changes need actual rendered, keyboard and failure/recovery evidence. Use synthetic providers and dedicated databases locally.
3. Complete stable-source review and resolve material findings. Record the full source SHA, exact check commands/results and remaining limits. A changed candidate needs the affected evidence rerun.
4. Use the companion portable release packager from the source checkout:

```sh
node scripts/release/prepare.mjs --commit <full40sha> --out <new-absolute-directory>
```

Replace the placeholders with the full reviewed commit and a new absolute output directory. This is the agreed packager interface; if that script is absent in your checkout, obtain the reviewed commit containing the companion packager before proceeding. Do not substitute an older temporary packaging script.

The packager prepares `packed/apps/web/` plus a file-array/mapping/report outside `packed`. It reads committed source rather than overlaying uncommitted changes, and does not fetch, deploy, link a provider, migrate a database or read environment files. Inspect its report and mappings. Existing fixed campaign assets are materialized with integrity validation during the provider install; source preparation does not invent those assets or a successful build.

## Apply required SQL before the web release

The executable migration loader uses [`packages/db/migrations`](../../packages/db/migrations) in filename order and records filenames in `public._migrations`. Older prose naming `supabase/migrations` does not override this source. Do not use `db:reset`, the seed script or a destructive test harness on this target.

Compare the exact candidate's migrations with actual production schema/history. Through the authorized Supabase SQL interface or an approved database session, confirm the selected project reference, migration history and the affected objects. A read-only history check is:

```sql
SELECT id, applied_at FROM public._migrations ORDER BY id;
```

Supabase's own migration history and this application's `_migrations` table are distinct. Reconcile both with actual schema; do not blindly replay SQL merely because one ledger lacks a row. Review any bookkeeping needed alongside the exact migration rather than forging an “applied” record without schema verification.

Apply only the reviewed pending SQL in order, with the migration's intended transaction behavior and a recovery plan for any data change. Read back affected constraints, functions, policies, grants and representative preserved data as appropriate to the change. Keep hosted runtime migration mode external. If schema or data is incompatible, stop the web promotion and resolve it; a successful local reset is not production migration evidence. [Supabase migration guidance](https://supabase.com/docs/guides/deployment/database-migrations) provides provider context, while the repository loader defines this application's ordering/history.

## Deploy to the existing Vercel project

Use your own already authorized Vercel account/connector. Existing scoped owner authorization carries across the reviewed release steps; do not request it again unless the target, consequences or scope change. Check the installed CLI version/help and active identity if using the CLI. Never paste an access token, cookie or private configuration into commands recorded in the repository. The project/team IDs below are identifiers, not credentials.

For an explicitly approved production release, from the prepared output's **packed root**:

```sh
export VERCEL_PROJECT_ID=prj_SdcmqPGcg7xrMERrm0opwqEdjhwR
export VERCEL_ORG_ID=team_YGxYnFNwpjrcWTt02Ol2Ay7K
vercel deploy --cwd /absolute/release-output/packed --prod
```

Replace the path with the actual packager output. Do not deploy from `/absolute/release-output/packed/apps/web` or from the raw source checkout. Verify the selected existing project/team before confirming the deployment; do not create a replacement project if access or linkage fails. Vercel documents [project selection and `--cwd`](https://vercel.com/docs/cli/global-options) and [production deployment](https://vercel.com/docs/cli/deploy).

A preview can be deployed without `--prod` only when its environment/database isolation is understood and authorized. It is not automatically safe to reuse production database credentials for a preview. If a validated deployment is eligible for promotion with the intended production configuration, use the owner's selected promotion path; [Vercel promote](https://vercel.com/docs/cli/promote) changes production routing and is a release action.

## Verify the deployed result

Record the deployment ID/URL and provider metadata tying it to the prepared exact source. Wait for **READY** and inspect the build/install result. Confirm project/team, production target, `tanduna.com` aliases and absence of alias errors. READY alone is not release verification.

At the production alias, check the exact emitted JavaScript/CSS and image URLs, successful asset responses and changed-page behavior. Exercise the real user flow and its recovery path, including an authenticated write/readback only where explicitly authorized. Check relevant anonymous/private visibility behavior, browser console and failed network requests. A public HTTP 200 does not prove authentication, task acceptance, runner execution or provider permission. Test evidence from a different deployment does not accept this one.

Add a bounded release evidence record with source SHA, packaging/build references, deployment and alias readback, SQL applied/read back, actual checks, failures/untested surfaces and the confirmed rollback target. Link it from the current state after evidence; do not copy a worker report into a higher acceptance claim.

## Roll back the web without pretending to undo the database

For the R25 repository-first release, migration0043 preserves R24's legacy GitHub INSERT forms, but R24 cannot interpret new project_creation callbacks or PRIVATE repository connections. Once those new states exist, use an R25-compatible forward fix. An R24 rollback is eligible only before those states are admitted; never change repository visibility or creation intent to accommodate old code. See the [rollout compatibility evidence](../handoffs/remote-review/20260906-github-pr-integration.md#migration-overlap-compatibility).

Before deploying, retain the previous known-good deployment ID/URL and its schema compatibility. If the new web release fails:

1. Identify the last verified deployment compatible with the **current** database. Inspect its project and source evidence; do not select a similarly named deployment from another project.
2. Through the existing project dashboard's rollback control or the authorized CLI, roll back to that eligible deployment:

```sh
vercel rollback <previous-deployment-id-or-url> --scope team_YGxYnFNwpjrcWTt02Ol2Ay7K
```

3. Wait for completion and recheck the production alias, exact assets and affected real flow. Record both the failed release and actual rollback result.
4. Reconcile the source fix through a new feature branch/PR and repeat candidate preparation/review. Do not rewrite source history to make a failed release disappear.

[The rollback command](https://vercel.com/docs/cli/rollback) changes production deployment routing; available rollback targets depend on the account's existing plan. If a target is unavailable, use the existing owner's supported recovery path rather than silently upgrading or assuming a rollback succeeded.

**Web rollback does not revert SQL, restore deleted data or undo external effects.** A schema incompatibility may require a reviewed forward fix or an explicitly authorized database restore from a confirmed backup. Assess data loss and recovery separately before acting. Do not automatically run down migrations, reset production or seed fixtures as rollback.
