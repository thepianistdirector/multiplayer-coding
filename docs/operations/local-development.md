# Local development

Use a separate checkout per active task. [The Git workflow](git-workflow.md) explains branch setup and the current bootstrap transition. The normal web fixture needs no paid model route, GitHub installation, hosted database or production credentials.

## Prerequisites

- Node.js **22.x**. The web package declares this runtime even though the root's minimum is older.
- Corepack with **pnpm 10.0.0**, pinned by root `packageManager`.
- Git. Existing GitHub access is required to clone the source repository.
- Optional: Docker for the local PostgreSQL helper; PostgreSQL client tools for a dedicated development database; Rust for runner work.

From the checkout root:

```sh
node --version
corepack pnpm --version
corepack pnpm install --frozen-lockfile
```

Do not replace the lockfile to work around a failed frozen install. First confirm the branch, Node version and package-manager version. Dependency changes belong in the feature branch and its review.

## File fixture: seed and start

Run in a development shell, at the checkout root:

```sh
export APP_ENV=development PERSISTENCE_MODE=file AUTH_MODE=local
export NEXT_PUBLIC_APP_URL=http://localhost:3000
export AUTH_GITHUB_MODE=mock AUTH_EMAIL_MODE=mock GITHUB_MODE=mock
export GITHUB_CONNECTION_MODE=disabled BILLING_MODE=mock STORAGE_MODE=local
export ANALYTICS_MODE=disabled IMAGE_GENERATION_ENABLED=false
export DATA_DIR="$PWD/.data"
corepack pnpm seed
corepack pnpm --filter @multiplayer/web dev --hostname 127.0.0.1
```

Open <http://localhost:3000>. `seed` writes `.data/app.json` beneath this checkout; it is an intentional local fixture replacement, so preserve an existing fixture first if it contains work you need. The absolute `DATA_DIR` is important: the root seed command and the web process have different working directories.

To browse the 20 Season 0 open-source projects and their 128 published quests (extracted from the public `thepianistdirector` repositories into `docs/rethink/seed/seed-projects.json`), run `corepack pnpm seed:oss` instead of `seed`. It writes the same demo fixture plus those projects, owned by `bob@local.test`. It refuses Postgres and any `DATABASE_URL`; its publication review and repository observations are synthetic local fixtures, and no model is called.

Local seeded identities use password `password123`:

| Email                  | Fixture role                           |
| ---------------------- | -------------------------------------- |
| `alice@local.test`     | Builder                                |
| `bob@local.test`       | Project maintainer                     |
| `founder@local.test`   | Private-project and organization owner |
| `member@aster.test`    | Private-project member                 |
| `moderator@local.test` | Platform administrator                 |

These accounts and mock providers are development fixtures. With `GITHUB_CONNECTION_MODE=disabled`, the repository-first connection flow cannot establish a real GitHub repository; exercise that feature with the focused synthetic adapter tests or a separately authorized integration setup.

For two local tasks, give each a separate clone, absolute `DATA_DIR` and port. To select another web port explicitly, use the app package's executable rather than the fixed-port `dev` script:

```sh
export NEXT_PUBLIC_APP_URL=http://localhost:3001
corepack pnpm --filter @multiplayer/web exec next dev --hostname 127.0.0.1 --port 3001
```

Do not share a file fixture between live web processes.

## Environment loading and backend selection

[`scripts/seed.mjs`](../../scripts/seed.mjs), `db-reset.mjs` and `dev-services.mjs` read `process.env`; they do **not** load a root `.env` automatically. Next.js runs from `apps/web` and loads its environment files there. The direct `pnpm --filter @multiplayer/web dev` command inherits shell variables; root `pnpm dev` goes through Turbo, whose environment forwarding must be configured deliberately.

The quickstart therefore uses exported variables. If you keep local settings in an ignored file, load them explicitly for the process that needs them. `.env.example` is a reference containing historical optional groups, not a required copy-everything production configuration. In particular, its relative `DATA_DIR=.data` means different paths from root and `apps/web`, and its sample database URLs select one shared database unless you override them.

Backend behavior in [`app-instance.ts`](../../apps/web/lib/app-instance.ts):

- `PERSISTENCE_MODE=postgres` requires `DATABASE_URL`.
- A set `DATABASE_URL` selects PostgreSQL unless `file` or `memory` is explicit.
- The web runtime uses its file-backed fixture for non-PostgreSQL modes, including `memory`; `memory` is not a promise of an ephemeral web store.
- With no override, seed uses root `.data` and the app uses `../../.data` relative to `apps/web`. An absolute `DATA_DIR` removes ambiguity.

