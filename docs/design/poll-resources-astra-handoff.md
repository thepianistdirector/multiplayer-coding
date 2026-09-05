# Developer-effort poll UI — Astra continuation

Codex authored the developer-effort form and comparison additions under Lucas's temporary frontend authorization. Backend migration0030 supplies the optional integer person-minute ranges. Existing token estimates, voting and recommendation actions are preserved.

Authored paths: `apps/web/lib/poll-form.ts`, `apps/web/components/tanduna/PollProposalForm.tsx`, `apps/web/components/tanduna/PollOptions.tsx`, `apps/web/tests/poll-form.test.ts`, and new `apps/web/tests/poll-developer-form.test.ts`.

The existing optional estimate disclosure now includes developer effort, basis and source. Blank means unknown; zero means explicitly no effort. Validation opens the containing disclosure and retains the typed values. The comparison shows effort independently from agent tokens, with whole-hour ranges when exact, unknown effort where another option has an estimate, and source/basis alongside it. Effort is not a delivery date.

The poll form also uses the existing transport guard. A connection failure keeps the complete draft, focuses an inline notice, and explains that the save result is unknown. Each completed response remounts the form from its controlled draft so React's automatic native reset cannot revert the poll-kind radio selection while keeping different option fields on screen. Successful server redirects still propagate. Check the proposal list before retrying an uncertain save; this UI does not claim idempotent proposal creation.

Fable should revisit the density of multiple resource estimates per option, explanatory labels, mobile disclosure composition and compact comparison facts. Preserve numeric precision, actual source data and useful draft recovery. Current check/integration status belongs in `.planning/STATE.md`; this file alone is not a completion claim.
