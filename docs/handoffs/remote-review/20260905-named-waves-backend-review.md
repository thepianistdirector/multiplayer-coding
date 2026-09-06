# Named publication waves — independent backend review

Decision: APPROVED for integration of the frozen backend patch, conditional on root updating the frozen review service before enabling version 2 submissions and completing the matching web/runtime release checks. No blocking source defect found.

Subject: `/tmp/tanduna-named-waves-backend.patch`, 17 paths against `191ded4`. Applied independently in `/tmp/tanduna-named-waves-independent`. Read the frozen design and web contract. No primary, release, or author source edited.

## Material conclusions

- Version 1 retains its exact root/task shape. The V1 construction path returns before adding wave fields; version-specific reconstruction omits waves for V1. The existing canonical/hash functions are unchanged. The fixed baseline digest test passes, as do ordinary V1 submission/readback and populated-upgrade hash/readability checks. No stored request is rewritten or backfilled.
- Version 2 adds exact root waves and exact task waveId fields. Validation rejects unknown/duplicate IDs, unknown assignments, noncontiguous/out-of-order groups, empty named waves, untrimmed/empty/overlong names and unexpected fields. Existing dependency reference checks remain. Wave IDs/names/group order, task assignment/order and dependencies are all inside the existing hashed snapshot. Cycles remain reviewable planning content, not inferred execution readiness.
- Durable preparation is scoped to one existing poll. New wave IDs are generated on draft save; saved IDs must belong to that current draft. Normalization clones input, limits names/waves/tasks, and rejects duplicate assignment/dependency rows, unavailable tasks and invalid option selection before mutation. Empty named groups remain editable but cannot be submitted.
- File save compares the current revision and mutates synchronously after its awaited capability call. File submit snapshots draft input and rechecks expected revision after awaited submission/hash work immediately before committing the immutable publication. Two competing saves and save-versus-submit produce one winner. Caller-owned objects and returned draft objects do not mutate persisted state by reference.
- Postgres save and submit acquire the same existing poll row lock. Draft revision reads, eligibility checks, task row locks and write/publication creation occur inside that transaction. Passing its transaction into the existing submit implementation avoids a second transaction/pool checkout; standalone V1 submission retains its original wrapper. Task ordering for locks is deterministic. Existing publication/task guards continue to resolve competing plan submissions.
- File mutations retain the ordinary host `saveApp` contract. They update memory; the web action must await saveApp before claiming persistence. Existing persistence serializes the whole database including the added collection, and hydration initializes absent collections to empty without altering old requests. The new draft path does not reuse or weaken the separately staged review-terminal mechanism. A failed file save must remain an error in the UI; this patch does not promise in-memory rollback or transactional disk behavior for ordinary mutations.
- Migration 0038 is additive: new table/index/narrow ordinary content policies and an immutable-after-submission update trigger. Existing publication requests/tasks are untouched. The migration runner applies it once and repeats cleanly; the independent populated-upgrade test preserves complete old task/publication rows and V1 hash/readability. No broad control investigation was performed.
- Frozen wave summaries and Markdown briefs derive names/position exclusively from the immutable publication snapshot. Legacy/V1/unassigned tasks return null, never an inferred wave. Submitted-draft readback remains maintainer preparation; it does not become mutable public metadata.
- The existing review host validates the shared versioned request and forwards the complete frozen V2 JSON with the same request/hash binding. The focused Codex fixture test preserves fixture evidence and cannot count as actual provider approval. No source model/provider change is included.

## Independently reproduced

Node 22.23.2; locked offline install, no dependency/version changes:

- `pnpm --filter @multiplayer/server exec vitest run tests/named-waves.test.ts -t 'ordinary named-wave'`: 10/10 PASS (8 lifecycle + 2 compatibility).
- `TEST_PG=1 ... pnpm --filter @multiplayer/server exec vitest run tests/named-waves.test.ts tests/pg/named-waves-upgrade.pg.test.ts -t 'ordinary named-wave'`: 10 PASS, 1 intentional file-only skip (9 named-wave tests + populated upgrade 1). Own disposable database `tanduna_waves_independent_20260905`; upgrade test creates/removes its own subordinate database.
- `pnpm --filter @multiplayer/server exec vitest run tests/task-publication-codex.test.ts -t 'accepts a version2 named-wave snapshot with bound fixture evidence'`: 1 PASS, 37 unselected tests skipped; no real CLI/model/provider invocation.
- `pnpm --filter @multiplayer/server exec tsc --noEmit`: PASS.
- `git diff --check`: PASS.

## Required integration/runtime follow-through

1. Update the separately frozen reviewer service to this reviewed V2 parser before enabling V2 submissions. An old V1-only worker is an operational incompatibility despite a successful web build.
2. Integrate shared files via normal hunks into the current release, preserving later QA09/MCP claim behavior and QA22 pagination.
3. QA22's new SQL `pagePublications` constructs summaries manually. It must add frozen-wave extraction if wave metadata is shown in the workspace list; existing task detail/getter paths already use the shared helper. This is a cross-candidate integration item, not a defect in this frozen base.
4. New web actions must await saveApp before reporting success and retain user inputs on revision conflicts/transport failures. Root owns actual editor, saved/reloaded plan, submitted/frozen display and public brief consistency at target widths.
5. No build/browser/live provider or production result is claimed by this backend review. All actual provider/service activation, migration/deploy and integrated runtime evidence remain root-owned.
