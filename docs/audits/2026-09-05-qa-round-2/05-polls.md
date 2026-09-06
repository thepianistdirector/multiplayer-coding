**QA audit — source `369ccca742fd18600904cc8d40ebc78aee34c754`**

Read-only review; checkout remained clean. No production records changed. Primary `.planning/STATE.md` at 22:52 UTC identifies this commit as deployed R15 and R16 as unshipped. Deployment identity is reported state, not independently verified here.

**Findings**

1. **P2 — Legacy polls incorrectly discourage prospective voters.**  
   [VotingPower.tsx:82](/home/codex/tanduna-work/qa/20260905T230309Z-05-polls/apps/web/components/tanduna/VotingPower.tsx:82) tells every nonmember viewing an open poll: “Only members on the frozen roster vote … Join for the next one.” Legacy equal-weight polls have no frozen roster; the [vote implementation:1097](/home/codex/tanduna-work/qa/20260905T230309Z-05-polls/packages/server/src/app.ts:1097) applies snapshot exclusion only to `SNAPSHOT_WEIGHTED`.
   - **Reproduction:** View an open `LEGACY_EQUAL` poll as a signed-in nonmember. The message discourages joining for this poll, although joining with an eligible role permits voting.
   - **Evidence:** Source-confirmed mismatch; legacy backend compatibility test passed. This exact browser scenario and production exposure were not tested.
   - **Proposed fix:** Pass legacy mode into the standing presentation and offer “Join to vote” for legacy polls.
   - **Acceptance:** Verify legacy join→vote counts one ballot at weight one; snapshot polls continue explaining that late joiners cannot vote.

2. **P3 — Analysis documentation understates implemented integration.**  
   [tanduna-poll-analysis.md:3](/home/codex/tanduna-work/qa/20260905T230309Z-05-polls/docs/product/tanduna-poll-analysis.md:3) says no interface consumes the route; line 48 still lists review/save UI integration as pending. [ProposalAnalysisForm.tsx:112](/home/codex/tanduna-work/qa/20260905T230309Z-05-polls/apps/web/components/tanduna/ProposalAnalysisForm.tsx:112) already mounts generation and selective draft review.
   - **Evidence:** Observed source/document contradiction; six selective-transfer tests passed.
   - **Proposed fix:** Document the implemented interface separately from the disabled provider.
   - **Acceptance:** Documentation describes selective review, revision checks and explicit saving without claiming live generation.

**Automated evidence — 25 passed; 3 excluded by patterns; no failures**

Each row used exactly:
`pnpm --filter PACKAGE exec vitest run FILE -t 'PATTERN'`

| Package | File | Pattern | Passed |
|---|---|---|---:|
| `@multiplayer/server` | `tests/structured-polls.test.ts` | `round-trips metadata\|keeps new positional\|hydrates old open` | 3 |
| `@multiplayer/server` | `tests/proposal-analysis-update.test.ts` | `lets the author\|rejects invalid analysis atomically\|freezes updated analysis` | 3 |
| `@multiplayer/server` | `tests/proposal-decision.test.ts` | `persists an explicit choice\|keeps rejected decisions\|hydrates old approved` | 3 |
| `@multiplayer/web` | `tests/poll-analysis-draft-review.test.ts` | `transfers only selected\|keeps explicit zero\|leaves the current editor\|rejects a different saved revision\|rejects changed option identity\|requires explicit selection` | 6 |
| `@multiplayer/web` | `tests/proposal-decision.test.ts` | `carries only the confirmed\|blocks unknown comparison\|retains an explicitly unknown\|forwards the explicit web choice\|creates the selected comparison draft` | 5 |
| `@multiplayer/web` | `tests/poll-analysis-host.test.ts` | `is disabled by default\|returns a review draft\|preserves typed adapter failures` | 3 |
| `@multiplayer/web` | `tests/task-voting-presentation.test.ts` | `shows provisional rules\|announces the authoritative frozen weight` | 2 |

These checks support frozen weights, ballot replacement, analysis freezing, explicit decisions independent of tallies/advice, truthful unknown historical choices, and disabled generation by default.

**Production observations**

Anonymous Playwright navigation observed all four campaign links and Commonwild’s proposal list. The [Commonwild poll](https://tanduna.com/p/commonwild/proposals/prp_concept_commonwild_planning) and [voting guide](https://tanduna.com/guide/how-voting-works) returned HTTP 200 at 1440, 390 and 320px, with no document overflow or captured page errors. The poll displayed discussion status, three options, no decision and no generated recommendation claim.

**Not tested:** PostgreSQL execution/migrations, authenticated browser mutations, concurrent transitions, keyboard/accessibility flows, provider output quality or actual generation. No Auth/RLS, runner or security investigation was performed. No tally or decision defect was demonstrated within this bounded review.