# QA09 explicit chosen poll option — independent review

**APPROVED. No blocking findings.**

Reviewed frozen14-file `/tmp/tanduna-qa09-poll-choice.patch` against bd52f0e in isolated `/tmp/tanduna-qa09-independent`. Subject and primary were not edited. Only reviewer-local linked-test assertions were added for extra evidence; those are not implementation changes or an integration patch.

## Findings and behavior

Migration0037 adds one nullable approved_option_key column and does not infer historical choices from ballots, advice or linked publications. File hydration and PG mapping normalize absent values to null. The populated0036 upgrade test passed and verified existing proposal/option contents unchanged, with null choice after normal migration and repeated migration execution. Apply0037 before deploying decision writes; old code can ignore the extra nullable column.

New comparison approvals require an explicit existing alternative. Rejection stores null. Older yes/no API approval calls without a key retain a compatible unknown result rather than manufacturing a choice. The web requires an explicit selection for every new approval. Recorded choice is presented separately from tally/advice and remains unchanged on a later attempted different decision.

PG decision validation and save run under the existing proposal row lock. Linked task-publication approval retains exact reviewed-option validation and existing publication/snapshot semantics. The suspected first-linked-approval early-return bug was ruled out: decideTaskPublication updates the publication record/entries, not proposal.status; the first VOTING decision continues to write approvedOptionKey. Already-decided linked retries return the saved proposal without retroactively backfilling a historical unknown choice. Independent added assertions confirmed both returned and reread selected keys in file and PG fresh linked approvals.

Task conversion rereads the scoped current proposal view and rejects non-approved, linked-publication, unknown-comparison or missing-option requests before createTask/save. Its draft preserves saved proposal body and selected option label/key/explanation, fences that selected text, and leaves acceptance criteria, repository/base commit, paths, validation commands, execution permissions and artifact unset for maintainer authorship. Historical unknown binary conversion explicitly labels the absent choice. No outcome is inferred from votes or AI recommendations.

Integration: QA09's pg/governance hunks affect imports and proposal mapping/create/decision only. Preserve the already-integrated QA21 getTaskWorkBrief selected-repository getter hunk and import; do not overlay the whole file.

## Independently reproduced evidence

Node22 and locked offline dependencies:
- Server `tests/proposal-decision.test.ts -t 'ordinary recorded poll decision'`:3PASS.
- Server `tests/task-publications.test.ts -t 'publishes only after matching reviewed-option approval'`:1PASS.
- PG `tests/pg/proposal-decision.pg.test.ts -t 'ordinary recorded poll decision pg'`:3PASS including populated0036 migration.
- PG `tests/pg/task-publications.pg.test.ts -t 'uses a provider-shaped local transcript to expose voting'`:1PASS.
- Web `tests/proposal-decision.test.ts -t 'ordinary recorded poll decision web'`:7PASS.
- Server typecheck and web `tsc --noEmit`:PASS.
- Added reviewer-local returned/readback selected-option assertions to the existing linked file/PG cases and reran exact tests:1PASS each.

All Vitest commands used `pnpm --filter PACKAGE exec vitest run FILE -t PATTERN`; no broad suite was dispatched. Own database `tanduna_qa09_independent_20260905`, localhost55439. The migration test creates/drops only its uniquely named disposable upgrade database. No shared/production records, provider calls, account changes, paid routes or delegation.

No browser/production-build rerun by this reviewer. Author build and root runtime evidence remain separately attributed; root owns final three-width selector/readback/draft flow and release checks.
