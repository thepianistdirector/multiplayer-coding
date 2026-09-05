# Tanduna polls: implementation and testing handoff

Author: Fable 5.1 XHigh (UI/UX owner). Date: 2026-09-04. Status: source frozen; NOT run, typechecked, linted or rendered by the author. Root runs focused tests, build and browser flows, then an independent critic returns findings.

This packet implements the structured-poll journey on the existing server contract. It does not add poll modes, timers, quorum, delegation, prices, checkout, or any capacity-weight setting. Part B of `docs/design/tanduna-product-ui.md` was design context only; the integrated code and owner decisions control behaviour.

## Paths written

| Path | Kind | Purpose |
| --- | --- | --- |
| `apps/web/app/p/[projectSlug]/proposals/page.tsx` | route | Proposal list: open first, then decided/closed; status, recommendation and "voting since" tags; empty states |
| `apps/web/app/p/[projectSlug]/proposals/new/page.tsx` | route + server action | Membership check, then the authoring form; `createProposalAction` validates, calls `createProposal`, revalidates, redirects |
| `apps/web/app/p/[projectSlug]/proposals/[proposalId]/page.tsx` | route + server actions | Poll page: standing, options with radios and tallies, running/final result, saved recommendation, decision, weighting, roster, channels. `toTaskAction` is byte-identical to the previous version |
| `apps/web/components/tanduna/PollProposalForm.tsx` | client | Controlled form with `useActionState`; dynamic option rows; disclosures for estimate/risks, saved recommendation, vote weighting; error summary with links; live policy summary |
| `apps/web/components/tanduna/PollOptions.tsx` | server | `PollOptionList` (comparison + optional radios + tallies), `PollEstimate`, `PollOutcomeSummary`, `optionLabel` |
| `apps/web/components/tanduna/PollPolicy.tsx` | server | `PollStanding` (viewer's position), `PollWeighting` (policy in plain English, frozen state, eligibility, roster), `pollWeightTag`, `formatMoment` |
| `apps/web/components/tanduna/PollAdvisory.tsx` | server | Saved recommendation panel with source, model/method and provenance |
| `apps/web/lib/poll-form.ts` | pure | Field names, raw value reading, key derivation, validation mirroring `normalizeProposalPoll`, policy preview and wording, number formatting |
| `apps/web/tests/poll-form.test.ts` | vitest | Conversion and validation, including parity with the real `normalizeProposalPoll` |
| `docs/design/tanduna-polls-ui.md` | this file | |

No other file was touched. `globals.css`, the layout, shared components, `packages/*`, migrations and sign-in are unchanged.

## Contract used

- `createProposal(userId, projectId, title, body, poll?)` with `ProposalPollInput` from `packages/domain/src/governance.ts`. Yes/no polls send no `options` so the server applies its own Yes/No defaults. Structured polls send `options[]` with derived keys (lowercase slug of the label, unique per poll), `explanation`, `estimatedTokens` (`null` or `{min,max,basis,provenance}`) and `risks[]`; an optional `advisory`; an optional `policy` containing only the fields the author filled in.
- `openVote`, `vote(userId, proposalId, optionKey)`, `decideProposal(userId, proposalId, approved)` unchanged; ballot replacement is the server's existing semantics.
- `getScopedProposalView`: `proposal.pollMode`, `pollPolicy`, `advisory`, `voteOpenedAt`, `voteSnapshot`; `options`; `votes`; `weightedTallies`; `weightedOutcome`; `totalVotes`; `totalWeight`; `currentViewerWeight`; `canMaintain`.
- `loadProjectWorkspace` (same viewer scope) for member display names and roles: roster names, the viewer's membership, and the count of members currently holding a voting role.
- `capabilitiesFor` on the new page to show a membership state instead of a form that would 404 on submit. `capabilitiesForProjectRole(role).has('channel.write')` gives the eligible-role wording, matching how `openVote` builds the snapshot.

## Behaviour by state

**Phase** is derived from status: `DRAFT`/`DISCUSSION` = before; `VOTING` = open; everything else = closed.

- **Weight mode.** `LEGACY_EQUAL` with `voteOpenedAt === null` after opening is shown as "Legacy: 1 per ballot" with the sentence that no roster or weights were frozen; no date is invented. A legacy proposal still in discussion shows the ordinary "frozen when voting opens" copy because `openVote` switches it to snapshot mode. Snapshot polls show "Equal weights" or "Weighted ballots" plus "Frozen on {UTC time} for {n} eligible members".
- **Standing (signed in).** Open and `currentViewerWeight !== null`: can vote; weight with breakdown from the viewer's snapshot entry (base 1, role, tenure, cap) when the policy is not all-equal. Not a member: join prompt linking to `/projects/[slug]`. Role without channel write (Observer, Sponsor): "reads and discusses but does not vote". Voting role before opening: "eligible once a maintainer opens voting". Voting role but absent from the roster while open: "joined after the roster was frozen on {time}", no vote control. Closed: "Voting has closed" plus the viewer's ballot and counted weight if any.
- **Ballot form.** Rendered only when the viewer can vote; radios carry `required`, `aria-describedby` to the explanation, and `defaultChecked` on the current ballot. Submit reads "Cast ballot" or "Replace ballot"; pending labels via the existing `SubmitButton`. Success is never announced; the page re-renders from the contract after `revalidatePath`.
- **Tallies and result.** Per option: weight, ballots, share of total weight, proportional bar (aria-hidden; numbers carry the meaning), "Leading"/"Most weight"/"Tied" tags from `weightedOutcome`. For legacy or all-equal polls the line shows ballots only ("each counting 1"). The outcome box is labelled "Running result" (open) or "Final tally" (closed) and states that the maintainer's decision is separate.
- **Recommendation.** Only when `advisory` exists: "Saved recommendation", recommended option label, explanation, Source, Model or method, Full analysis, and the sentence that it was recorded by the author and does not cast a ballot, decide, allocate capacity or change a task. The recommended option carries a "Recommended" tag linking to `#recommendation`. No generate control anywhere.
- **Estimates.** "Estimated 120,000 to 400,000 tokens" with an "estimate" tag, basis and source; options without one read "No token estimate recorded for this option" when another option has one, or a single "No token estimates were recorded" line when none do. Never zero.
- **Decision.** Status tag plus one sentence per status. Maintainers see "Open voting" during discussion (with the count of members currently holding a voting role and the irreversibility note), and Approve/Reject while voting. After approval an "Execution" block explains approval is not execution and shows the unchanged "Create task from proposal" form to maintainers.
- **Stale actions.** `INVALID_STATE`/`INVALID_INPUT` from vote, open or decide redirect to the same page with `?notice=changed`; a missing choice redirects with `?notice=choose`. Auth errors still collapse to the shared 404 through `loadOrNotFound`. A lingering `?notice=` after a later in-place success is cosmetic; a reload or navigation clears it.

## Authoring form

- Poll type: "Yes or no" (default, nothing else required) or "Compare options" (2 to 8 rows; blank rows are dropped; label and explanation required; per-row disclosure for the optional token estimate and risks; the estimate is all-or-nothing: low, high, basis, provenance).
- Saved recommendation: closed by default; recommended option select (by row), reasoning, source, model or method, where to read the full analysis; all required once any field is filled.
- Vote weighting: closed by default with a summary word ("every ballot counts 1"); role additions per role, role cap, tenure per period/period days/tenure cap, total cap; a static line states contributed capacity is not counted and cannot be enabled; a live "How a ballot will count" list uses the same defaults as the server (`previewPolicy`, tested against `normalizePollPolicy`).
- Errors: summary with `role="alert"`, focus moved there, links to fields; each field gets `aria-invalid` and `aria-describedby`; disclosures holding an error open automatically. Server rejections (`INVALID_INPUT` from normalization) show the server's message with input kept. Submit disables while pending; Cancel returns to the list.

## Validation the author could not run

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check` (Prettier was not run; expect line-wrap differences), `pnpm test` in `apps/web` (new `poll-form.test.ts`; existing `server-actions`, `nav-routes`, `honesty` suites should still pass: every action uses `requireActor` and the file uses `loadOrNotFound`; all hrefs target existing routes).
- Points worth a second look in typecheck: `useActionState` generics in `PollProposalForm`, the `standing` discriminated-union ternary in the poll page, `policySentences(server)` accepting a `PollWeightPolicy`.

## Rendered flows for root to inspect

Seed data: `bob@local.test` is Neon Colony's owner; `reviewer@local.test` (Reviewer) and `observer@local.test` (Observer) are members; `alice@local.test` is not. The seeded proposal "Autonomous Alien Ecosystems" is already open with an equal-weight snapshot of Bob and the reviewer.

1. **List** `/p/neon-colony/proposals` anonymous and as Bob: grouping, tags, New proposal button, empty-state variants (a fresh project).
2. **Create, yes/no** as Bob: title only, submit, lands on the poll page in discussion with Yes/No options and "Equal weights".
3. **Create, structured** as Bob: switch to "Compare options", two options with explanations, one with an estimate (try low > high, then fix), risks lines, a saved recommendation, and a weighting of +2 Maintainer, +1 per 30 days capped at 3. Confirm the error summary focuses and links, disclosures open on error, values survive, then the created page shows estimate/basis/source, "Recommended" tag, and the policy sentences.
4. **Non-member** as Alice: `/p/neon-colony/proposals/new` shows the membership state, not a form; the seeded poll shows the join prompt with no radios.
5. **Observer**: role-excluded state, no radios.
6. **Open voting** as Bob on a discussion proposal: the Decision box shows the current voting-role count; after submit the page shows Voting, "Frozen on … for n eligible members", roster disclosure, and radios, without a reload (this is the fix for the stale-screen reproduction).
7. **Vote and replace** as Bob: cast, see "Your ballot" tag, weight and running result update in place; choose another option, "Replace ballot", totals move.
8. **Late joiner**: have Alice join after opening; her standing reads "joined after the roster was frozen on …" with no vote control; the server would also refuse.
9. **Decide** as Bob: Approve; status, "Final tally", Execution block with the unchanged "Create task from proposal" control.
10. **Legacy** (file persistence): a proposal in `.data/app.json` without `pollMode`, in VOTING, renders "Legacy: 1 per ballot", ballots-only tallies, and no frozen date.
11. **Widths** 320, 390, 768, 1280: option rows wrap without horizontal overflow; radios and labels have 40px targets; the two-column grid collapses under 1024; disclosures and the roster list stay inside the column.
12. **Keyboard**: Tab order breadcrumb, notice, radios (arrow keys move within the group), submit, decision buttons; skip link; focus ring on every control; screen reader reads the standing notice, option label plus explanation, and the pending status from `SubmitButton`.

## Genuine backend gaps (not blockers)

- No decision actor or timestamp is stored, so the decision panel says "by a maintainer" without a name or time.
- No per-ballot timestamp, so "recorded at" is not shown after voting.
- `ProposalSummary` has no option or ballot counts, so the list cannot show turnout.
