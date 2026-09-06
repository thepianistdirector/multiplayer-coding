# Independent review — task review messages in Inbox

APPROVED for the frozen read-derived message surface; no actionable finding. Reviewed `/tmp/tanduna-task-review-messages.patch` (7 owned paths) plus `/tmp/tanduna-task-review-messages-wiring.patch` (3 thin shared paths), base `c2e7b350504cf37656a538e92153bcd826a83ef3`, in own isolated `/tmp/tanduna-task-review-messages-review`. Complete diffs, author handoff and existing linked plan/rendering/capability code read. No source modification by reviewer.

## Source and functional conclusions

Messages are projections of current durable CHANGES_REQUESTED/FAILED outcomes, filtered to the recorded submitting creator, PUBLIC projects and existing current task.create capability. PG uses the existing can_manage_task_publication predicate under the actor's ordinary pool; it matches project OWNER/ADMIN/MAINTAINER and org OWNER/ADMIN capability sources. A different maintainer does not receive the submitter's messages. No notification inserts, delivery, unread/read/archive state, review invocation, correction, approval or publication action is added.

Default10/max25 and limit+1 pagination bound returned records. Cursor uses submission timestamp and stable ID order; UI correctly says newest submissions first rather than newest completed reviews. PG performs one query, projecting frozen title/request binding and review/attempt metadata without loading the request's task snapshot. It does load the stored review JSON server-side before truncating previews; browser receives only the bounded DTO, not provider output transcript/full evidence. This is a row/result bound, not a claim of constant database execution cost. File mode scans its already-loaded projects/publications using existing capabilities, then sorts/slices.

Shared projection checks request ID, snapshot hash and textual-review scope. FAILED gets reason-specific technical copy and explicitly says it is not a content verdict. CHANGES_REQUESTED retains actual summary, first3 findings and total count;800-codepoint preview truncation is visible. Fixture findings remain labeled. Timestamp is the real attempt start with Review started label, or submission fallback with Submitted label; no completed/delivered timestamp is invented. Stable attempt identity/current durable state means ordinary retry removes the old terminal view until a new result arrives; late superseded attempt completion cannot manufacture another current message. Older publication versions remain explicitly described as history.

Existing Inbox triage/list behavior is independent: its original notifications remain when the added read fails, error versus empty page is distinguished, and retry is a full-load link. Review cursor navigation preserves notification filter/cursor query. Rendering escapes supplied text and uses a client presentation component receiving resolved plain DTOs. No model/provider instructions, migration, grants/RLS, private scope, service configuration or existing execution controls change.

## Material full-feedback navigation check

The link `/p/{slug}/proposals/{id}/tasks` is valid for the intended maintainer. Its existing page loads the exact saved publication; TaskWaveEditor renders both TaskPublicationWorkspace/Panel and TaskPublicationPlan. These show the complete findings, summary/limitations and task titles; FAILED details are rendered by the panel. proposal.decide used by that route has the same relevant combined project/org role coverage as task.create.

Independently verified actual production-build browser navigation with own synthetic12-plan file fixture. Each CHANGES_REQUESTED result has4 findings, with the fourth1,283characters. At1440px and320px with JavaScript, plus320px JavaScript-disabled:

- Inbox shows first3 findings/total4 and omits fourth, keeps the existing notification, has positive message-region bounds and no horizontal overflow.
- Keyboard Open saved plan and review reaches the actual linked route; every finding and the complete fourth finding are visible in main content.
- A technical-failure message reaches the actual saved timeout explanation.

PASS6 grouped navigation checks, page/console errors[]. Evidence `/tmp/tanduna-task-review-messages-review-evidence/browser.{cjs,json,log}` plus inbox screenshots; actual1440 screenshot visually inspected. Browser uses GET/navigation only. Own fixture seed `/tmp/tanduna-task-review-messages-review-seed.mjs`, copied/adapted from author's seed with4 findings rather than1; data `/tmp/tanduna-task-review-messages-review-data`, fixture IDs/session `/tmp/tanduna-task-review-messages-review-fixture.json`. All local synthetic results use a fake adapter, no provider invocation. Source remains exact frozen patches.

## Independent verification

Node22, unchanged offline frozen-lockfile dependencies:

```
pnpm --filter @multiplayer/server exec vitest run tests/task-review-messages.test.ts -t 'ordinary task review messages'
TEST_PG=1 TEST_PG_URL=postgres://postgres@127.0.0.1:55439/tanduna_review_messages_review_20260906 pnpm --filter @multiplayer/server exec vitest run tests/task-review-messages.test.ts -t 'ordinary task review messages'
pnpm --filter @multiplayer/web exec vitest run tests/task-review-messages.test.ts -t 'ordinary task review messages presentation'
pnpm --filter @multiplayer/server exec tsc --noEmit
pnpm --filter @multiplayer/web exec tsc --noEmit --incremental false
pnpm --filter @multiplayer/web build
git diff --check
git apply --reverse --check /tmp/tanduna-task-review-messages.patch
git apply --reverse --check /tmp/tanduna-task-review-messages-wiring.patch
```

PASS9 file,8 PG (1 expected file-only skip),5 web tests; both typechecks, build and diff checks. Existing Next ESLint plugin warning retained. Logs `/tmp/tanduna-task-review-messages-review-{file,pg,web,tsc,web-tsc,build}.log`. Fresh PG database created/migrated only through existing fixture helper; no new migration. Tests cover stored results/link/time/provenance, creator/current role/PUBLIC filtering, held stale attempt and retry, bounded traversal, malformed cursor/binding, no notification mutations, file persistence, and actual Inbox render retaining ordinary notifications after review read failure.

Root owns combined wiring integration, correction-draft author coordination, fresh integration evidence and release. No notification-delivery, live-refresh, immutable-attempt-history, production/user-validation or universal accessibility claim. No broad Auth/RLS/security/runner suite, source edits, provider/production/configuration mutation, new dependency, commit/push/deployment or delegation was performed.
