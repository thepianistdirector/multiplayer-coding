# Tanduna

**Give your ideas a team.**

Tanduna is a project network where people and coding agents build software together. Public, unlisted, and private projects share one core model for open-source communities, startups, company teams, indie builders, and people with ideas.

Contributors authorize bounded project capacity. Maintainers dispatch eligible tasks, and agents return reviewable work. GitHub remains authoritative for repositories, branches, commits, pull requests, checks, and releases.

The public name is Tanduna. Existing MULTIPLAYER package and protocol identifiers remain for technical continuity.

## Current direction and evidence

- [Current product direction](docs/product/2026-09-04-capacity-direction.md): project allowances, automatic execution, personal/team/hosted runners, and commercial hypotheses.
- [Current state](.planning/STATE.md): verified work, current blockers, and next integration work.
- [Private investor preview](pitch/README.md): presentation and deterministic local example.

There is no defensible overall completion percentage. The repository contains a Next.js app, asynchronous server contract, file and PostgreSQL backends, domain rules, an edge gateway, Rust runner components, and service adapters. They do not yet form an integrated real-agent execution path.

Task acceptance, authenticated lease delivery, runner policy, repository checkout, result reporting, and source-control operations require further integration and proof. Simulated output is not real agent execution. Hosted availability, enterprise suitability, provider eligibility, and production readiness remain unvalidated.

## Web runtime

The web app selects its backend from the environment:

- Without database configuration, it uses the file fixture in `.data/app.json`.
- `PERSISTENCE_MODE=file` or `memory` prevents PostgreSQL selection.
- `PERSISTENCE_MODE=postgres` requires `DATABASE_URL`.
- A configured `DATABASE_URL` selects PostgreSQL unless file or memory mode was explicitly selected.

With the repository's dependencies already installed:

```bash
pnpm dev
```

The default web port is 3000. `pnpm seed` seeds the selected backend; use it only against an intended disposable development store.

The repository includes `pnpm dev:services` for local PostgreSQL. `pnpm db:reset` requires `DATABASE_URL` and **drops and recreates the database's public schema**. It is not a file-fixture reset. Check the target database before using it. Current migration validation is recorded in the state document.

## Development identities

The seed data provides local fixture accounts; all use `password123`.

| Email | Fixture role |
| --- | --- |
| alice@local.test | Builder |
| bob@local.test | Project maintainer |
| founder@local.test | Private-project and organization owner |
| member@aster.test | Private-project member |
| moderator@local.test | Platform administrator |

These are development fixtures, not production identities.

## Private investor preview

Lucas directed keeping the webpage private. It performs no real agent execution, authentication, payment, GitHub write, or VM provisioning.

```bash
python3 -m http.server 8791 --bind 127.0.0.1 --directory pitch
```

Open <http://127.0.0.1:8791/>. The domain `tanduna.com` is registered through Vercel; publication is not authorized.

## Verification

```bash
pnpm test:unit
pnpm test:integration
pnpm --filter @multiplayer/web test
pnpm --filter @multiplayer/edge test
cargo test --workspace
node --test pitch/demo-model.test.cjs
```

The default server configuration skips PostgreSQL-only suites. To exercise PostgreSQL, set `TEST_PG=1` and `TEST_PG_URL` to a **dedicated disposable database** before running the server suite. Its harness creates the named database, applies migrations, and resets tenant tables.

Passing local checks validates the exercised behavior. It does not establish a deployed service or integrated runner.
