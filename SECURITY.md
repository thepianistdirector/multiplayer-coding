<!-- generated-by: gsd-doc-writer -->
# Security Policy

MULTIPLAYER coordinates community work and local agent execution. The hosted platform must not receive or store ChatGPT session cookies, Codex authentication tokens, Personal Runner API keys, SSH private keys, local GitHub credentials, browser credentials, or unrestricted filesystem access.

## Supported versions

This repository is pre-release. Security fixes land on the default branch. There are no long-lived supported release lines yet.

## Reporting a vulnerability

Do not open a public issue for a vulnerability that could expose tenant data, private projects, runner control, billing, or credentials.

<!-- VERIFY: public security contact mailbox or GitHub private vulnerability reporting URL -->
Email the maintainers or use GitHub private vulnerability reporting when the repository is published. Include:

- Affected surface (web, API, RLS, runner, gateway, webhook, billing)
- Reproduction steps that do not require leaking another tenant's data
- Impact (read, write, execution, enumeration)
- Whether a private project, lease, or runner key is involved

You should receive an acknowledgement when the reporting channel is staffed. See [docs/security/incident-response.md](docs/security/incident-response.md) for internal handling.

## Non-negotiable product rules

- **Joining is free.** Never use payment state as an access check for follow/join/read/chat/vote/invite acceptance.
- **Approval-native automation.** A chat message, poll, or unsigned task is not executable authority.
- **Exact task hash.** Changing an execution-relevant field invalidates pledges and unused leases.
- **Single-use leases.** Replayed or mismatched leases must fail.
- **GitHub is the code source of truth.** No auto-merge to a protected default branch. No automatic production deploy.
- **Private projects do not exist** to unauthorized viewers. Return generic not-found. Do not leak via search, Open Graph, errors, analytics, or autocomplete.

## Runner isolation

Personal and Project Runners connect outbound-only to the runner gateway. Pairing codes are short-lived, single-use, and stored as hashes. The runner private key stays in the OS keychain. Capability reports must not include home paths, environment variables, tokens, or unrelated process data.

Details: [docs/security/runner-security.md](docs/security/runner-security.md) and [docs/security/threat-model.md](docs/security/threat-model.md).

## Tenant isolation

Every tenant-bearing public table uses Postgres Row Level Security. Capability helpers must be index-friendly and non-recursive. Service-role keys never ship to clients. The RLS matrix lives in [docs/security/rls-policy-matrix.md](docs/security/rls-policy-matrix.md).

## Secrets and webhooks

- Verify GitHub signatures before parsing business data.
- Store webhook delivery IDs and enforce idempotency.
- Hash lease tokens and pairing codes at rest.
- Redact authorization headers, cookies, provider tokens, API keys, private message bodies, and absolute local paths from logs.

## Local development

Use mock modes so contributors never need production secrets:

```text
GITHUB_MODE=mock
STORAGE_MODE=local
AUTH_MODE=local
DATABASE_URL=postgres://postgres:postgres@127.0.0.1:54322/multiplayer
```

Demo passwords in seed data are for local environments only. Never reuse them in hosted environments.
