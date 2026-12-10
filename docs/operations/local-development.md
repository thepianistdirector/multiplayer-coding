# Local development

Needs Node 22 and the pnpm version in `package.json`. No credentials.

```sh
pnpm install --frozen-lockfile
```

## Run the app

The app stores everything in PostgreSQL. Start a local one in Docker (container `multiplayer-pg`, port 54322):

```sh
pnpm dev:services
```

```sh
export APP_ENV=development AUTH_MODE=local DATABASE_MIGRATIONS_MODE=apply
export DATABASE_URL=postgres://postgres:postgres@127.0.0.1:54322/multiplayer
export NEXT_PUBLIC_APP_URL=http://localhost:3000
export AUTH_GITHUB_MODE=mock AUTH_EMAIL_MODE=mock GITHUB_MODE=mock
export GITHUB_CONNECTION_MODE=disabled STORAGE_MODE=local
export ANALYTICS_MODE=disabled
```

On a new database, load the demo data once (running it again fails, because the accounts already exist):

```sh
pnpm seed
```

Then start the app:

```sh
pnpm --filter @multiplayer/web dev
```

Open <http://localhost:3000> and sign in as `alice@local.test` (contributor) or `bob@local.test` (maintainer), password `password123`. These accounts exist only in the demo data.

## Tests

The server tests create their database and truncate its tables, so never point them at data you care about:

```sh
TEST_PG_URL=postgres://postgres:postgres@127.0.0.1:54322/tanduna_test pnpm test:integration
```

`pnpm db:reset` drops the whole `public` schema of whatever `DATABASE_URL` points at.

## Browser tests

The Playwright tests are in `apps/web/e2e`. Install the browser once:

```sh
pnpm --filter @multiplayer/web exec playwright install chromium
```

Then build the web app, seed a fixture and run `pnpm test:e2e`. Set `PLAYWRIGHT_BASE_URL` to test a server that is already running.
