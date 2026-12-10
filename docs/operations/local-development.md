# Local development

Needs Node 22 and the pnpm version in `package.json`. No credentials.

```sh
pnpm install --frozen-lockfile
```

## Run with the file fixture

```sh
export APP_ENV=development PERSISTENCE_MODE=file AUTH_MODE=local
export NEXT_PUBLIC_APP_URL=http://localhost:3000
export AUTH_GITHUB_MODE=mock AUTH_EMAIL_MODE=mock GITHUB_MODE=mock
export GITHUB_CONNECTION_MODE=disabled BILLING_MODE=mock STORAGE_MODE=local
export ANALYTICS_MODE=disabled
export DATA_DIR="$PWD/.data"
pnpm seed
pnpm --filter @multiplayer/web dev
```

Open <http://localhost:3000> and sign in as `alice@local.test` (contributor) or `bob@local.test` (maintainer), password `password123`. These accounts exist only in the fixture.

`pnpm seed:oss` instead of `pnpm seed` also adds 20 open-source projects and their quests.

`DATA_DIR` must be absolute, because the seed script and the web app run from different folders. Seeding replaces `.data/app.json`.

## Postgres

Start a local Postgres in Docker (container `multiplayer-pg`, port 54322):

```sh
pnpm dev:services
```

Run the app on it:

```sh
export DATABASE_URL=postgres://postgres:postgres@127.0.0.1:54322/multiplayer
export PERSISTENCE_MODE=postgres DATABASE_MIGRATIONS_MODE=apply
pnpm seed
pnpm --filter @multiplayer/web dev
```

Run the server tests on it. The harness creates the database and truncates its tables, so never point it at data you care about:

```sh
TEST_PG=1 TEST_PG_URL=postgres://postgres:postgres@127.0.0.1:54322/tanduna_test \
  pnpm --filter @multiplayer/server exec vitest run --fileParallelism=false
```

`pnpm db:reset` drops the whole `public` schema of whatever `DATABASE_URL` points at.

## Browser tests

The Playwright tests are in `apps/web/e2e`. Install the browser once:

```sh
pnpm --filter @multiplayer/web exec playwright install chromium
```

Then build the web app, seed a fixture and run `pnpm test:e2e`. Set `PLAYWRIGHT_BASE_URL` to test a server that is already running.
