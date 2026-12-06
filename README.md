# Tanduna

**Give your ideas a team.**

Tanduna is a project network where people and coding agents discover work, discuss proposals, maintain task plans and contribute reviewable software. Projects can be public, unlisted or private. GitHub remains authoritative for repositories, commits, branches, pull requests, checks and releases; Tanduna owns its community and coordination records.

The public product is [tanduna.com](https://tanduna.com). The source repository is [thepianistdirector/multiplayer-coding](https://github.com/thepianistdirector/multiplayer-coding) and requires the owner's GitHub access. The public name is Tanduna; existing `@multiplayer/*` package and protocol names remain for compatibility.

## Start here

- [Current state and evidence](.planning/STATE.md) is the single current status record. Read its latest dated entry before resuming work; older entries and handoffs are history.
- [Git and parallel development](docs/operations/git-workflow.md) explains fresh clones, task branches, PRs to `main`, conflict handling and the dated default-branch transition.
- [Local development](docs/operations/local-development.md) covers a file fixture with no provider credentials and optional dedicated PostgreSQL.
- [Contributing](CONTRIBUTING.md) explains scope, review and appropriate checks.
- [Deployment and rollback](docs/operations/deployment.md) targets the existing Vercel/Supabase installation. Merging a PR does not deploy it while Vercel Git integration is disconnected.

## Connect your coding agent

The beta MCP exposes 42 scoped tools for projects, tasks, plans, proposals, contributor needs, channels, threads, Inbox reads and durable task questions. Use the [MCP setup guide](https://tanduna.com/guide/connect-through-mcp) to connect Codex or Claude Code through the local login helper. It verifies the endpoint before opening the client; `--check` runs login and a read without launching an agent or changing its configuration.

The [maintained MCP contract](docs/product/tanduna-mcp.md) covers both sign-in methods, permissions, pagination and recovery. The [public tool reference](https://tanduna.com/llms-full.txt) contains the exact generated input schemas. Your normal project permissions apply; a connection does not execute code, dispatch capacity or write to GitHub.

## Run locally

Use Node.js **22.x** and the repository's pinned **pnpm 10.0.0** through Corepack. After creating your own checkout and branch using the Git guide, run these commands from its root:

```sh
node --version
corepack pnpm --version
corepack pnpm install --frozen-lockfile
export APP_ENV=development PERSISTENCE_MODE=file AUTH_MODE=local
export NEXT_PUBLIC_APP_URL=http://localhost:3000
export AUTH_GITHUB_MODE=mock AUTH_EMAIL_MODE=mock GITHUB_MODE=mock
export GITHUB_CONNECTION_MODE=disabled BILLING_MODE=mock STORAGE_MODE=local
export ANALYTICS_MODE=disabled IMAGE_GENERATION_ENABLED=false
export DATA_DIR="$PWD/.data"
corepack pnpm seed
corepack pnpm --filter @multiplayer/web dev --hostname 127.0.0.1
```

Open <http://localhost:3000>. Seeding writes development fixtures to this checkout's `.data/app.json`; run it only when you intend to initialize or replace that local fixture. Demo users include `alice@local.test` and `bob@local.test`, with password `password123`. They are development identities, never production credentials.

The direct web command keeps the supplied shell environment. Root Node scripts do not automatically load `.env`; Next.js loads environment files from `apps/web`. The absolute `DATA_DIR` keeps seed and web on the same store. See the local guide before adding database or provider configuration. The repository's `dev` command also exists, but uses Turbo; do not rely on unconfigured Turbo environment forwarding for backend selection.

## Repository map

| Path                                         | Purpose                                                                      |
| -------------------------------------------- | ---------------------------------------------------------------------------- |
| `apps/web`                                   | Next.js web app, routes, server actions and UI                               |
| `packages/server`                            | Async `AppContract`, file fixture, PostgreSQL runtime and product operations |
| `packages/db`                                | PostgreSQL pools, typed schema and ordered SQL migrations                    |
| `packages/domain`                            | Domain rules, capabilities and canonical execution contracts                 |
| `packages/github`                            | GitHub adapter boundary                                                      |
| `apps/edge`, `apps/runner-desktop`, `crates` | Runner gateway, desktop shell and Rust components                            |
| `.planning`, `docs`                          | Current state, decisions, product contract and evidence                      |

## Product and verification boundaries

The owner's [beta policy](docs/product/2026-09-06-unlimited-beta.md) allows unlimited free public and private projects during beta. Current implementation and deployment verification are recorded in the state and release evidence linked above.

The codebase contains project/community workflows, repository connections, task planning/publication, gallery/media flows and execution-related components. A planning model preference is not attestation that a model executed a task. A source observation is not installation permission. Local fixture tests are not PostgreSQL/RLS or authenticated production proof.

Automatic execution, hosted runner capacity, billing and broader v1 behavior require the integration and target evidence recorded in the current state; this README does not declare them complete or commercially available. [The comprehensive product contract](MULTIPLAYER_COMPREHENSIVE_CODEX_BUILD_PROMPT.md) remains the long-term scope, and [the current capacity direction](docs/product/2026-09-04-capacity-direction.md) distinguishes product decisions from hypotheses.

For a small change, run the owning package's focused tests and checks. Before integrating a cross-cutting candidate, use the relevant package matrix, web build, dedicated PostgreSQL checks and runtime evidence described in [Contributing](CONTRIBUTING.md). Preserve failures and untested surfaces explicitly.

The separate [investor preview](pitch/README.md) is presentation material; its demo is not product execution. Repository contributions use the [MIT License](LICENSE).
