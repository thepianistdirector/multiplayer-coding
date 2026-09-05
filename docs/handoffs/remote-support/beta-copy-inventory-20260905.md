# Tanduna beta copy inventory — frozen release R2

Read-only inventory from `tanduna-beta-release-r2/apps/web`. It is a comparison aid for the active rewrite, not a claim about that moving source. Keep validation and transport errors intact.

## Highest-impact cuts

| Disposition | Route / source | Exact phrase | Reason |
|---|---|---|---|
| Remove | Landing — `app/page.tsx:116` | “Give your ideas a team” | Brand filler repeated again in the footer; it adds no decision value. |
| Remove | Landing — `app/page.tsx:151` | “Saved project plans in preparation. Read their plans and task briefs now; pledging capacity is upcoming.” | Repeats the hero and the `In preparation` state directly above it. |
| Move to guide | Landing — `app/page.tsx:168` | “those are prerequisites, not what opens crowdfunding” | Necessary product rule, but the landing repeats repository, license, and crowdfunding qualification elsewhere. Keep one short status affordance here and the full rule in the guide. |
| Remove | Landing — `app/page.tsx:178` | “Each project states what it is building, why it matters and the next decision” | Generic explanation under the already clear “Find a goal” heading. |
| Move to guide | Landing — `app/page.tsx:193` | “Instructions for your own agent, not a claim on the work.” | Procedural qualification repeated in the walkthrough, tasks list, task detail, and brief. |
| Move to guide | Landing — `app/page.tsx:203` | “Set a limit such as $10,000 of API-equivalent capacity…” | Detailed future mechanics interrupt the primary path. Keep `Pledge capacity` plus `Upcoming`; explain allowance semantics in the guide. |
| Remove | Landing — `app/page.tsx:239` | “New open-source projects planned from zero by their creator…” | Repeats the hero, preparation badge, and stage description before the cards. |
| Move to guide | Landing — `app/page.tsx:273` | “Members vote under rules the project publishes and freezes…” | Full voting mechanics appear again in the three cards, the note, poll pages, and guide. |
| Move to guide | Landing — `app/page.tsx:307` | “Why the rule matters when you choose a project.” / “What works today.” | Two explanatory paragraphs after the voting summary duplicate the guide. Keep the guide link. |
| Tooltip / focus help | Landing stage — `LandingCampaignStage.tsx:90` | “Read the plan… Pledging capacity is upcoming. Crowdfunding is not open.” | Three states in one repeated sentence. Keep `In preparation` visible and attach the availability explanation to it once. |
| Tooltip / focus help | Landing stage — `LandingCampaignStage.tsx:330` | “Delivery and allocation states preview the intended workflow; nothing here is live work.” | The distinction is necessary, but it should be one concise `Preview` affordance rather than a persistent paragraph. |
| Remove | Landing stage — `LandingCampaignStage.tsx:464` | “no money or credits change hands” | Repeats future allowance semantics already assigned to the guide. |
| Retain | Landing stage — `LandingCampaignStage.tsx:471` | “Pledging is not open yet.” | Essential availability state beside the future interaction. Move “A pledge alone adds no voting weight” to voting help. |
| Remove | Project overview — `app/p/[projectSlug]/page.tsx:136` | Entire `Getting started` help line | It explains joining/readiness above sections that already expose the next action and status. Keep the next-step button. |
| Move to guide | Project overview — `app/p/[projectSlug]/page.tsx:202` | “Each brief is a saved Markdown file… It reserves nothing.” | Repeated on the task list, task page, downloaded brief, and guide. |
| Remove | Project overview — `app/p/[projectSlug]/page.tsx:247` | “Runs today are simulated previews; real agent execution is still being built.” | Repeat it once at the Builds surface, not under every overview run state. |
| Remove | Project overview — `app/p/[projectSlug]/page.tsx:280` | “Opens on GitHub” | The external link and pull-request context already communicate this. |
| Remove | Proposals list — `app/p/[projectSlug]/proposals/page.tsx:124` | “Options, discussion, a vote with rules and weights frozen at opening…” | A page-level lifecycle paragraph repeats the row phase, poll detail, and guide. |
| Move to guide | Proposals list — `app/p/[projectSlug]/proposals/page.tsx:129` | Entire `How contributions work` help line | Generic weighting education belongs in the guide; each poll already shows its actual rule. |
| Remove | Proposal detail — `app/p/[projectSlug]/proposals/[proposalId]/page.tsx:385` | “The poll steers; a maintainer records the decision…” | The adjacent `Recorded` and `Next` facts already distinguish tally, decision, and execution. |
| Remove | Proposal detail — `app/p/[projectSlug]/proposals/[proposalId]/page.tsx:432` | “Until then the running result is only a signal.” | Repeats `Running result` and its informational status. |
| Move to guide | Proposal detail — `PollPolicy.tsx:291` | “This poll uses equal weights…” / “Projects can publish a confirmed-contribution rule…” | The actual rules table, frozen date, and viewer standing are sufficient here; general policy education belongs in the guide. |
| Move to guide | Proposal detail — `PollPolicy.tsx:301` | “Eligible: members whose role can post in project channels…” | Keep eligibility for the current viewer in `PollStanding`; move the general role rule and tally/decision explanation. |
| Remove | Proposal detail — `PollAdvisory.tsx:35` | “Recorded by the proposal’s author… It does not cast a ballot…” | `Saved recommendation`, `Author input`, source, and method already establish provenance; this paragraph repeats the same caveat. |
| Remove | Tasks list — `app/p/[projectSlug]/tasks/page.tsx:58` | “Saved work with acceptance criteria, status and the exact revision…” | The rows already show status, revision, criteria, and Brief. |
| Move to guide | Tasks list — `app/p/[projectSlug]/tasks/page.tsx:64` | Entire `How contributions work` help line | State-specific contributor instructions should live in the task detail; general workflow belongs in the guide. |
| Remove | Task detail — `app/p/[projectSlug]/tasks/[taskId]/page.tsx:174` | “The brief is a Markdown file for your own agent…” | Repeats the Download action, task fields, and downloaded brief. |
| Tooltip / focus help | Task detail — `app/p/[projectSlug]/tasks/[taskId]/page.tsx:233` | `Saved status`, `Missing here`, and the following readiness paragraph | Keep the saved task status and missing-field list visible. Put the repeated “not proof / cannot dispatch / confirm maintainer” explanation behind short help attached to `Readiness`. |
| Remove | Task detail — `app/p/[projectSlug]/tasks/[taskId]/page.tsx:314` | “2 acceptance criteria · revision 1” pattern | Duplicates the criteria count and revision already shown above. |
| Remove | Members — `app/p/[projectSlug]/members/page.tsx:63` | “People on [project], maintainers first. Membership is free; maintainers grant further roles.” | The groups show sorting and roles; joining has its own action. |
| Tooltip / focus help | Builds — `app/p/[projectSlug]/builds/page.tsx:29` | “quota-consuming slots. Completing or cancelling frees capacity.” | Keep `active of max` visible; define `Build Slot` and capacity lifecycle on hover/focus help. |
| Remove | Build slot — `app/p/[projectSlug]/builds/[buildSlotId]/page.tsx:20` | “Active Build Slot” | Duplicates the status directly below the title. |
| Retain | Build room — `app/p/[projectSlug]/runs/[runId]/page.tsx:42` | “Start simulated runner” | The control mutates simulated state; the qualifier must stay on the control. |
| Remove | Build room — `app/p/[projectSlug]/runs/[runId]/page.tsx:68` | “Auto-merge is disabled.” | Repeat GitHub/merge authority once for the surface, not in Diff and again after a draft PR opens. |
| Remove | Pull list rows — `ProjectWorkList.tsx:169` | “Review and merge stay on GitHub” | Repeated on every row while the page subtitle already states GitHub authority. |
| Remove | Pull detail — `app/p/[projectSlug]/pulls/[repositoryId]/[pullNumber]/page.tsx:37` | “auto-merge disabled · no production deploy” | Internal procedural disclaimer in the page eyebrow. Retain Draft/Ready and Open/Closed state. |
| Move to guide | Pull detail — `app/p/[projectSlug]/pulls/[repositoryId]/[pullNumber]/page.tsx:62` | “This surface does not host git objects.” | Architecture detail, not useful review copy. |
| Remove | Releases — `app/p/[projectSlug]/releases/page.tsx:22` | “Published versions and release notes for [project].” | Restates the title and list contents. |
| Remove | Releases — `app/p/[projectSlug]/releases/page.tsx:31` | “Releases appear here when maintainers publish a version…” | `No releases yet` is sufficient. |
| Tooltip / focus help | Treasury — `app/p/[projectSlug]/treasury/page.tsx:22` | “Internal application accounting… without converting it to money or provider usage.” | Keep the balance, unit, and `non-cash / not withdrawable` distinction visible once; move the longer definition and unavailable-ledger details behind help for `BUILD_CREDIT`. |

## Distinctions that must remain visible

- `In preparation`, `Upcoming`, `Preview` / `Simulated`, `Read only`, and the actual saved task, proposal, run, pull, and release status.
- Pledging capacity is upcoming and cannot be performed now.
- Crowdfunding is not open. A public GitHub repository and open-source license are prerequisites, but do not alone prove activation.
- Repository and license availability must remain explicit: declared, missing, unrecorded, or confirmed are different states.
- `Ready` as a saved task status must not imply executable work; missing repository, base commit, scope, criteria, or commands must remain visible.
- Running poll tally and maintainer decision are distinct. Frozen roster/weights and the current viewer’s eligibility or ballot remain at the poll.
- GitHub remains authoritative for pull-request review and merge; state this once per review surface.
- Simulated runner controls must say `simulated` at the action point.
- Pricing and plan availability must stay paired with `Upcoming` until purchase is actually available.
- Empty states should retain the one actionable next step. Field validation, server rejection, transport uncertainty, stale-state notices, and retry guidance remain inline and unchanged.
