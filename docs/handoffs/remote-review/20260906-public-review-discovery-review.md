# Independent review — public-entry review discovery

APPROVED for bounded public-entry discovery; no actionable source/ordinary functional finding. Frozen three-path `/tmp/tanduna-public-review-discovery.patch`, base `df88266613a1c5d9bd53b485d077467806449431`, applied in own isolated `/tmp/tanduna-public-review-discovery-review`. Complete source/test diff and author handoff reviewed. This does not activate a service or prove production-wide queue coverage/latency.

## Findings and scope

- New public_entries scope uses the existing application pool for already-readable PUBLIC project/entry/member metadata. Discovery selects distinct publication/project identifiers and one current task.create project-member context; no pending task text or request snapshots are loaded in this scan. No grants, RLS policies, migrations, service-pool write, credential/account route or model setting is changed.
- Exact metadata is then read under that ordinary maintainer context to identify the recorded creator, and again under the recorded creator with current PUBLIC visibility/task.create and due-state checks. Only the creator is retained for review. A final metadata check happens just before the existing app.reviewTaskPublication(creator,id) wrapper. This preserves existing snapshot binding, attempt CAS and terminal persistence, and never substitutes the discovery member as the review actor.
- Submitted entry metadata alone does not mean a review is due. Existing isTaskReviewDue requires submitted publication plus pending or expired-running review. Failed/reviewed/rejected/currently running entries are skipped. Unexpected errors are not converted into an empty global queue; cursor progress or worker ERROR behavior is retained.
- ScanLimit defaults25 and is restricted1–25, review batch remains1–10, keyset order uses C collation. At most one candidate page and an optional empty-suffix wrap query occur per sweep. The cursor advances only for visited rows, before due checks/provider invocation; filling the batch leaves unvisited rows for the next sweep. Per-candidate metadata reads and returned rows are bounded, though total database execution cost is not proven constant.
- Host cursor contains only version and last publication ID, is validated, written through unique temporary file and atomic rename, and surfaces malformed/read/write failures. It requires one scheduler writer as documented. A crash after checkpoint may defer a pending record until the next rotation; it does not remove that record. This is rotating selection, not global FIFO, exactly-once provider execution or a five-minute completion guarantee.
- Existing explicit-project and platform-public host function bodies independently compared byte for byte against base: unchanged. Script retains those scopes and selects the new one only with explicit public_entries plus absolute cursor file. No scheduler is installed or started here. Batch/timeout defaults remain unchanged; root must supply its approved operational values separately.
- Documented coverage limits are accurate: discovery needs an eligible project-member context; exceptional org-only projects with no such member are not universally covered. Recorded creators who lose task.create are skipped. Visibility is rechecked immediately before the existing wrapper, with no new long-lived lock or claim of recalling an in-flight provider after a later visibility change.

## Independent checks

Node22, existing unchanged frozen-lockfile offline dependencies. Exact commands:

```
TEST_PG=1 TEST_PG_URL=postgres://postgres@127.0.0.1:55439/tanduna_discovery_review_20260906 pnpm --filter @multiplayer/server exec vitest run tests/pg/task-publication-discovery.pg.test.ts -t 'ordinary public entry task review discovery'
pnpm --filter @multiplayer/server exec vitest run tests/task-publication-worker.test.ts -t 'ordinary scheduled task publication worker'
TEST_PG=1 TEST_PG_URL=postgres://postgres@127.0.0.1:55439/tanduna_discovery_review_20260906 pnpm --filter @multiplayer/server exec vitest run tests/pg/task-publication-worker.pg.test.ts -t 'selects only the explicitly scoped pending or expired records with a bounded query|keeps disabled provider records pending on a worker sweep'
pnpm --filter @multiplayer/server exec tsc --noEmit
node --check scripts/review-task-publications.mjs
git diff --check
git apply --reverse --check /tmp/tanduna-public-review-discovery.patch
```

PASS8 discovery +10 ordinary worker +2 selected prior PG cases,5 intentionally unselected in the last file; server typecheck, script syntax and diff checks PASS. Logs `/tmp/tanduna-public-review-discovery-review-{pg,worker,existing-pg,tsc}.log`. PG runs were sequential and used only the new named task-local database. The discovery fixture exercises actual app_user metadata context and ordinary wrapper persistence with a fake bound FAILED reviewer; no actual provider called or plan voted/published. Tests include creator-context identity, cursor batch/restart/wrap, stale entries, visibility/capability changes, unselected refusal, bad cursor/write failure and progress after a review error.

Root owns combined Low/default adapter configuration, production read-only preflight using a distinct cursor, explicit operational settings, single timer writer, service activation and actual review evidence. No broad Auth/RLS/security/runner suites, private/production data or configuration, provider invocation, account change, source edits, new dependency, primary mutation, deployment or delegation occurred. No product/browser build claim is made for these worker-only paths.
