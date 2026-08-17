<!-- generated-by: gsd-doc-writer -->
# Contributing to MULTIPLAYER

Please read [SECURITY.md](SECURITY.md) before reporting vulnerabilities. Product behavior is defined in [docs/product/product-spec.md](docs/product/product-spec.md). Local setup is in [docs/operations/local-development.md](docs/operations/local-development.md).

## Development setup

See [docs/operations/local-development.md](docs/operations/local-development.md) for prerequisites and first-run instructions.

```bash
pnpm install
pnpm dev:services
pnpm db:reset
pnpm seed
pnpm dev
```

Runner (simulated adapter, no paid credentials):

```bash
pnpm runner:dev
cargo run -p runner-cli -- pair
```

Local mock mode works without paid credentials:

```text
GITHUB_MODE=mock
BILLING_MODE=mock
STORAGE_MODE=local
AUTH_MODE=local
PERSISTENCE_MODE=file
```

## Coding standards

- TypeScript is `strict` with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`. No implicit `any`. No `as unknown as` bypasses. Discriminated unions for state machines and events.
- Domain transitions live in `packages/domain`. UI must not set status strings arbitrarily.
- Authorization is capability-based. Check capabilities on the server and in RLS. Hiding a button is not authorization.
- Zod-validate every untrusted input. Use shared schemas from `packages/contracts` once that package exists.
- Format with Prettier (`pnpm format`). Lint with `pnpm lint`. Typecheck with `pnpm typecheck`. Rust with `pnpm rust:check`.
- English for code, comments, and commit messages. User-visible strings go through i18n (English complete, Spanish complete).
- Do not commit secrets, service-role keys, or real provider tokens.

## PR guidelines

- Branch from the default branch. Prefer descriptive names such as `feat/build-room-events` or `fix/lease-replay`.
- Keep the repository runnable after each major slice. Do not leave `TODO`, placeholder buttons, dead routes, or fake charts on core paths.
- Include tests for the layer you change: domain/unit for state machines and entitlements, integration/RLS for policies, Playwright for user flows, protocol tests for runner leases.
- Document new environment variables in `.env.example` and [docs/operations/local-development.md](docs/operations/local-development.md).
- Update [docs/implementation-status.md](docs/implementation-status.md) when a phase item lands.
- Do not add v1 features that the spec lists as out of scope (native Git hosting, managed cloud agents, auto-merge, withdrawable wallets, equity).

## Issue reporting

Use GitHub Issues when the repository is published.

Include:

- What you expected and what happened
- Exact local commands and mock-mode flags
- Whether you used simulated or real Codex / GitHub / billing
- Project visibility (public / unlisted / private) and the role you held
- Request IDs or redacted logs — never paste provider tokens, cookies, or private task text from a private project

Security issues go to the process in [SECURITY.md](SECURITY.md), not a public issue.

## License

Contributions are licensed under the [MIT License](LICENSE).
