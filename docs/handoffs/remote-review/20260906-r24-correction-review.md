# R24 correction UI independent review

Subject: `/tmp/tanduna-r24-review-050344`, frozen subject described in `SUBJECT.md` as `23cee784` plus inherited changes. Subject remained read-only. No descendants, provider access, credentials, commits, pushes, or deployments.

Result: **1 actionable finding**. Source review only; automated and browser verification are **NOT TESTED** by this reviewer and remain with the root. This is not release verification.

## [P2] Stop presenting original findings as editable after the correction is submitted

Location: `apps/web/components/tanduna/TaskWaveEditor.tsx:314` (single-line render condition). Related behavior: `TaskCorrectionFindings.tsx:7–14`; task edit route `apps/web/app/p/[projectSlug]/tasks/[taskId]/edit/page.tsx:26`.

The findings section is rendered whenever a retained draft has `correctionSource`, independently of `publication`. Submitting a correction retains the saved draft and its provenance; after submit or a later page load, the section still leads with “Changes to address in this draft”, tells the maintainer to edit/save/submit this same plan, and links each original task finding to the copied task's edit page. Those submitted copies are frozen, and their edit route explicitly refuses editing. The stale instructions remain even when the correction's own review has passed, placing old “Required changes” above the current passed review.

Representative failure: create a correction containing a task-specific blocking finding; address it; save and submit the copied plan; reload its `/proposals/{correctedProposalId}/tasks` page (optionally after its new review passes). The original finding still offers “Edit this task (new tab)”; following it displays “This submitted task is frozen.” This is a recovery dead end and misstates which review currently needs action.

Suggested correction: restrict actionable correction findings to editable/unsubmitted plans, or render read-only historical provenance for submitted plans, preserving the original-plan link while removing edit links and save/submit instructions. Add a focused rendering case with both `initialDraft.plan.correctionSource` and `initialPublication` so the stale instructions cannot regress.

## Other inspected behavior and limits

- Creation uses the request query parameter to retain retry identity across reloads. The server serializes same-source creation, checks existing same-actor/request provenance before freshness, and rejects changed payload reuse. No additional actionable duplicate-create issue identified in this scope.
- Hidden expected-review data and submitted title are preserved through ordinary validation/domain/uncertain-result states. Native `useActionState` and the hydrated submit path were inspected; actual no-JS/prehydration and focus timing require root browser evidence.
- Fresh creates compare the exact source request, snapshot, review attempt, and review; corrections clone tasks/waves/dependencies and retain server-owned origin review. Editable save helpers exclude client-supplied provenance, while server normalization retains the saved source.
- Technical review failure and changes-requested have distinct retry/correction controls. Original-plan/checklist routes and copied-task edit mapping were inspected.
- Current selected model and effort are not exposed as independently verifiable identity fields in this reviewer's supplied context. I cannot attest `gpt-6-astra high` and have not fabricated that evidence.

Inspection commands: `cat`, `rg`, and `nl` over the supplied components, correction/draft form helpers, revise actions/page, task-plan/edit pages, correction/draft server implementations, and associated web tests. No test runner or dependencies were installed. Only this review artifact was written.


## P2 follow-up: source correction inspected

Inspected the final production-component copies in `/tmp/tanduna-r24-fixed-review-050344`: `TaskWaveEditor` now selects historical findings when a publication exists or poll is outside DISCUSSION, and removes the separate task-editor section in those states. `TaskCorrectionFindings` historical mode explicitly labels original findings, preserves source review/checklist links, and removes edit links and save/submit instructions. **The reported P2 is addressed in source.**

Inspected root's corrected full-fixture regression at `/tmp/tanduna-r24-final-regression.test.ts`; it covers submitted, reviewed and closed-poll cases while checking retained original history and absent edit actions. Root's `/tmp/tanduna-r24-web-tests-final.log` records **39/39 tests passing across five files**, including 11 correction-form tests. This reviewer read that evidence but did not independently execute the suite. Runtime/browser verification remains with root.

At first inspection the supplied `/tmp/tanduna-r24-history-regression-baseline.log` contained a missing-react suite setup failure (zero tests), so that log alone was not credited as representative regression failure. Root was informed and the completed baseline rerun is pending inspection.


Completed baseline rerun inspected: `/tmp/tanduna-r24-history-regression-baseline.log`, run at 05:18:13, executes all three selected historical-state regressions against the original components and reports **3 failed / 8 skipped**. Each fails at the intended `expect(html).not.toContain('/p/local/tasks/copy/edit')` assertion. Rendered output includes the frozen task plan and full fixture fields, confirming these are the reported stale editor-link failures, not missing dependencies or malformed fixture crashes. Together with final **39/39 PASS**, the regression evidence demonstrates the correction is meaningful. **P2 CLOSED for source and automated regression evidence; no additional actionable finding in this bounded follow-up.**