Current optional integration settings include `GITHUB_CONNECTION_MODE` for repository access, `AUTH_GITHUB_MODE` for identity OAuth, `AUTH_EMAIL_MODE` for email delivery, and `ANALYTICS_MODE` for analytics. These are separate authorities. Configure real services only for a task that actually needs them; never copy hosted credentials into a shared handoff or enable live adapters merely to run the fixture.

## Optional PostgreSQL

Use PostgreSQL for persistence, concurrency, migration or RLS work. Tests create/migrate their named database and **truncate tenant tables**, so each active task needs its own disposable database. Neither a development server nor tests should point to production.

The optional helper:

```sh
corepack pnpm dev:services
```

This starts/reuses a Docker container named `multiplayer-pg`, image `postgres:18`, on host port **54322**, with a development `postgres` user/password and initial database `multiplayer`. It does not start Supabase Auth, object storage, a webhook listener or the runner gateway. Coordinate before using its fixed container name/port; another task may own it.

For a dedicated browser-development database, choose a new descriptive name, for example `tanduna_alex_ui_dev`. With the local helper running and `createdb` available:

```sh
PGPASSWORD=postgres createdb -h 127.0.0.1 -p 54322 -U postgres tanduna_alex_ui_dev
export DATABASE_URL=postgres://postgres:postgres@127.0.0.1:54322/tanduna_alex_ui_dev
unset APP_DATABASE_URL SERVICE_DATABASE_URL
export PERSISTENCE_MODE=postgres DATABASE_MIGRATIONS_MODE=apply
corepack pnpm seed
corepack pnpm --filter @multiplayer/web dev --hostname 127.0.0.1
```

Use your own unused database name. `seed` applies the ordered repository migrations, then inserts development fixtures. It is not appropriate for an existing production database. Local app/service role URLs derive from this same owner URL when their overrides are unset; inherited overrides can otherwise send those pools to a different database. The default `app_user`/`app_service` passwords are local-development conventions, not hosted configuration.

For a separate test database, use a new name such as `tanduna_alex_ui_tests`:

```sh
unset APP_DATABASE_URL SERVICE_DATABASE_URL
TEST_PG=1 TEST_PG_URL=postgres://postgres:postgres@127.0.0.1:54322/tanduna_alex_ui_tests \
  corepack pnpm --filter @multiplayer/server exec vitest run tests/rls-matrix.pg.test.ts --fileParallelism=false
```

The test harness creates that database if absent. Run the changed feature's focused PG file first; for the full server matrix replace the file filter with `vitest run --fileParallelism=false`. Keep performance measurements separate from other heavy database suites.

**`corepack pnpm db:reset` drops and recreates the target database's entire public schema.** It requires an explicit `DATABASE_URL`, but does not enforce that the target is local. It is not a normal post-pull step. Prefer a new dedicated database; use reset only after independently confirming that exact disposable target. Never use it, the seed script or the destructive PG test harness against Supabase production.

## Tests, builds and troubleshooting

See [Contributing](../../CONTRIBUTING.md#check-the-changed-behavior) for focused commands. `corepack pnpm --filter @multiplayer/web build` produces a local Next.js build; it does not deploy. Root `build` runs the workspace build graph.

Playwright tests live in `apps/web/e2e`, alongside the package that owns their dependency. Build the web app first, seed a task-specific file store, then run the production server against that store. The test configuration starts the production build on `http://127.0.0.1:3000` by default and can reuse an existing server. To select an already-running isolated instance, use `PLAYWRIGHT_BASE_URL=http://127.0.0.1:3687 corepack pnpm test:e2e --workers=1`. The recovery suite makes synthetic changes through seeded accounts; confirm the checkout/store and never point it at production or another task's process. Required browser binaries must be available. Use the production build for release hydration proof. The development CSP permits eval for Next.js debugging; the production policy does not.

If fixture login or data is missing, compare the seed output path with the web process's absolute `DATA_DIR` and restart your own web process after changing configuration. If PostgreSQL access fails, verify the exact database name and app/service URL overrides without printing secrets. If port 3000 is occupied, use a separate port and update the test setup intentionally.

Runner work is optional and separate. `corepack pnpm runner:dev` currently invokes `cargo run -p runner-cli`; it does not start a gateway or establish a complete paired agent workflow. Inspect the current CLI help and affected runner evidence before claiming execution. No hosted process should receive local model, SSH or browser credentials.

For external release operations, use [Deployment and rollback](deployment.md). Current SQL authority is `packages/db/migrations`, as used by the migration loader; older migration prose naming another directory does not override executable source.
