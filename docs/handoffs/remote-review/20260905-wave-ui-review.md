# Named-wave UI — independent review

Decision: APPROVED for root integration and Postgres/browser verification. No blocking source defect found. Production readiness and actual provider results are not established by this UI review.

Frozen subject `/tmp/tanduna-wave-ui.patch`: 16 apps/web paths from author base a26ab60. Applied as normal hunks to committed d269633 (current R15 plus reviewed wave backend/list/QA22) in `/tmp/tanduna-wave-ui-independent`. No author, primary or release source edited.

## Material review

- The plan route uses the existing scoped poll/draft/publication reads. Eligible choices are explicit unclaimed DRAFT tasks; initial task links preselect only a new plan. Existing saved preparation opens intact. The task page directs maintainers into poll-local durable preparation instead of the older unsaved multi-task form.
- Editable plan state remains local until save. Save strips client-only keys, sends expectedRevision and retains returned server wave IDs/normalized content. The action awaits saveApp before confirmation/revalidation. New-wave/group moves, task assignment/order and dependency removal preserve the intended plan semantics without deleting tasks.
- Submit requires clean saved content, complete groups/options/tasks and explicit confirmation. Its payload contains proposalId + expectedDraftRevision only; it never saves current unsaved input as part of submission. Acknowledged submission immediately locks editing. Confirmed readback checks publication ID and snapshot hash before refresh; an unconfirmed submit requires explicit status reload before more editing.
- Save/reload failures and revision conflicts keep local content. Dirty replacement reload requires explicit consent. Failed reload does not apply returned defaults or overwrite the plan. The focused alert receives keyboard focus. Pending controls plus a synchronous busy ref prevent overlapping UI operations. Async completion checks unmount state.
- The submitted workspace preserves existing running/failed/disabled/fixture review behavior. Successful matching publication reads also update the enclosing frozen-plan content; no extra provider invocation or review activation is introduced by the new editor.
- Frozen V2 group names/ordering/assignment come from immutable snapshot/summary only. V1 and legacy remain explicitly Unassigned. Ordinary voters get full read-only instructions without unpublished task links; published roadmap cards can link to published briefs. Task summary, public facts and frozen plan share frozen names/position, with QA22's separately reviewed summary projection retained by this integration baseline.
- Public roadmap uses bounded published plans, separate numbering per poll, Older/Latest navigation and truthful empty continuation/reset messages. Every cursor page offers Latest plans. It invents neither a total count nor a global wave sequence or completed work.
- Guide change accurately describes saved preparation, saved-revision submission and the distinction between voter-readable reviewed plans and public tasks after approval. Existing service activation wording is outside this narrow paragraph and root should keep it aligned with its actual rollout evidence.

## Independent evidence

Node22.23.2, frozen offline dependency install:

`pnpm --filter @multiplayer/web exec vitest run tests/task-wave-editor.test.ts tests/task-wave-actions.test.ts tests/task-wave-roadmap.test.ts tests/task-publication-ui.test.ts tests/task-publication-recovery.test.ts tests/task-publication-wiring.test.ts -t 'named wave preparation UI|named wave server actions|published wave roadmap recovery|ordinary task publication presentation|ordinary publication UI recovery|ordinary task publication web wiring'`

Result: 37/37 PASS across six exact files (6 editor, 4 actions, 2 roadmap, 7 publication presentation, 5 recovery, 13 wiring).

`pnpm --filter @multiplayer/web exec tsc --noEmit`: PASS.
`git diff --check`: PASS.

Inspected author handoff/browser report and visually inspected editor-320.png: controls/text fit the viewport, grouped assignment and reorder controls are clear. Author evidence reports production-style file runtime at1440/390/320, real two-tab stale revision with retained text, explicit reload replacement and a deliberately aborted save followed by successful retry. Zero unexpected errors; one expected deliberate transport failure. These are author runtime results, not this reviewer's rerun. Synthetic public V1/V2 rendering fixtures are explicitly identified and not actual model evidence.

## Root follow-through and limits

- Complete integrated Postgres/browser proof, including the already prepared actual-provider publication and public plan/brief agreement. UI cases should include uncertain submit readback and actual stale-save recovery.
- Migration0038 and the reviewed V2 service must precede enabling these submission controls. This review changes neither.
- Preserve newer MCP/setup/guide/pagination source using normal diffs. The author clone is older than the integrated review baseline.
- Draft selector still uses the old full task query; this is not a 1,000-task editor stress or whole-platform pagination claim. Unsaved changes survive ordinary operation failures but not an explicit replacement reload or leaving the page.
- No independent build/browser/provider/production run or broad Auth/RLS/security suite was performed in this review. Root owns the release and live results.
