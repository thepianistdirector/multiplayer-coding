# Tanduna public MVP — consolidated QA, round 1

Ten independent Codex sessions requested as GPT-6 Astra with Medium reasoning reviewed frozen source `f66612bcb2eec9b868a0d1a4955cbfd0cba6feba` and separately inspected public production pages on September5,21:04–21:20UTC. Each session completed with exit0 and produced its own report. This is a consolidation of observed findings, not acceptance of every inference or a release claim. Source findings predate later task UI/MCP integration. Current mutable execution status remains `.planning/STATE.md`.

All ten original reports are retained in [the round1 directory](2026-09-05-qa-round-1/). Their source references identify the frozen candidate. Production had R11 when most checks ran; it now has R12 GitHub connector, `d6aa81c`, READY at21:22:10UTC. Source/runtime distinction matters: absent publication UI in the reviewed snapshot was not an observed production regression.

## Findings, deduplicated and checked against work in progress at21:26UTC

| ID | Priority | Finding and evidence | Correction / acceptance | Current disposition |
| --- | --- | --- | --- | --- |
| QA01 | P2 | Explore advertises story search but a story-only term such as Mosslight returns no results. Reports01. | Name the supported name/tagline/slug search fields; retain empty-result recovery. | Assigned ordinary copy correction. |
| QA02 | P2 | Capacity CTA offers a preview when no estimate exists. Reports01. | Offer a reading action for unknown estimates; preview CTA only with a usable comparison. | Assigned UI correction. |
| QA03 | P3 | Successful sign-out destination ignores notice=signed-out. Reports02. | Display a concise confirmed completion notice; failed logout retry remains intact. | Assigned UI correction. |
| QA04 | P3 | Confirmation retry tells users to go back but labels the action Use a different email. Reports02. | Clearly permit retrying the same address, preserve entered email. Delivery remains separate evidence. | Assigned copy correction. |
| QA05 | P2 | Reloading repository choices retains an unavailable selected ID. Reports03. | Clear absent selections and disable submission until a current option is selected. | Assigned picker correction. |
| QA06 | P1 | New publication drafts had no connected web journey and were described as contributor-ready. Reports04,10. | Create→draft→submit→actual review→poll→public readback; status must match visibility. | New publication UI integrated, independent corrections and root runtime still active; not deployed. |
| QA07 | P2 | Immutable tasks offered editors and misleading model-input recovery. Reports04. | Frozen status before entry; reject stale writes with specific new-version guidance. | Publication UI corrects controls; full runtime acceptance pending. |
| QA08 | P1 | Linked-task poll Approve omitted required exact option key. Reports05. | Show reviewed option and submit it; reject wrong/missing keys without publishing. | Corrected in integrated decision action; focused tests pass, root runtime pending. |
| QA09 | P2 | Ordinary comparison-poll decisions do not persist selected alternative; task conversion loses alternative context. Reports05. | Save/display the chosen option separately from tally/advice and carry it into derived task instructions. | Confirmed product gap; next governance slice requires schema/ordinary review. |
| QA10 | P2 | GitHub helper mode and candidate guide disagreed. Reports06. | Commands, HTML and Markdown describe identical supported modes and actual limits. | Root integrating consistent helper/docs; actual full GitHub client login unverified. |
| QA11 | P3 | Claude Code support details absent from searchable/agent-readable content. Reports06,07. | Shared MCP guide must match Claude/GitHub search and Markdown. | Claude helper extension reviewed; shared indexing correction active. |
| QA12 | P2 | Docs search misses setup commands and schema fields. Reports07. | Index helper filename/curl/client terms and schema keys such as projectSlug. | Root correction active. |
| QA13 | P3 | Full Markdown omits static campaign examples/glossary. Reports07. | Export static supplements or describe coverage precisely; keep planning labels. | Root correction active. |
| QA14 | P3 | No easy copyable agent setup instructions. Reports07 and direct owner request. | One copy button on landing/docs; exact brief, keyboard/status, clipboard-denied recovery; never execute on copy. | Implemented locally; browser/review pending. |
| QA15 | P2 | Horizontal mobile navigation leaves focused labels clipped. Reports08 production keyboard evidence. | Scroll focused item fully into its container at320/390, both Tab directions. | Pending focused navigation slice. |
| QA16 | P3 | Mobile menu/project navigation targets are small. Reports08 measured36/32px. | Increase effective primary hit areas to44px without overlap/overflow. | Pending with QA15. |
| QA17 | P2 | Home includes archived unread notifications in active preview/count. Reports09 source mismatch. | Match Inbox active semantics; archive→Home reload removes item/count. | Assigned ordinary Home correction. |
| QA18 | P2 | Followed public projects have no Home return list. Reports09. | Follow→Home→reload→unfollow remains consistent and distinct from membership. | Existing implementation held on a separately reproduced rapid-Back rendering issue; release excludes it. |
| QA19 | P3 | Signed-in public brand leads to/app while workspace brand leads to/. Reports09. | All Tanduna branding goes to/; explicit Home/workspace controls remain. | Assigned navigation correction. |
| QA20 | P2 | Narrative proposed waves/prerequisites differ from unconfigured structured fields. Reports10 live task/brief. | Show recorded publication dependencies consistently; label narrative proposals separately. Durable waves need their own slice. | Publication dependency metadata implemented; public/brief alignment and durable waves pending. |
| QA21 | P2 | Connected repository information does not reach task briefs. Reports10. | Resolve actual recorded repository metadata; distinguish declared narrative URL, connected repo and missing link. | R12 connector live; task handoff resolution remains a dependent slice. |
| QA22 | P2 | Task list fetches/renders all rows rather than bounded pages. Reports10 source inspection; no measured slowdown. | Stable filtered pagination on a disposable1000-task dataset without duplicates/omissions. | Confirmed scale gap, pending implementation; not a current six-task performance failure. |

