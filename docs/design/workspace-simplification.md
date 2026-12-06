# Workspace simplification

September 7, 2026. Owner request: simplify the workspace from first principles so people immediately understand where to talk, choose direction and contribute. Implementation is locally verified; production and owner acceptance require a release record.

## Organize around a person's job

The workspace is a project people build together. Everyday navigation should reflect their work, rather than every object in the database.

| Area | Why it exists | What belongs here |
| --- | --- | --- |
| Overview | Understand the project and find useful next work. | Identity, short proposal/task summaries, repository details and contextual records. |
| Channels | Talk with the people building the project. | Existing conversations and composers; no new chat abstraction. |
| Proposals | Compare alternatives and choose direction. | Discussion, eligible personal ballots, explicit maintainer decisions and their preserved plans. |
| Tasks | Find and carry out concrete work. | Current tasks, availability, claims, instructions and delivery requirements. |

Overview, Proposals and Tasks are the three primary section links. Existing channel rows remain visible on desktop and accessible in the mobile menu. A Project disclosure holds Members, Pulls and Releases. Builds and Treasury remain contextual links in Overview details. Presentation editing belongs in one maintainer-only disclosure. These records and settings do not need equal prominence beside everyday work.

## Make the next action clear

The proposal list groups Voting first, then Discussion and Drafts. History contains the actual recorded states; deferred, cancelled and draft content is never mislabeled as an approved decision. Existing settled URLs show history only and offer All to recover the complete view. New appears once and only when the viewer has proposal.create.

Inside a proposal, the complete authored body precedes the options and ballot. A compact standing line shows the viewer's actual eligibility, ballot weight or saved ballot. Exact weighted parts and the frozen roster remain available in disclosures. A late joiner does not gain a ballot in a frozen roster. A personal ballot does not record the maintainer's decision.

Maintainer decision controls follow the ballot in their own disclosure. Opening voting retains its irreversible warning, and approval still requires an explicit allowed option. Recorded outcomes are visible. Long frozen plans follow the ballot, with short anchors for long content. An actually published plan retains its existing Roadmap link. Frozen approved direction and the current task queue remain distinct: separate plans do not become an invented global wave sequence.

Task filters collapse when unused and open when the URL contains an active filter. Native GET parameters, sorting, cursor recovery and availability semantics remain. The Overview task action must link to the work named by its label; an underway action cannot select a filter that hides underway work.

Published direction is reachable from a quiet Roadmap link beneath the Overview proposal summary. It appears only when the existing viewer-scoped published-plan query returns a header. Joining a project also preserves the campaign page's Roadmap shortcut. Both links open the existing aggregate of independently approved plans; they do not select one plan as the current strategy or add a primary section.

## Keep task questions in context

A conversation is where people explore an issue. A proposal is where the project compares alternatives and chooses direction. A task question records a specific uncertainty that blocks a particular revision of the work. It belongs beside that task's acceptance criteria, without another workspace destination.

Eligible contributors use Ask. A maintainer explicitly records Wait, Continue or Stop with an answer; a decided poll is optional evidence. The latest answer stays visible, and History reveals older decisions. Neither a chat reply nor a poll result resolves the question automatically. An answer about an earlier task revision is shown as Earlier and does not silently apply to changed work.

The web form retains an uncertain attempt for exact Retry and can Reload the current record in place. Reload does not confirm a write or replace the original attempt. The original public account identity remains bound to the form so switching accounts cannot silently attribute the same attempt to someone else. Full navigation is outside draft-retention guarantees. The consumer has local browser evidence; current-head CI and actual target verification remain separate release gates.

## Rules for future additions

- Give each area one distinct job. Prefer context inside that area over another primary destination.
- Use short, familiar labels, normally one word. Keep extra wording when it explains eligibility, uncertainty or an irreversible action.
- Place creation beside its list and editing beside its object. Avoid duplicate global shortcuts.
- Use actual saved state and capabilities. A hidden button does not replace server authorization, and a local result does not establish provider success.
- Preserve deep links, keyboard access, mobile behavior, full user content and recovery paths when reducing visible controls.

The simplification changes presentation, not execution or source-control authority. The audit also identified older Builds/run and Pull-review behavior that needs separate disposition; moving links does not establish live runner execution or authoritative GitHub review. GitHub remains authoritative for repositories, pull requests, reviews, checks and releases.

## Evidence boundary

Actual restricted Fable 5.1 Medium authored the UI. Root reviewed the complete 14-path change and an independent reviewer closed three reproduced regressions: misleading task destination, settled-filter semantics and the previously rejected proposal glyph. Root verifies native role/content/form behavior at 1440, 390 and 320 pixels, plus menu hydration and mutation/recovery paths. The matching handoff records exact commands, failures, corrections and release disposition; this design note is not a production or full-product completion claim.
