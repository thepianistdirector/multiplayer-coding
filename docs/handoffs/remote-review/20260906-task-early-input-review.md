# Task early-input preservation independent review

APPROVED — no actionable source finding in the bounded patch.

Reviewed frozen `/tmp/tanduna-task-early-input.patch` against `f67ee393735ec01d299910ab90c84367e6d554b9`, in clean isolated `/tmp/tanduna-task-early-input-review`. Exactly one product file changes: `apps/web/components/tanduna/TaskCreateForm.tsx` (5 insertions, 8 deletions). No primary or author edits.

The correction removes the independent empty controlled-value state and makes ordinary input/textarea values browser-owned using `defaultValue`. An update caused by later typing can no longer apply stale empty React state to fields typed before hydration. The initial server-rendered values remain empty as before; no extra field normalization is introduced.

Error recovery retains the existing monotonically incremented `responseNumber` form key. Every completed invalid/rejected/uncertain response remounts fields from that response's complete submitted `state.values`; thus React's form reset does not turn recovered inputs into empty fields. The state union guarantees values for each non-idle response. Field disabling while pending, summary focus, field errors, lengths, hidden slug, guarded transport handling, duplicate-risk wording and link to check saved tasks remain unchanged. Framework redirects still propagate through the existing guard, and success still waits for server persistence before redirecting. There is no separate local controlled state left to disagree with the returned draft.

Independent command (existing Node22, frozen offline dependencies):

`pnpm --filter @multiplayer/web exec vitest run tests/task-create-form.test.ts -t 'task creation|created task and downloaded brief'`

5 tests PASS at 2026-09-06 03:11 UTC: required fields, authored scope/criteria, connection-failure text preservation, oversize input without truncation, and created-task/downloaded-brief consistency. `git diff --check` PASS.

Inspected root's actual baseline evidence `/home/codex/tanduna-handoff/task-early-input-baseline.json`: title/goal nonempty before hydration, both empty afterwards, no page errors. The focused tests exercise data/recovery helpers rather than browser hydration; they alone do not prove the early-input regression fixed. Root owns the real blocked-chunk -> early typing -> hydration -> later typing comparison and failed-request/success PostgreSQL browser proof on the built candidate. That runtime gate remains required.

The existing action-wrapper/native submission pattern is byte-for-byte unchanged; this review does not newly claim full JavaScript-disabled form support. No build/deployment/provider call, database mutation, dependency addition, broad suite or auth policy change was performed by this reviewer.
