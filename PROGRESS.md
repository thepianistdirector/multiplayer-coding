# Progress

Rework plan: [issue #203](https://github.com/thepianistdirector/multiplayer-coding/issues/203). Audit behind it: [docs/rethink/2026-12-09-audit.md](docs/rethink/2026-12-09-audit.md). Owner actions: [BLOCKERS.md](BLOCKERS.md).

## December 11 follow-up

- [#281](https://github.com/thepianistdirector/multiplayer-coding/pull/281) made long code examples keyboard accessible. On the live ML-Q66 ticket a keyboard could reach both ends of a 920 px example and leave it at 390 and 1440 px.
- [#280](https://github.com/thepianistdirector/multiplayer-coding/pull/280) aligned the board, project quest lists and MCP. At verification time all 899 public results across 19 pages agreed with the available filter. That was 282 available, 616 waiting and one held.
- The owner approved recording only verified work. TD-202 and TD-203 now link to merged PRs #190 and #198 in production. TD-204 remains open until the earlier pull request verdicts ship and the criteria are verified. Skip the update if its revision or claim changes.
- The obsolete GitHub review queue PR #202 was closed. Its branch remains. #224 provides review in production.
- The root owns the interface redesign. The [release checklist](https://github.com/thepianistdirector/multiplayer-coding/issues/203#issuecomment-7633022092) tracks the reviewed revision, deployment and production evidence.

## A. Delete

- [x] A1 Clean repo, honest CI (#204)
- [x] A2 Dormant features
  - [x] Runners, runs, pull pages, build slots, releases, treasury (#205)
  - [x] Jams (#206)
  - [x] Billing and `/pricing` (#207)
  - [x] Supabase sign-in (#208)
  - [x] Needs (#209)
  - [x] Organizations (#210; pages only, the permission functions still read the tables, see A5)
  - [x] Join links, join requests and builder slots: the server methods nothing called (#262; the link table is dropped by A5, the request tables remain)
- [x] A3 Conversation features
  - [x] Quest questions (#211; tables dropped by A5)
  - [x] Project follows (#212; table dropped by A5)
  - [x] Channels and threads: web app and MCP (#213)
  - [x] Channels and threads: server and the realtime package (#214; tables dropped by A5)
- [x] A4 One backend
  - [x] Web tests run on PostgreSQL
  - [x] Server tests run on PostgreSQL
  - [x] File backend deleted; local development on PostgreSQL
- [ ] A5 Drop dormant tables
  - [x] Migration 0084 drops 24 tables, 3 columns and 48 functions nothing reads. Applied in production on 2026-12-11.
  - [x] Server code: reading and editing organizations, which no page or agent tool called
  - [x] Server code: the sign-in from before Clerk (GitHub OAuth, emailed links, email verification)
  - [x] Database: that sign-in's four tables and eleven functions (migration 0085; the tables were empty)
  - [ ] Still read by live code or permission functions: organizations and their members; invites, join and builder requests; runs, pledges, leases, manifests and build slots; jams and jam teams

## B. The loop

Deployed on 2026-12-10, with migrations 0077–0083.

- [ ] B1 Publish in one step
  - [x] One-step publishing in the web app and MCP (#218, migration 0077)
  - [ ] Remove polls and plan review (web pages gone in #220, the paid reviewer in #264, plan withdrawal, corrections and agent review after them; polls, drafts, submission and the tables remain)
  - [ ] Waves, order and dependencies move onto the quest
- [x] B2 Organization repositories and co-maintainers (#222, #223, migration 0079)
- [x] B3 Claims that end (#219, migration 0078)
- [x] B4 Review queue and notifications (#224, migration 0080; a notice when your quest is merged, migration 0083)
- [x] B5 A Gauntlet that matches its promise (#225, #226, migration 0081)
- [x] B6 Agent handoff and MCP
  - [x] One-screen brief and "Copy for my agent" (#227, #228)
  - [x] Short quest branches (#229, migration 0082)
  - [x] MCP: removed tools nobody needs (#230)
  - [x] MCP: six `quests.*` tools replace the task tools (#231)
  - [x] MCP: one `projects.update`, `me.get`, `review.list` (12 tools)
- [x] B7 A quest from a GitHub issue

## C. One interface

Deployed on 2026-12-10.

- [x] C1 Design system, layout, quest page (#234, #235, #236, #237, #253)
- [x] C2 Board, projects and project tabs (#238, #239, #241, #248, #251, #252, #255, #257, #258, #260)
- [x] C3 Me, Record, sign-in, landing
  - [x] Home page, signed-in home and Record (#240, #243, #244)
  - [x] Sign-in: the Clerk widget follows the night theme (#265, checked on tanduna.com on 2026-12-10)
  - [x] Landing first byte under 1 s: 0.45 to 0.96 s over three loads after the deploy (4.3 s before)
- [x] C4 Docs, page titles, redirects (#242, #245, #246, #256, #259)

Also merged: the browser tests run again in CI (#250), web functions nothing called are deleted (#254), rough edges on settings, docs and the home page are fixed (#261), and claim dates, category names and roadmap separators read the same everywhere (#266).

Checked on tanduna.com on 2026-12-11: axe on 14 public pages at 1280 and 390 px, light and dark, found no serious violation. It found two labels outside any page region, fixed together with a gap: a person's name on a quest or on Members now opens their Record.