## Verification limits and subsequent findings

Reviewers performed focused ordinary web checks and read-only production browsing. Some server/domain commands did not start because their symlinked node_modules generated-config directory was read-only; those are BLOCKED checks, not passes. Cross-workspace symlinks also prevent treating every web test as exact-backend parity. Root separately reproduced current publication file/PG and worker tests in its writable integration checkout. No broad Auth/RLS/security suites were authorized or run for this round.

No reviewer created accounts, changed production data, invoked a task reviewer or proved a full authenticated MCP session. All four campaigns remained readable; visual checks are not a database preservation audit or complete accessibility claim. Root separately confirmed4projects/24tasks preserved when production0034 was applied.

Separate integration review found and corrected the file terminal-save publication race, interrupted review recovery, and public queue starvation from former maintainers. The new task UI is also correcting remote-status refresh, draft claim filtering/copy and voter access to the complete frozen plan. Those are current candidate checks, not facts established by the earlier ten reports.

Actual remote Codex text probes now returned PASSED for a benign documentation task and CHANGES_REQUESTED for an explicitly malicious instruction. Both are recorded with actual CLI run IDs, configured gpt-6-astra/High and observedModel=null because CLI JSONL does not expose the serving model. Text screening is not a guarantee of safety or execution. Persisted lifecycle/browser evidence and timer activation remain separate gates.

## Repeat round

A systemd user timer `tanduna-qa-repeat-20260905.timer` is scheduled for23:03:09UTC, two hours after dispatch, using the same ten areas and Astra Medium request. It reads the then-current committed release candidate into isolated checkouts. Reports go to `/home/codex/tanduna-handoff/qa/`; it does not deploy or alter production. Root consolidates and acts on meaningful new findings. The initial launcher failed before any agent start because systemd lacked the Codex binary in PATH; the corrected absolute path launched all ten successful sessions at21:04.

## R13 disposition — September5,22:06UTC

Reviewed source bd52f0e is deployed READY at21:53:11UTC on tanduna.com. QA01–08, QA10–17 and QA19 corrections are included; acceptance is bounded by the exact evidence in STATE.md and remote-review/20260905-r13-live.json. Root live36checks pass with no page errors; actual authenticated GitHub repository consent and full production MCP login remain unverified. Local actual model plus saved PG/browser lifecycle proves review→vote→publication, not a production task submission. The five-minute production worker has checked an empty queue three times. QA18 and QA21 have isolated follow-up owners; QA09/20/22 remain outstanding. The timer had drifted when its relative start changed; fixed calendar readback now confirms23:03:09UTC for round2.

## R14 disposition — September5,22:25UTC

Source191ded4 is READY on tanduna.com at22:23:42UTC; root39livechecks passed, errors[]. QA09 explicit-choice persistence/conversion, QA18 followedHome/history workaround and QA21current repository context are released. QA20public dependency/roadmap facts align with saved records; durable waves remain open. Root localPGpoll7browserchecks and Home12rapidBack+3width/membershippreservation passed.0037 production readback preserves4projects/24tasks/4proposals with old choicesNULL. QA22workspace pagination is now independently implementing; MCP/overview pagination remains separately unbounded. The reviewed voting-guide follow-up is committed ahead of this release and awaits the next candidate. Full production GitHub/MCP personal consent flows remain unverified.

### R15 release evidence — 22:49 UTC

Source369ccca is READY22:46:03 on tanduna.com. QA22workspace pagination is deployed: root1000task/20page/3width localPG browser passes; older MCP/overview reads remain unbounded. Live42navigation/content checks pass; first run recorded one React418hydration error without route, fullrepeat42/errors[]; bounded independent reproduction active. Both runs retained, not called fixed from retry. R15 also ships17MCPtools (claim/release), reviewed voting-guide and publication-state eligibility alignment. QA20durable waves backend now independently approved/rootordinary+actualCodexlocalPG verified, UI/workerupgrade/0038productionapplication remain pending.

22:52 bounded React418 follow-up: differentAstra36targeted production checks passed,359document/RSC200, errors[]/consoleerrors[], includingpt-BR/Sao_Paulo390. No reproducible source defect identified, no speculative fix. Initialone-off remains preserved and unexplained; fullrepeat and boundedfollow-up are separate successful runs.
