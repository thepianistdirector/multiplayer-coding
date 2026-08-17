# MULTIPLAYER

Vertical-slice **prototype** of a community network where people and local coding agents build public, unlisted, or private projects together.

**This is not v1.** Honest completion versus the master plan is **~20%**. What exists today is a file-backed server (`MultiplayerApp` → `.data/app.json`) with real domain rules (visibility, capabilities, entitlements, pledge/lease state machines) and real Rust protocol/policy crates. The Next.js app, Cloudflare edge Durable Objects, and runner are **disconnected islands**. Do not describe this repo as a multi-tenant Supabase product, real Auth, a GitHub App, an integrated runner, or a production UI.

> Join a project. Bring your skills or your agents. Build something real together.

Intended product promises (enforced in domain tests, **not** as a hosted system): joining is free; agents would run on Personal or Project Runners; GitHub remains the code source of truth; the host must never store ChatGPT cookies, Codex tokens, SSH keys, or local GitHub credentials.

## Status

- Runtime: in-process app + JSON file. `PERSISTENCE_MODE=postgres` and the `live` GitHub / billing / R2 flags do **not** change that runtime.
- Auth: local demo cookie (AUTH-03 PARTIAL — not product auth). Passwords are stored as `scrypt:<saltHex>:<hashHex>`; legacy `local:` hashes are migrated on load.
- Scenarios A–G: seven Vitest in-memory tests. They are **not** master-plan §47 acceptance.
- Current work: Wave 0 (honesty, authorization leaks, fail-closed edge, toolchain). Phases 0–10 are not complete.

Details: [`docs/implementation-status.md`](docs/implementation-status.md) · plan: [`docs/reviews/2026-08-16-unified-audit-and-100-plan.md`](docs/reviews/2026-08-16-unified-audit-and-100-plan.md) · sequence: [`docs/adr/0010-destino-100-secuencia-slice-first.md`](docs/adr/0010-destino-100-secuencia-slice-first.md).

## Local run

Root toolchain works (`turbo`, `typescript`, `eslint`, `prettier`). `pnpm install && pnpm dev` starts the file-backed web app. The advertised one-command path (`pnpm install && pnpm dev:services && pnpm db:reset && pnpm seed && pnpm dev`) is **not** a product runtime: Postgres is not the store; `db:reset` clears `.data`. OPS-01 remains FAIL.

```bash
pnpm install
pnpm dev
```

Open http://localhost:3000. Treat `dev:services`, `db:reset`, and live adapters as not the product path.

The Rust runner (`crates/runner-cli`) and edge worker are separate binaries. They are not wired to this web app.

```bash
cargo test --workspace
# pairing against the edge is not an integrated product flow yet
```

## Demo accounts

Password for the file-backed demo: `password123`

| Email | Role |
| --- | --- |
| alice@local.test | Builder |
| bob@local.test | Neon Colony maintainer |
| founder@local.test | Project Aster / Aster Labs owner |
| sponsor@local.test | Build Jam sponsor |
| moderator@local.test | Platform admin |
| member@aster.test | Private startup member |

These accounts live in the JSON store. They are not Supabase Auth users.

## Tests

```bash
pnpm test:unit
pnpm test:integration
pnpm --filter @multiplayer/web build
cargo test --workspace
```

Unit/integration here means Vitest against in-memory domain and `MultiplayerApp`, plus crate tests. That is not the Definition of Done.

## Docs

- Honest status (94 requirements): `docs/implementation-status.md`
- A–G Vitest only (not §47): `docs/completion-report.md`
- Unified audit + 100% plan: `docs/reviews/2026-08-16-unified-audit-and-100-plan.md`
- Product / architecture / security / operations: `docs/product/`, `docs/architecture/`, `docs/security/`, `docs/operations/` (these describe the spec; they are not a claim that the spec is running)
