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

## Rollback

```sh
npx wrangler rollback <previous-version-id> --name tanduna
```

This restores code, not data. A migration that dropped or rewrote data needs a restore from the dump taken before it ran.
