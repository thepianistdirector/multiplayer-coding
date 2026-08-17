<!-- generated-by: gsd-doc-writer -->
# GitHub Integration

GitHub is the code source of truth. MULTIPLAYER does not host Git in v1. Cached rows support a responsive UI; they are never more authoritative than GitHub.

Use a **GitHub App**, not a broad OAuth user-token integration. A GitHub OAuth sign-in is only an identity method. Personal Runner Git operations use the contributor's local `git` / `gh` credentials.

`GITHUB_MODE=mock` must cover repository connection, webhooks, PR/check/release sync, and review actions with deterministic fixtures.

```mermaid
flowchart TD
    Admin[Project admin] -->|Connect GitHub| Web[Web app]
    Web --> Install[GitHub App installation]
    Install --> Links[github_repository_links]
    GH[GitHub] -->|signed webhooks| Hook["POST /api/webhooks/github"]
    Hook --> Deliveries[github_webhook_deliveries]
    Deliveries --> Outbox[Outbox reconciliation]
    Outbox --> Cache[PR / check / release cache]
    Personal[Personal Runner] -->|local gh| GH
    ProjectR[Project Runner] -->|short-lived installation token from lease| GH
    Web -->|review action| API[GitHub API]
    API -->|confirm| Web
```

## Minimum permissions

Request only what is required and degrade when optional permissions are absent.

| Permission | Access | Why |
|------------|--------|-----|
| Metadata | read | List installation repositories |
| Contents | read; write only when a Project Runner must create branches/commits | Read trees; Project Runner push |
| Pull requests | read/write | Draft PRs and review |
| Issues | read/write if task sync is enabled | Optional mapping |
| Checks | read/write | Display and attach evidence |
| Actions | read where status is required | Workflow status |
| Deployments | read only if displaying deployment state | Status only |
| Members | read only when an Organization enables team mapping | Optional |

## Webhooks

Verify signatures before parsing business data. Store delivery IDs. Enforce idempotency. Return quickly, persist the delivery, normalize, process side effects from the outbox.

Handle at minimum:

- `installation`, `installation_repositories`, `repository`, `push`
- `issues`, `issue_comment`
- `pull_request`, `pull_request_review`, `pull_request_review_comment`, `pull_request_review_thread`
- `check_run`, `check_suite`
- `workflow_run` if available and useful
- `release`

Forged signatures fail closed. Replays of the same delivery ID are no-ops.

## Repository connection

1. Authorized admin selects **Connect GitHub**.
2. Install or choose a GitHub App installation.
3. Display only repositories available to that installation.
4. Select one or more repositories (Free Project: up to 3).
5. Store the link and sync metadata.
6. Validate default branch and branch-protection status.
7. Optionally map GitHub issues to MULTIPLAYER tasks without silent overwrite in either direction.
8. Show synchronization health and last webhook receipt.

## Personal Runner Git

Prefer local contributor credentials:

- detect `git` and `gh`
- verify authentication locally
- clone or fetch
- for public projects without target-repo write access, create or use the contributor's fork
- create a branch with a deterministic safe name
- push through local credentials
- open a draft PR through `gh` or the GitHub API using local auth
- report only redacted command/output summaries to the platform

The hosted platform never receives the local GitHub token.

## Project Runner Git

A Project Runner may use a short-lived GitHub App installation token delivered through an encrypted execution lease. Scope it to the exact repository and minimum permissions, keep it only in memory, redact it from logs, and revoke/expire it promptly.

## PR review UI

Cache enough for conversation, commits, checks, files changed, split/unified diff, file tree, inline comments, review threads, approve/request-changes/comment when authorized, draft/ready status, mergeability and branch protection, plus linked task, pledge, run, and build slot.

Never pretend a review action succeeded before GitHub (or the mock) confirms it.

Default agent result: branch, commit, checks, **draft PR**. No auto-merge to a protected default branch. No automatic production deployment.

## Mock mode

When `GITHUB_MODE=mock`:

- installations and repositories come from seed fixtures (Neon Colony, LocalMind, etc.)
- webhooks are injected by a local script or test helper with a valid mock signature
- review actions persist to the cache only
- Personal Runner completion creates fixture PRs without calling api.github.com

See [ADR 0002](../adr/0002-github-source-of-truth.md) and [webhook reconciliation](../operations/webhook-reconciliation.md).
