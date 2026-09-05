# Independent GitHub picker review

Frozen subject `/tmp/tanduna-github-picker.patch`, two new paths layered on the approved foundation; handoff `/tmp/tanduna-github-picker-handoff.md`. Applied only to isolated `/tmp/tanduna-foundations-review`. No subject/primary edits, provider calls, sockets, migration work or delegation.

## Finding — missing repository recovery when some choices exist

P2 ordinary product issue: `GitHubRepositoryConnection.tsx:292` renders the App install/update link only when `installationUrl` is supplied. The foundation candidate handler supplies that URL only for an empty candidate list (`github-connection-handlers.ts:223`). If an App installation exposes some personally owned repositories but omits the particular repository the user wants, the picker shows its nonempty choices and hides the only App-access update route. “Find my repositories” restarts user discovery against the same installation selections; it does not let the user add the missing repository.

Minimal correction: make the configured App install/update link available for nonempty lists too, with “Missing a repository?” wording if useful, and keep the existing instruction to return and discover again after changing GitHub repository selection. Add one ordinary case for nonempty candidates plus a missing-repository access-update route. The App link only appears in the existing eligible/configured UI block. Root owns this response/UI integration seam; no provider settings change is required to implement it.

## Remaining source assessment

No other material source blocker found. Selection stays controlled across failed requests. The synchronous busy guard prevents overlapping actions; errors are focused and pending state disables the relevant controls. Successful save is announced only after the separate no-store project read agrees with the selected repository. A failed or different saved read remains unconfirmed. Callback `connected` correctly describes authorization/discovery, not repository selection. Display is limited to saved public facts, names the observed license rather than inventing one, and explicitly says connection enables neither pledges nor automatic work/review sync. Disabled mode offers no action. Long selected repository names have a wrapping confirmation line. Root must key by projectSlug as the author handoff specifies.

Unknown SPDX values must remain observations rather than campaign eligibility approval in root integration. No complete provider journey is established by fixture tests. Callback-provider failures still need the root-owned browser return/retry experience discussed in foundation review.

Independently reproduced:
`pnpm --filter @multiplayer/web exec vitest run tests/github-repository-connection.test.ts -t 'ordinary GitHub repository picker'`
**5 passed**, Node22.23.2. Author's responsive browser evidence is not newly reproduced here; no browser/build/provider run in this source-only review.

Disposition: preserve foundation approval, correct the one missing-repository recovery issue before complete picker acceptance, then root reproduces final integration and provider prerequisites.

## Correction review — approved

Revised frozen patches inspected against the previously reviewed copy on2026-09-05. Exact delta is three paths: project-scoped callback now supplies the configured install URL regardless of candidate count; candidate-list response does likewise; the picker introduces “Missing a repository?” beside the same install/update link. Identity-only callback remains null. The focused route case now checks the link alongside a nonempty list and preserves the returned candidate ID. Selection state/save behavior is unchanged.

**Finding resolved; corrected picker and narrow response change APPROVED.** Independently reran the exact picker describe (5 PASS) and the same four ordinary route patterns (4 PASS, 1 unrelated case skipped). No provider/browser calls here. Author's final responsive fixture evidence is reported separately; root retains integrated-runtime/live-provider gates.
