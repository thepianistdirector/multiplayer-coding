# Auditor 09 — GitHub integration

**Area:** GitHub integration  
**Overall:** Mock-only stub. HMAC verify and draft-PR policy exist, but App install, live API, delivery persistence, reconciliation, runner tokens, and most UI surfaces are missing. Auto-merge and auto-deploy are correctly forbidden. GHUB-01–06 are largely unimplemented; GHUB-07 holds.

`docs/implementation-status.md` marks Phase 4 done. `.planning/REQUIREMENTS.md` still has GHUB-01..07 unchecked.

## Adapter completeness

`packages/github` is one file (~99 lines). Interface: `verifyWebhook`, `normalizeWebhook`, `createDraftPullRequest`, `listPullRequests`.

`GITHUB_MODE` is parsed and dropped. `defaultAdapters()` always `createGitHubAdapter({ mode: 'mock' })`. `mode` is stored, never branched. `assertProductionConfig` does not require GitHub App secrets.

`createDraftPullRequest` always sets `draft: true` and a fake GitHub URL. `nextNumber` is per-process, not idempotent.

`normalizeWebhook` reads `body.delivery_id` (GitHub does not put that on the payload) or `body.zen` or `` `${event}-${Date.now()}` ``. Real delivery IDs are `X-GitHub-Delivery`, never read.

Scenario A “runner opens a draft PR” is the **server** calling this mock after `completeSimulatedRun`, not local `git`/`gh`.

## Webhook / security

HMAC-SHA256 + length check + `timingSafeEqual`. HTTP handler reads raw body, then `x-hub-signature-256`. Forged → 401.

Handler returns `{ ok: true }` and stops. No `applyGitHubWebhook`. No persist of delivery IDs. Documented URL `POST /api/webhooks/github` does not exist. Actual: `POST /api/v1/github/webhook`.

Webhook secret hardcoded `'dev-github-webhook-secret'`. Env `GITHUB_WEBHOOK_SECRET` never passed in.

SQL has zero `github_*` tables. No reconciliation jobs.

## GHUB-03 / GHUB-04

Outbound payloads reject `githubToken`. Capability report only sends `git_available` and `github_cli_authenticated`. Those are the only `git`/`gh` process calls. No clone/fetch/fork/branch/push/`gh pr create`.

Project Runner installation token: types only. `issue_lease` always sets `encrypted_secrets: []`. TS domain lease has no encrypted-secrets field.

Two manifest schemas: TS vs Rust/edge.

## GHUB-05

`reviewPullRequest` writes `pr.state = 'approved' | 'changes_requested'` on the **local cache** and, on approve, moves the task to `DONE`. Never calls the GitHub adapter. Pull tabs are copy stubs. `repositoryId` in the URL is unused; list links pass `project.id`.

## GHUB-07

Holds. No merge or deploy implementation. Adapter forces `draft: true`. Rust policy/sandbox deny deploy/auto-merge. Health: `autoMerge: false`, `autoDeploy: false`.

## UI surfaces

| Route | Verdict |
| --- | --- |
| `/p/.../repositories` | Shell |
| `/p/.../pulls` | Thin real list from local cache |
| `/p/.../pulls/[repositoryId]/[pullNumber]` | Partial + fake review |
| `/p/.../previews` | Shell |
| `/p/.../releases` | Shell (seed release not rendered here) |
| Public project releases | Thin real |
| `/p/.../settings/integrations` | Shell |

Project nav has Pulls + Releases only. Repositories, previews, integrations are orphan routes.

## Forbidden behaviors

| Behavior | Present? |
| --- | --- |
| Auto-merge | No |
| Auto-deploy | No |
| Review shown as success before confirm | **Yes** |
| Platform invents PRs instead of runner git/gh | **Yes** |
| `GITHUB_MODE=live` silently still mock | **Yes** |
| Env webhook secret ignored | **Yes** |

## Gaps for plan

1. GHUB-01 — App install + least privilege + persist installations/repos/links.
2. Live adapter consuming `loadConfig().githubMode` and `GITHUB_WEBHOOK_SECRET`.
3. GHUB-02 — persist `X-GitHub-Delivery` + event, unique index, outbox, idempotent handlers. Align URL with runbook.
4. Reconciliation job + sync health on integrations.
5. Schema: documented `github_*` tables including `private.github_webhook_deliveries`.
6. GHUB-06 — deterministic fixtures; idempotent draft PR on `(repositoryId, head, taskId, runId)`.
7. GHUB-05 — `submitReview` on adapter; UI pending until confirm.
8. GHUB-03 — Personal Runner local git/gh draft PR. Stop opening PRs on the hosted mock for Personal Runners.
9. GHUB-04 — short-lived installation token in `encrypted_secrets` only.
10. UI: repositories, pulls, releases, integrations. Fix `repositoryId`.
11. Uncheck Phase 4 until the above exists. Keep GHUB-07 deny layers.
