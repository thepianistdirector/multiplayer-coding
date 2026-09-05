# Proposal analysis editor — Astra implementation handoff

Date: 2026-09-04. Status: local implementation candidate; root owns integration and rendered acceptance.

## Authored paths

- `apps/web/app/p/[projectSlug]/proposals/[proposalId]/analysis/page.tsx`
- `apps/web/components/tanduna/ProposalAnalysisForm.tsx`
- `apps/web/lib/proposal-analysis-form.ts`
- `apps/web/tests/proposal-analysis-form.test.ts`
- Entry link and persisted-success notice in `apps/web/app/p/[projectSlug]/proposals/[proposalId]/page.tsx`

## Behavior

The poll detail shows **Edit analysis** only during `DISCUSSION` to the proposal author or a viewer with the existing maintainer capability. The editor loads the current proposal revision and immutable option context, then submits only token estimates, developer person-minute estimates, risks, and the saved advisory. Option keys and order come from the server-loaded proposal rather than browser input.

The server action calls `updateProposalAnalysis` with the loaded revision, waits for `saveApp`, revalidates the poll and its project lists, and then returns to the real poll with a persisted-success notice. Validation errors, stale revisions, backend rejections, and action transport failures keep every controlled text field plus the advisory radio and option select. A monotonically increasing client response number remounts the form after each non-navigation response so React's native server-action reset cannot leave the DOM showing the initial radio or select while the retained draft remains in component state. A stale draft is never described as saved.

The interface states that developer ranges are combined people time, estimates are optional, unknown stays blank, zero is valid, and recommendations are saved provenance rather than analysis generated on the page. There is no provider or generation control.

## Fable refinement notes

The screen deliberately reuses the accepted Linear-like `Bar`, `ContentTitle`, `Tag`, `Empty`, form fields, option cards, and action hierarchy without new shared CSS. Fable can refine density inside each option card after inspecting realistic long basis/source/risk content at desktop, 390px, and 320px. Keep the immutable context visible, preserve the native labels and field order, and retain the existing server action and recovery behavior.

## Verification responsibility

The authored helper has a focused Vitest file for exact draft retention, immutable option order, unknown versus zero, complete range validation, risk-line normalization, advisory provenance, explicit advisory removal, and stale revision metadata. Root runs that test, web typecheck, production build, and the authenticated runtime save/recovery flow on the integrated candidate. Runtime R1 reproduced a native reset after an invalid saved-recommendation submission; R2 contains the response-number remount correction and still requires root's rendered recheck.
