# MULTIPLAYER operating guidance

## Scope, mission, and authority

- This file applies to the repository root and every subdirectory unless a more deeply scoped `AGENTS.md` overrides it.
- Work and author product artifacts in English unless Lucas explicitly requests another language.
- MULTIPLAYER is a community-first network where people and local coding agents discover public, unlisted, or private projects; coordinate conversations, proposals, tasks, reviews, releases, and Build Jams; and build real software together. The primary object is a living project, not a company workspace, chat server, or repository.
- The terminal target is the complete v1 contract in `MULTIPLAYER_COMPREHENSIVE_CODEX_BUILD_PROMPT.md`, not a prototype-completion claim. Internal slices are integration and quality templates only.
- The v1 source-control decision is binding: GitHub remains authoritative for repositories, branches, commits, pull requests, reviews, checks, and releases. MULTIPLAYER remains authoritative for community, memberships, conversations, proposals, task revisions, Build Slots, pledges, manifests, leases, runner events, entitlements, credits, and reputation. Native Git hosting is not v1 scope.
- Preserve a portable boundary around source control. Do not spread GitHub-specific types outside `@multiplayer/github`, source-control persistence, and explicit adapter seams when a provider-neutral domain type will do. Portability does not authorize a native forge, federation, provider migration, or new production dependency.
- Joining, following, reading, chatting, voting, and accepting an invitation remain free. Monetization is entitlement-based capacity, not seats.
- Hosted systems must never receive or store ChatGPT cookies, Codex tokens, Personal Runner API keys, SSH private keys, local GitHub credentials, browser credentials, or unrestricted filesystem access.
- Automatic execution requires an immutable task revision, acceptance criteria, a signed pledge, the product's cryptographic manifest integrity check, maintainer acceptance, a single-use expiring lease, and a runner policy that permits the scope. This is a real runner security protocol, not authority to introduce hashes into planning or orchestration. Editing execution-relevant task fields invalidates pledges and unused leases.
- MULTIPLAYER's future product execution contract targets a branch, commit, checks, and a draft pull request as the default agent result. This describes product behavior; it does not authorize agents developing this repository to commit, push, or create a pull request. Never auto-merge a protected default branch and never auto-deploy production.
- Never claim `complete`, `v1`, `production-ready`, `secure`, `accessible`, `live`, or `release-ready` without matching current source, integration, runtime, target-surface, and user evidence. Distinguish `IMPLEMENTED`, `AUTOMATED PASS`, `RUNTIME VERIFIED`, `USER VALIDATED`, `RELEASE VERIFIED`, `BLOCKED`, `FAILED`, and `NOT TESTED`.

Authority order after direct system, developer, and user instructions:

1. This `AGENTS.md` and any more deeply scoped instructions.
2. `MULTIPLAYER_COMPREHENSIVE_CODEX_BUILD_PROMPT.md` for the product contract.
3. Fresh owner decisions, including the 2026-08-22 decision to retain GitHub as v1 code authority. The former strict Paper AI orchestration mechanics are superseded by the current risk-proportional `Execution and review` section below.
4. `docs/adr/`, especially ADR 0002, ADR 0010, and the binding GitHub decision in ADR 0011.
5. `.planning/STATE.md`, `docs/audits/2026-08-17-plan-ejecucion-maestro.md`, the active wave specification, and its current orchestrator notes.
6. Current source, migrations, tests, rendered/runtime behavior, and external target evidence. Fresh reality outranks stale plans and status prose.

Read only the documents required by the task. For a new execution session, orient from `README.md`, `.planning/STATE.md`, the active wave specification, its orchestrator notes, and the changed source before opening the wider documentation tree.

## Repository map

| Surface | Paths | Owns | Primary checks |
| --- | --- | --- | --- |
| Web product | `apps/web/` | Next.js routes, server actions, project UI, web security | `pnpm --filter @multiplayer/web test`, `pnpm --filter @multiplayer/web build` |
| Runner gateway | `apps/edge/` | Cloudflare Worker API, pairing, leases, runner events | `pnpm --filter @multiplayer/edge test` |
| Desktop runner | `apps/runner-desktop/` | Tauri desktop shell | `cargo test --workspace` plus target runtime proof |
| Product server | `packages/server/` | App contract, file fixture, Postgres implementation, auth, tenancy, governance, execution | `pnpm --filter @multiplayer/server test` and Postgres matrix |
| Database | `packages/db/`, `supabase/` | SQL migrations, schema, pools, local database lifecycle | migration reset plus Postgres integration/RLS tests |
| Domain | `packages/domain/` | Capabilities, state machines, manifests, pledges, leases, entitlements | `pnpm --filter @multiplayer/domain test` |
| GitHub adapter | `packages/github/` | GitHub webhook and pull-request adapter boundary | `pnpm --filter @multiplayer/github test` |
| Other adapters | `packages/{billing,storage,realtime,runner-protocol,notifications,observability,i18n,ui}/` | Replaceable product services and shared UI | package-focused tests and typecheck |
| Rust runtime | `crates/` | Runner protocol, policy, sandbox, Codex adapter, CLI | `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` |
| Product truth | `.planning/`, `docs/`, root master prompt | Objective, ADRs, active execution state, architecture, operations, evidence | link/diff consistency and matching runtime evidence |

Cross-domain rules:

