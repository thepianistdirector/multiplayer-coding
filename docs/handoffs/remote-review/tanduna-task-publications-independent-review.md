# Independent task-publication persistence and UI review

Frozen subjects: `/tmp/tanduna-task-publications.patch`, `/tmp/tanduna-task-publications-shared-wiring.patch`, tiny `/tmp/tanduna-task-review-prompt-correction.patch`, and `/tmp/tanduna-task-publication-ui.patch`. Baseline e223883 plus the approved adapter. Read builder integration notes and UI handoff. Full proposed integration assembled in isolated `/tmp/tanduna-publication-integrated-review`; original subjects untouched. No provider/database/account actions, production writes, broad Auth/RLS/security suites or delegation.

## Backend findings — corrections required

1. **P1: file terminal evidence becomes publishable before persistence confirms it.** `packages/server/src/task-publications.ts` sets live `record.review` to PASSED and status REVIEWED before awaiting terminal `persist()`. While that callback is pending, ordinary openVote/decide wrappers can publish. If the terminal disk write then fails, the catch restores RUNNING/SUBMITTED but leaves task entries PUBLISHED and the poll approved. An explicit synthetic provider-shaped transcript reproduced **two tasks visible to a member after the failed write**, while the publication record had rolled back to SUBMITTED. No real provider was involved. Stage/persist terminal state without exposing it to publication gates, then promote live state atomically; ensure retry reservation cannot overtake that staged commit. Builder is addressing this.

   Reproducer added only to isolated review test copy at `packages/server/tests/task-publications.test.ts:457`:
   `pnpm --filter @multiplayer/server exec vitest run tests/task-publications.test.ts -t 'ordinary review reproduction keeps publication unavailable until terminal evidence persists'`
   **FAIL**: expected zero member-visible tasks, received two. Root and builder have the exact source/location.

2. **P1 build gate: integrated shared typing fails.** PG task summary/list projections set `publication: publications.get(task.id)`, which may be undefined. Once the shared patch adds `TaskSummary.publication?: TaskPublicationSummary`, exactOptionalPropertyTypes rejects that explicit undefined at pg/governance.ts995,1052,1252. Prefer including the property only when a summary exists, consistently in the shared helper and list projection. `pnpm --filter @multiplayer/server exec tsc --noEmit` **FAILS** with those three diagnostics.

3. **P2 integrated evidence gap: positive file test uses the old wrapper signature.** The full proposed shared integration runs13 of14 lifecycle tests successfully; the positive publish case fails because it first calls the module's decide helper and then `app.decideProposal(..., true)` without the now-required reviewed option key. Update it to exercise the real wrapper with explicit option key and retain the no-option/wrong-option rejection checks. Do not present the earlier helper-only14 pass as shared-wrapper proof.

4. **File durability integration requirement:** the proposed shared `reviewTaskPublication` wrapper calls the module without its persistence callback, making durable RUNNING/recovery absent in file runtime. The builder's staged-state correction is also adding the internal file factory callback. This must be reproduced through the ordinary file-backed AppContract, not only a hand-passed helper callback. PG already commits each phase separately and is not implicated by finding1.

## Source assessed without additional blocker

The snapshot includes full selected-option wording/estimates/provenance/risks and policy, exact task fields/model metadata, task order and dependencies. Input is cloned before async hashing and rechecked synchronously before file submission; PG locks selected task/poll content. The prompt correction accurately calls this review before poll voting/approval. Existing execution revision identity is unchanged.

New draft tasks stay out of normal member/public task reads; maintainer authoring uses existing task.create capability. Submitted content/model instructions and linked poll analysis/options are immutable. Matching provider-bound review is needed to expose the linked poll/open voting, and exact reviewed-option approval is needed to publish its task set. Unrelated/legacy polls retain their existing behavior. Legacy entries are expressly unreviewed, not stamped with provider evidence. The new migration backfills existing tasks as LEGACY_UNREVIEWED; exact production legacy-record rehearsal remains root-owned.

Review reservations persist attempt ID/start/deadline; early retry is rejected, expired attempts can be replaced, and late results compare attempt identity/deadline before mutation. PG's terminal UPDATE also compares attempt ID. No transaction spans the provider call. Disabled reviewer stays pending and an injected fixture pass does not meet the actual-provider predicate. Root must keep production provider composition disabled until separately supported and authorized; no real provider review is proven here.

## UI review — corrected candidate approved

Original panel lacked a RUNNING recovery action, making expired persisted attempts recoverable only outside the UI. Corrected frozen UI adds reviewAttempt metadata, displays the persisted UTC retry time, and offers Retry stalled review through the same actions.review method. The server decides early/expired eligibility; disabled-provider recovery remains possible while new pending/failed requests respect review availability. No fake FAILED/PASSED transition is inferred from elapsed time. **This finding is resolved; corrected UI source approved.**

Selected poll option, task order/dependencies and freeze acknowledgment are controlled. A returned submission locks the form even if saved readback fails; a lost response before ID is known leaves retained inputs and an explicit page reload path. Review result display is tied to saved binding and fixture evidence remains labelled fixture. Public “Reviewed by Tanduna” requires a published provider-pass summary and immediately explains its textual scope. No blanket safety, execution or accepted-work claim is made. Root must wire actor/project/actions and actual eligibility; fixture-only page is excluded.

## Independent evidence

Node22.23.2; isolated frozen offline install with ignore-scripts, no dependencies changed.

- Full proposed shared file lifecycle: `pnpm --filter @multiplayer/server exec vitest run tests/task-publications.test.ts -t 'ordinary task publication lifecycle'` — **13 PASS / 1 FAIL**, described above.
- Additional terminal-persistence concurrency reproduction — **FAIL**, described above.
- Corrected UI: `pnpm --filter @multiplayer/web exec vitest run tests/task-publication-ui.test.ts -t 'ordinary task publication presentation'` — **7 PASS** (initial six passed before correction).
- Integrated server tsc — **FAIL**, three optional-property diagnostics above.

No PG/browser/build/provider runs performed by this leaf. Author's11 PG pass and UI fixture browser evidence remain author-reported; root reproduces material integrated results. Backend approval is pending the listed fixes; UI approval does not imply a completed publication service.

## Backend correction disposition

The refreshed full candidate plus REQUIRED file-composition patch was independently reviewed in `/tmp/tanduna-publication-file-fixed-review`. **Backend source approval granted:** former terminal-persist race regression and all16 ordinary file tests now pass; shared server typecheck passes; file factory supplies the staged writer and positive approval uses the real wrapper/exact option. Full evidence `/tmp/tanduna-task-publications-file-fix-review.md`. Prior corrected UI approval remains. PG11 not reproduced by the socket-restricted leaf; root owns that integrated gate and actual browser/provider evidence.
