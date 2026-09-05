**QA audit — proposal analysis, polls, voting power, and decisions**

Source: `f66612bcb2eec9b868a0d1a4955cbfd0cba6feba` (detached HEAD). Findings concern this candidate snapshot; production behavior was not verified. No source edits or production requests were made; owner and campaign records were untouched.

**Findings**

1. **P1 — Linked-task polls cannot be approved through the proposal page.**  
   **Observed source:** [decideAction](/home/codex/tanduna-work/qa/20260905T210408Z-05-polls/apps/web/app/p/[projectSlug]/proposals/[proposalId]/page.tsx:90) submits only the approval boolean. The [publication decision handler](/home/codex/tanduna-work/qa/20260905T210408Z-05-polls/packages/server/src/pg/task-publications.ts:433) requires the reviewed option key. The file backend has the same requirement. The page catches the resulting `INVALID_INPUT` and displays a misleading “proposal changed” notice.
   
   **Reproduction to run locally:** With a linked publication whose review passed and poll is `VOTING`, click **Approve**. Source predicts rejection on every attempt, including after reload. This was not runtime-reproduced, and no real provider review was invoked.
   
   **Proposed fix:** Show the reviewed option explicitly and submit its key; distinguish invalid selection from stale state. **Acceptance:** Approval records the decision and publishes exactly the reviewed task set; incorrect or missing selection gives an actionable error without changing state.

2. **P2 — Ordinary comparison polls cannot record which alternative was approved.**  
   **Observed source:** The page provides generic Approve/Reject controls. [Proposal persistence](/home/codex/tanduna-work/qa/20260905T210408Z-05-polls/packages/server/src/models.ts:294) contains status and advisory but no selected decision option. For ordinary proposals, the server updates only status. [Task conversion](/home/codex/tanduna-work/qa/20260905T210408Z-05-polls/apps/web/app/p/[projectSlug]/proposals/[proposalId]/page.tsx:105) copies the proposal title/body with generic acceptance criteria.
   
   **Reproduction to run locally:** Create competing alternatives with their implementation details in option explanations, open voting, then approve. Reload: the decision says “Approved by a maintainer” without identifying an alternative. Creating a task omits those option explanations.
   
   **Inferred impact:** Contributors cannot distinguish the maintainer’s chosen implementation from the tally leader or recommendation, which the interface correctly treats as separate.
   
   **Proposed fix:** Persist and display an explicit selected option for comparison-poll approval, and carry its context into task creation. **Acceptance:** A maintainer can choose an alternative independently of the tally/advisory; reload and the resulting task retain that choice.

**Commands and results**

| Command | Result |
|---|---|
| `pnpm --filter @multiplayer/web exec vitest run tests/poll-analysis-draft-review.test.ts -t 'transfers only selected\|keeps explicit zero\|rejects a different saved revision'` | **AUTOMATED PASS:** 3 passed, 3 skipped |
| `pnpm --filter @multiplayer/web exec vitest run tests/proposal-analysis-form.test.ts -t 'keeps unknown distinct\|requires complete saved recommendation\|rejects stale revision'` | **AUTOMATED PASS:** 3 passed, 8 skipped |
| `pnpm --filter @multiplayer/web exec vitest run tests/poll-analysis-host.test.ts -t 'is disabled by default\|returns a review draft\|preserves typed'` | **AUTOMATED PASS:** 3 passed |
| `pnpm --filter @multiplayer/server exec vitest run tests/structured-polls.test.ts -t 'round-trips metadata\|keeps new positional\|hydrates old'` | **BLOCKED:** startup `EROFS` writing `.vite-temp`; no tests executed |
| `pnpm --filter @multiplayer/domain exec vitest run tests/governance.test.ts -t 'normalizes legacy\|validates structured\|computes deterministic\|rejects contribution'` | **BLOCKED:** startup `ENOENT` creating `.vite-temp`; no tests executed |

**Verified behavior and limits**

- Nine focused web tests passed: selected analysis transfer, stale revision rejection, unknown versus explicit zero, recommendation validation, disabled host behavior, and injected draft/failure handling.
- Source implements frozen role/tenure weights, component/total caps, ballot replacement, idempotent opening, analysis freezing, and separate tally/advisory/decision presentation. Contribution weight is explicitly unavailable. These server behaviors were **source-inspected**, not runtime-verified here.
- The analysis host remains disabled by default. Fixture tests do not establish available production generation or recommendation quality.
- **NOT TESTED:** browser rendering, production, PostgreSQL execution/concurrency, full transition coverage, and end-to-end decision/task handoff. No security investigation or broad Auth/RLS/runner testing was performed.
- Tracked source remained unchanged. The next bounded check should exercise the decision page against a disposable linked-publication fixture after its option-key wiring is corrected.