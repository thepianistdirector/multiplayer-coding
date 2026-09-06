# Contributing to Tanduna

Start with [AGENTS.md](AGENTS.md), the latest entry in [.planning/STATE.md](.planning/STATE.md), and the source relevant to your change. Use English for code, documentation, commit messages and PR descriptions. [Local setup](docs/operations/local-development.md) and [the Git workflow](docs/operations/git-workflow.md) are the practical starting points.

## Own one bounded change

Describe the problem and expected behavior before expanding its scope. Preserve existing user edits. Each person or agent works in a separate checkout and a descriptive `codex/…` branch; a reviewer reads a stable commit or snapshot. Do not run multiple writers against the same worktree, fixture file or test database.

GitHub holds source review; `main` is the intended integration branch. Follow the dated bootstrap note in the Git guide until its transition is confirmed. Normal work uses small commits, a pushed feature branch and a PR targeting `main`, with an authorized maintainer review/merge decision. An agent may carry out a merge within the maintainer’s explicit existing authority after the required review and checks. A feature push or merge is separate from production deployment.

Use ordinary merge updates in a clean checkout you own. Inspect conflicts and preserve both intended behaviors; do not reset, stash, clean, force-push, or replace someone else's work to make your task fit. See the Git guide for commands and recovery.

## Implement at the right boundary

- The web runtime uses `AppContract`; keep file fixtures and PostgreSQL behavior compatible where the contract promises parity.
- Keep domain state transitions in domain/server code. Enforce authorization at actual queries/mutations and affected transport/RLS boundaries; a hidden control is not permission enforcement.
- Keep GitHub-specific source-control details in the adapter/persistence seams. Do not spread provider types through unrelated domain/UI code.
- Validate untrusted input with the existing parser/schema appropriate to the boundary. There is no `packages/contracts` package to import, and no mandate to replace the current parsers with a new validation library.
- Show success only after the authoritative operation confirms it. Preserve entered intent on failure, and test recovery for user-visible changes.
- Match existing TypeScript, Rust and UI conventions. Use existing i18n utilities where applicable and report actual language coverage without assuming it complete.
- Keep credentials, private data and local provider configuration out of source, tests, logs and PRs. Document variable names and intended behavior without publishing values.

## Check the changed behavior

Run the smallest useful check first, then expand to support the claim. Commands run at repository root unless shown otherwise:

| Change                    | Relevant checks                                                                                                                             |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain or adapter         | `corepack pnpm --filter @multiplayer/domain test` or the affected adapter's `test`; package `typecheck`/`lint`                              |
| Product server            | `corepack pnpm --filter @multiplayer/server test`; affected PostgreSQL suites on a dedicated database                                       |
| Web                       | `corepack pnpm --filter @multiplayer/web test`, `typecheck`, `lint`, and `build`; rendered/keyboard/error-recovery checks for changed flows |
| Database or authorization | Fresh migration and populated upgrade checks, affected PostgreSQL/RLS boundaries and denied-role cases                                      |
| Runner/edge/protocol      | Affected edge/package/Rust tests and actual target-runtime evidence for claims about execution                                              |
| Documentation             | Check referenced commands against source, resolve links and run Prettier on changed Markdown                                                |

Package-focused examples:

```sh
corepack pnpm --filter @multiplayer/server exec vitest run tests/task-planning-source-observer.test.ts
corepack pnpm --filter @multiplayer/web typecheck
corepack pnpm --filter @multiplayer/web lint
corepack pnpm --filter @multiplayer/web build
corepack pnpm exec prettier --ignore-path /dev/null --check README.md CONTRIBUTING.md
```

The Markdown command explicitly bypasses the repository's broad legacy ignore list; an ordinary Prettier check would otherwise skip these documents. Root scripts also include `test:unit`, `test:integration`, `test:e2e`, `typecheck`, `lint`, `format:check`, and `rust:check`. PostgreSQL is not exercised by a normal file-backend pass; follow [the dedicated-database setup](docs/operations/local-development.md#optional-postgresql). Playwright uses port 3000 and may reuse an existing server, so verify which checkout and store it is testing. Do not run it against someone else's active server.

Do not weaken an assertion, skip a relevant failing case or call an unrun check successful. Report inherited failures with reproductions and changed-behavior results separately. Format only your owned changes rather than rewriting the repository to clear unrelated formatting debt.

## Prepare the PR and handoff

State the concrete problem, resulting behavior, important tradeoffs, changed scope and exact validation. Include a before/after example when it makes the change easier to review. For UI, include relevant rendered and interaction evidence; for schema changes, explain migration compatibility and rollback limits.

A handoff names the branch and exact commit, PR, remaining working-tree edits, commands/results, failures/unknowns, migration requirements and next safe action. The current status remains in `.planning/STATE.md`; handoff evidence is history, not a competing roadmap. Update that state only for work you own and only after evidence.

Use [the deployment runbook](docs/operations/deployment.md) for a separately authorized release. No PR implies a merge, deployment, task publication, billing operation, external message or real runner execution. Report source implementation, automated pass, runtime verification and release verification at their actual evidence level.

## Reports and license

Use the access-controlled repository's issues/PRs for ordinary bugs. Include expected/actual behavior, reproducible steps, commit, environment, visibility/role and redacted logs. Follow [SECURITY.md](SECURITY.md) for vulnerability reports and avoid posting credentials or private project content.

Contributions are covered by the [MIT License](LICENSE).
