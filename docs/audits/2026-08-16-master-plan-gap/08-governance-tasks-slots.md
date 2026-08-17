# Auditor 08 — Governance / proposals / tasks / slots

**Area:** Governance / proposals / tasks / slots  
**Overall:** PARTIAL. Domain state machines and the vote-does-not-run invariant are real; proposal revisions, task graph/board, DONE evidence, contribution-mode default, and SQL/transactional slot quota are not. PROP-02 and SLOT-02 are the only items close to verified.

Persistence is a JSON file, not the documented Postgres system of record.

## Requirement verdicts

| ID | Verdict | One-line |
| --- | --- | --- |
| PROP-01 | PARTIAL | Detail page labels four dimensions; two are static copy |
| PROP-02 | VERIFIED_DONE | `vote()` only writes a ballot. No dedicated test |
| PROP-03 | PARTIAL | Domain table complete; server uses 2 transitions; vote/decision do not persist revision |
| TASK-01 | PARTIAL | Status enum + AC strings + list. No deps/labels/assignments/board |
| TASK-02 | PARTIAL | Hash + invalidate path works and is tested. No revision history table; no edit UI |
| TASK-03 | MISSING | `DONE` is set on PR approve with no evidence or authorized reason |
| SLOT-01 | PARTIAL | Quota-consuming set is correct. Only `QUEUED→ACTIVE` is applied. Home meter counts `ACTIVE` only |
| SLOT-02 | VERIFIED_DONE | Free = 5; sixth blocked; Capacity Pass unlocks |
| SLOT-03 | PARTIAL | Check-then-insert is sync in one process. No SQL transaction / advisory lock |
| MODR-02 | MISSING | `REQUEST_TO_BUILD` exists only in docs |

## State machines

Domain tables in `packages/domain/src/state-machines.ts` match `docs/product/state-machines.md`. No dedicated machine test suite.

### Proposal

Used: `DISCUSSION → VOTING → DECIDED_*`.  
Not used: DRAFT, DEFERRED, IMPLEMENTING, DELIVERED, SUPERSEDED, CANCELLED.  
`createProposal` starts at `DISCUSSION`. Converting to a task does not move status to IMPLEMENTING.  
`Proposal.revision` is a counter that never increments. No `proposal_revisions` table. SQL has **no `proposals` table**.

### Task

Status only moves as a side effect of simulated run + PR approve. No public `transitionTask` API for humans. `DONE` not modeled with evidence.

### Build Slot

Constructor trick: `transitionBuildSlot('QUEUED','ACTIVE')` without persisting `QUEUED`. No APIs out of ACTIVE. Quota check is in-process, not a SQL txn.

### Pledge

Server path: `OFFERED → ACCEPTED → LEASED → RUNNING → COMPLETED` plus `INVALIDATED` on hash change. No tests of illegal pledge transitions.

## PROP-01 / PROP-02 / PROP-03

Four labeled panels on detail: sentiment (live yes/no), decision (raw status), resources (hardcoded “No credits pledged yet”), readiness (static warning + create task).

`vote()` only upserts a ballot. Does not call acceptPledge, activateBuildSlot, or merge. Copy is correct. No test asserts “casting a vote does not create a run.”

## TASK-01 / TASK-02 / TASK-03

List + AC bullets + revision hash + pledge form. No board, deps, labels, assignments.

`updateTask` always `revision += 1`, new hash, invalidates pledges, revokes unused leases. `executionRelevantChanged` is **never called**. Scenario B / property tests cover the core invariant.

`reviewPullRequest`: if approved and task is `IN_REVIEW`, `DONE` with no evidence. Scenario A treats that as success.

## SLOT-01 / 02 / 03

Quota-consuming states match spec. Builds overview uses the same set. Project home counts only `ACTIVE`. SLOT-02 verified in Scenario D. SLOT-03 is single-process sync, not “one transaction or advisory lock.”

## MODR-02

Zero implementation hits for `REQUEST_TO_BUILD` / `contribution_mode`. Informal similarity: `MEMBER` lacks `run.start`, so strangers cannot pledge until granted BUILDER.

## UI vs 29.5–29.8

- 29.5 PARTIAL — four sections, yes/no vote, convert-to-task. Missing comments, options, eligibility, history, audit.
- 29.6 STUB/PARTIAL — list/detail only.
- 29.7 STUB — inline form with fake `sig:${user.id}:${taskId}`. Not the 8-step modal.
- 29.8 PARTIAL — quota meter + activate. Resources page unused copy.

## Tests

Strong: TASK-02 core, SLOT-02.  
Untested: vote ≠ run, illegal transitions, revision on vote/decision, DONE evidence, concurrent slot over-allocation, REQUEST_TO_BUILD.  
E2E: landing/explore only.

## Gaps for plan

1. Proposal persistence (revisions, options, votes with revision_id, decisions, resource summaries).
2. Proposal machine wiring including IMPLEMENTING on convert-to-task.
3. PROP-01 data + 29.5 UI.
4. PROP-02 test.
5. Task graph (TASK-01) + board + status API.
6. TASK-02: persist history; call `executionRelevantChanged`; edit UI warning.
7. TASK-03: DONE only with evidence or authorized reason.
8. Slot workstream + fix home meter to count ACTIVE|PAUSED|IN_REVIEW.
9. SLOT-03 SQL lock + concurrency test.
10. MODR-02 contribution_mode default REQUEST_TO_BUILD.
11. 29.7 real pledge modal + runner signature.
12. SQL vs file store for all of the above.

**Do not regress:** `vote()` isolation; `hashTaskRevision` + invalidate; scenario B; free-5 / Capacity Pass; `QUOTA_CONSUMING_SLOT_STATES`.
