# Independent ordinary worker/retry review

Reviewed frozen artifacts as copied to /tmp/tanduna-codex-worker-independent from f66612b:
- /tmp/tanduna-codex-review-worker.patch (seven new files)
- /tmp/tanduna-codex-review-shared.patch
- /tmp/tanduna-publication-root-read-retry.patch (includes PG test finally cleanup)

No edits to subject/primary, providers, production, credentials, broad suites or delegated work.

## Findings requiring correction

1. **P1 — one full batch of ineligible creators permanently blocks the global review queue.** packages/server/src/pg/task-publication-worker.ts:81 selects the oldest rows with a fixed LIMIT, then line109 invokes the existing mutation as their submitting creator. The test at tests/pg/task-publication-worker.pg.test.ts:227 establishes that a creator whose task.create capability was removed yields an error before review and leaves the publication PENDING. Two such oldest records with default batchSize2 will be chosen every five-minute sweep; no later creator is ever selected. The worker catches and reports ERROR but neither the row nor selection position advances. Skipping eligible records beyond those errors within only the already-limited batch cannot solve this. Reuse existing eligibility semantics before consuming the batch or add explicit bounded/durable progress past these records; retain ordinary mutation checks. Add a regression with more than a batch of ineligible oldest records followed by a valid later creator and assert actual later progress across sweeps. This is ordinary queue availability, not a request to broaden controls or change roles.

2. **P2 — new root retry test does not typecheck.** packages/server/tests/task-publications.test.ts:143 assigns `{ ...reviewFixture(...), status: 'CHANGES_REQUESTED' }` where reviewFixture's declared return is the whole state union. TypeScript permits a possible PENDING/FAILED source missing terminal evidence/summary/etc, so TS2322 fails server typecheck. Narrow the fixture to PASSED/CHANGES_REQUESTED first (or give its helper an accurate terminal return type), then spread it. No test assertion needs weakening.

## Source assessment

Codex adapter structure is consistent with the supplied ordinary text-review contract: exact complete snapshot binding, requested model/effort, observedModel null, separate CLI run/timestamp/usage fields, structural output validation, fixture process evidence excluded from provider pass, version mismatch/nonzero/unknown events/timeouts fail without fabricated verdict. It invokes directly in an isolated temporary directory with schema and stdin, cleans it up, and does not invoke task content. No model fallback is introduced.

Read actual installed `codex exec --help` without model invocation: flags used are present, including ignore-user-config, ignore-rules, strict-config, ephemeral, output-schema and JSON. Checked the supplied version-tagged config schema artifact /tmp/tanduna-codex-01534-config-schema.json: all33 selected feature keys present, referenced complex feature schemas accept boolean, main overridden keys present. This is configuration/source evidence, not successful live parsing or authentication. Official https://learn.chatgpt.com/docs/non-interactive-mode was opened and supports JSON event names, usage structure, output schema and saved-login behavior. Actual authenticated text probes and actual persisted provider evidence remain root requirements before activation. No provider execution occurred during this review.

Root retry/read runtime code has no additional finding: expected FAILED is compared inside the existing file publication write phase and inside the PG row lock before reservation/mutation, preserving newer non-FAILED states. Publication marker lookup happens after the existing scoped proposal read; it does not itself assert review pass. PG test fixture adapter is removed in finally in the reviewed patch.

## Independently reproduced checks

Using Node22 PATH:
- `pnpm --filter @multiplayer/server exec vitest run tests/task-publication-codex.test.ts tests/task-publication-worker.test.ts -t 'ordinary Codex task publication review|ordinary scheduled task publication worker'`: **40 PASS** (30 +10).
- `pnpm --filter @multiplayer/server exec vitest run tests/task-publications.test.ts -t 'requeues only the expected failed review|returns the bound publication marker'`: **2 PASS**,16excluded.
- `pnpm --filter @multiplayer/server typecheck`: **FAIL**, TS2322 described above; no other errors reported.
- Six PG worker and new PG retry cases: **not run here**, inherited socket restriction. Author/root PG evidence is separate.

Decision: hold worker activation for finding1 and actual configured runtime/provider evidence; root retry source is otherwise approved once its test typing is corrected and typecheck passes.

## Final correction review

Applied exact /tmp/tanduna-codex-review-queue-progress.patch to isolated review copy and exact root fixture narrowing shown in frozen source. Existing project and org capability functions derive the eligible role sets; SQL checks either membership with those roles before FIFO LIMIT. Existing actual mutation still checks current capability and attempt. This resolves finding1; the added PG regression with two older ineligible creators and a later eligible creator exercises real mutation/terminal persistence and verifies excluded rows remain PENDING. No role or permission changes were introduced. Reviewed mapping against existing projectOrgCapabilitiesPg/requireCapPg only for ordinary queue equivalence.

Root fixture now discriminates reviewFixture.status === PASSED before constructing CHANGES_REQUESTED. Independent server typecheck PASS. Finding2 resolved. Exact two file tests rerun after correction.

Final source decision: APPROVED for root integration and authorized actual CLI text probes. Scheduling/production eligibility still requires root's passing PG7 and actual authenticated process/persisted evidence; no such runtime claim is made here. This leaf did not invoke a provider or connect PG.