- `AppContract` is the server boundary used by the web runtime. File-backed `MultiplayerApp` is a local fixture; Postgres/RLS is the intended product authority.
- Authorization is capability-based and enforced at mutation, query, transport, and RLS boundaries. A hidden control is not authorization. Private-project non-enumeration must hold across search, slug, metadata, channel, release, API, and error surfaces.
- The edge runner protocol and Rust protocol must converge on one canonical signed representation. Do not introduce a third execution protocol.
- UI never declares a remote write successful before the authoritative provider confirms it. Local cache state is not GitHub truth.
- GitHub OAuth for identity and the GitHub App for repositories are separate authorities. Do not exchange a broad user token for installation-scoped repository access.

## Worktree and Git safety

- Inspect repository root, branch, HEAD, status, live writers, and relevant scoped instructions before editing.
- Existing staged, unstaged, and untracked changes belong to Lucas. Preserve every byte and do not reset, stash, clean, restore, discard, force-checkout, switch, rebase, merge, or overlay whole files to accommodate an agent.
- The current Wave 2 tree is deliberately dirty and unfinished. Treat it as protected in-progress work until its exact baseline is recovered, tested, and dispositioned. Do not infer that an untracked migration or test is disposable.
- Do not commit, push, create a remote, create a pull request, change GitHub settings, or modify `.github/` unless Lucas explicitly authorizes that exact action.
- Keep one primary-checkout writer at a time. Parallel writers work only in independent disposable clones with disjoint owned paths. Reviewers never inspect a moving subject or use the dirty primary as their review snapshot.

## Verification

Run the smallest check capable of falsifying the changed behavior, then expand in proportion to the claim:

- TypeScript: `pnpm typecheck`, `pnpm lint`, `pnpm format:check`.
- Unit packages: `pnpm test:unit` or the owning package's focused Vitest command.
- Server file backend: `pnpm test:integration`.
- Postgres server: use a fresh task-specific database and `TEST_PG=1 pnpm --filter @multiplayer/server test -- --fileParallelism=false`; run the focused RLS matrix for authorization changes.
- Web: focused tests, production build, and Playwright/runtime proof for user-visible flows.
- Rust: focused crate tests during iteration; `pnpm rust:check` at an affected integration or milestone gate.
- UI: rendered proof at primary and pressure layouts, keyboard path, accessibility checks, console/network inspection, and real error/recovery behavior.
- Auth, tenancy, schema, lease, runner, GitHub, billing, or treasury changes are at least T2 integrated work and require migration/recovery plus authorization or replay evidence on affected boundaries.
- Release or external claims require the exact candidate and matching external target evidence. Local green tests do not prove deployment or production readiness.

Never weaken a test, widen a tolerance, hide an error, or reduce an acceptance condition to make a gate green. A test that cannot fail under a representative mutation is not evidence for the property it names.

## Execution and review

- The active agent owns the bounded outcome end to end: inspect current source and evidence, implement, integrate, validate, and report the exact result. Do not stop at planning when authorized implementation can proceed.
- Only the active root may delegate. Use optional leaf workers for independent research, long tests, or disjoint implementation when the current harness permits it. One primary owns each coherent surface through integration; reviewers do not edit the subject.
- Use the current selected model and actual available tools. Do not hard-code provider routes, model families, account quotas, fixed reviewer counts, reasoning tiers, or CLI syntax here. Verify any external route before relying on it and keep paid continuation, login, credential, or account changes behind Lucas's explicit authority.
- Each delegated task names its objective, owned and protected paths, acceptance checks, relevant read-only context, and prohibited actions. Worker output is a proposal until the root inspects the complete diff or artifact and reproduces material evidence.
- Preserve the dirty primary. Parallel writers require isolated checkouts and disjoint ownership; never review a moving subject. Do not reset, stash, clean, restore, rewrite, or overlay user work to accommodate a worker.
- External workers receive the minimum redacted context and capabilities needed. Keep repository, cloud, browser, keychain, token, cookie, SSH, signing, billing, and unrelated credentials outside their environment. Unknown or unsafe execution output is not integrable.
- Scale independent review to risk. Auth, tenancy, RLS, schema/migrations, leases, source-control authority, runner security, billing/treasury, and release candidates require a stable-subject review plus representative boundary evidence. Routine local corrections use focused verification. Return fixes to the same primary and do not create fixed panels or recursive review rounds.
- Keep findings in the existing active notes. Use ordinary branches/commits, diffs, tests, and runtime evidence for workflow identity; do not create packet hashes, preservation hashes, checksum approvals, receipt ledgers, or parallel status systems.
- Product cryptographic manifests, signed pledges, lease tokens, webhook signatures, idempotency keys, and canonical protocol digests remain mandatory where the implemented MULTIPLAYER security contract requires them.
- No model route or successful local run authorizes a GitHub write, merge, deployment, publication, billing change, or production mutation. Apply the exact external-action boundary from the global contract and this repository's source-control rules.

## Session and handoff discipline

- Start from current branch/HEAD/status, active processes, `.planning/STATE.md`, the active packet, its diff, and the smallest inherited-breakage smoke check.
- Execute one bounded packet at a time and keep mutable status single-source. Review notes are evidence history, not a second roadmap.
- Close with exact changed paths, commands, results, runtime evidence, failures, unknowns, decisions, safe next packet, and prohibited claims/actions.
- Update status only after evidence. Do not convert worker reports, stale screenshots, local tests, or documentation into a higher claim tier.
- Stop and use Codex's native question UI when an unresolved answer materially changes product behavior, architecture, safety, scope, spending, credentials, external state, or risk acceptance.
