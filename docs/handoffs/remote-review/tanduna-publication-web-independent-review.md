# Independent publication web review — correction pending

Frozen reviewed copy: /tmp/tanduna-publication-web-independent, copied from /tmp/tanduna-publication-web-wiring before author corrections. Subject deliverables: original fifteen-path wiring patch, final vote-gate delta, remote component delta and previously reviewed three-component base. Root atomic FAILED/read marker dependency reviewed separately and approved after fixture typing fix.

## Material findings sent to root and author

1. **P2: read-only saved-status reload leaves sibling server-rendered task status stale.** TaskPublicationPanel.tsx:191–195 updates only local component state after actions.get. If the remote worker advances PENDING to PASSED/FAILED, Reload saved status updates the panel but not the page's separately rendered publication status/header. Refresh the route only after successfully validated authoritative readback. Preserve unknown/failure state when GET fails. Clarification: submit/review server actions already revalidate the current task path, so the earlier suggestion that post-submit parent staleness is guaranteed was too broad; that path was not reproduced. The definite source gap is GET-only reload after an external worker update.

2. **P2: unpublished tasks retain claim guidance/filter eligibility.** PublicTaskBrief.tsx:119–121 shows 'Claim it in the workspace' for a maintainer preview of DRAFT/SUBMITTED BACKLOG work. lib/task-filters.ts:35–36 checks saved status and claim only, so these same unclaimable tasks appear in 'Available to claim'. Make wording/filter publication-aware, while preserving legacy/published behavior and separate saved work-status counts. Individual task page already correctly hides claim for unpublished state.

3. **P1: ordinary voters cannot inspect the frozen task plan being approved.** proposals/[proposalId]/page.tsx:177 loads publication only for canMaintain. Ordinary voters therefore receive neither linked frozen plan nor review context before casting a ballot. Existing getTaskPublication allows a scoped reader after provider pass, while individual submitted task pages intentionally remain unavailable until publication. Render a read-only complete frozen snapshot on the poll using the existing scoped contract; do not just show links that yield404 before approval. No backend visibility widening or maintainer controls for ordinary voters are required.

Author acknowledged and is preparing an incremental correction; no source edits by this reviewer.

## Checks and sound behavior

Independently on Node22:
- `pnpm --filter @multiplayer/web exec vitest run tests/task-publication-wiring.test.ts tests/task-publication-ui.test.ts -t 'ordinary task publication web wiring|ordinary task publication presentation'`: 19 PASS.
- `pnpm --filter @multiplayer/web exec tsc --noEmit`: PASS.

Reviewed explicit server action result/error bridge, scoped submission/status reads, save-before-revalidate path, exact approvedOptionKey forwarding, remote FAILED-only disabled-adapter requeue through atomic expectedFAILED backend guard, no web review call for remote PENDING/RUNNING, and new open-voting display predicate using backend binding/provider-pass helper. These are consistent with the intended ordinary flow. Component distinguishes actual CLI evidence from fixture data and reports observed model as not reported. Submitted input is acknowledged/frozen before readback; failed reads retain feedback and reload path. Legacy badges do not imply completed provider review.

No browser, actual reviewer/provider, production, broad suite or account action by this reviewer. Author browser evidence remains separate; root owns material PG/browser reproduction. Final source approval held pending the three ordinary UI corrections.

## Recovery delta final review

Reviewed /tmp/tanduna-publication-web-recovery-delta.patch: confirmed-read callback refreshes parent only after matching GET, draft/submitted claim guidance and filter corrected, readable poll loads existing scoped publication for ordinary viewers and renders complete immutable fields/model instructions/criteria/dependencies, with unpublished task links still maintainer-only. No backend visibility change. All three findings resolved. Independent29focusedtestsPASS (19previous+4recovery+6savedfilters) in isolated copy. Final source APPROVED; author/root browser evidence remains separately attributed.
