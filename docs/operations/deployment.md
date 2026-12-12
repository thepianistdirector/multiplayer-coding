# Deploy and rollback

tanduna.com is the Cloudflare Worker `tanduna`, built with OpenNext, with Neon Postgres behind Hyperdrive. Its configuration is `env.production` in `apps/web/wrangler.jsonc`. Merging does not deploy.

## Deploy

1. Check out the commit on `main` that you are shipping, with CI green. If it adds a migration, [apply it first](database-migrations.md).
2. Build with the production script. The security headers and public variables are fixed at build time.

   ```sh
   pnpm --filter @multiplayer/web cf:build:production
   ```

3. From `apps/web`, check the target. The dry run must name the Worker `tanduna`: a config without `env.production` silently deploys to `<name>-production`. The newest version in the list is your rollback target; write it down.

   ```sh
   OPEN_NEXT_DEPLOY=true npx wrangler deploy --dry-run --env production
   ```

   ```sh
   npx wrangler deployments list --name tanduna
   ```

4. Deploy.

   ```sh
   OPEN_NEXT_DEPLOY=true npx wrangler deploy --env production
   ```

5. Check that the version wrangler printed is now the newest in the list, that `https://tanduna.com/api/v1/health` answers 200, and walk the journey you changed.

`OPEN_NEXT_DEPLOY=true` lets wrangler deploy a build made on another machine.

## Published quest plans

Migration `0086_quest_plans.sql` is additive. Rehearse with the current application roles before production. Run migrations before the new Worker. The migration leaves `quest_plan_release.enabled` false and the plan table empty. No backfill is required. Compare the task count, existing publication data and public availability to the pre-release snapshot.

Keep writes paused until the exact Worker serves all traffic. Check `tools/list`, a signed `tanduna.projects.get` with `questPlan` set to `{}`, and a read-only preview through the connected client. Check that the preview leaves the version unchanged and rejects a stale version. A direct owner or admin should see `canPreview` true and `canSave` false. Verify the new state on a fresh read after an authorized promotion.

Only the database operator can change the switch. For a rollback, pause writes first and wait for in-flight saves to finish. In one transaction, lock and update the singleton, then check for saved plans.

```sql
BEGIN;
UPDATE public.quest_plan_release SET enabled=false WHERE singleton RETURNING enabled;
SELECT EXISTS (SELECT 1 FROM public.project_quest_plans) AS needs_compatible_readers;
COMMIT;
```

Expect one row from the update. Disabling writes preserves the current plan and prerequisite enforcement. When any plan has been saved, restore only a Worker that understands migration 0086 or fix forward. Retain the original publication records, plan rows and version sequence. Before the first save, the preceding Worker is compatible while writes remain disabled.

## Rollback

```sh
npx wrangler rollback <previous-version-id> --name tanduna
```

This restores code, not data. A migration that dropped or rewrote data needs a restore from the dump taken before it ran.
