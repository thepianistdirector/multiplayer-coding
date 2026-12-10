# Progress

Rework plan: [issue #203](https://github.com/thepianistdirector/multiplayer-coding/issues/203). Audit behind it: [docs/rethink/2026-12-09-audit.md](docs/rethink/2026-12-09-audit.md). Owner actions: [BLOCKERS.md](BLOCKERS.md).

## A. Delete

- [x] A1 Clean repo, honest CI (#204)
- [x] A2 Dormant features
  - [x] Runners, runs, pull pages, build slots, releases, treasury (#205)
  - [x] Jams (#206)
  - [x] Billing and `/pricing` (#207)
  - [x] Supabase sign-in (#208)
  - [x] Needs (#209)
  - [x] Organizations (#210; pages only, server methods go with the tables in A5)
- [x] A3 Conversation features
  - [x] Quest questions (#211; tables go in A5)
  - [x] Project follows (#212; tables go in A5)
  - [x] Channels and threads: web app and MCP (#213)
  - [x] Channels and threads: server and the realtime package (#214; tables go in A5)
- [ ] A4 One backend
  - [x] Web tests run on PostgreSQL
  - [ ] Server tests run on PostgreSQL
  - [ ] File backend deleted; local development on PostgreSQL
- [ ] A5 Drop dormant tables

## B. The loop

- [ ] B1 Publish in one step
- [ ] B2 Organization repositories and co-maintainers
- [ ] B3 Claims that end
- [ ] B4 Review queue and notifications
- [ ] B5 A Gauntlet that matches its promise
- [ ] B6 Agent handoff and MCP
- [ ] B7 A quest from a GitHub issue

## C. One interface

- [ ] C1 Design system, layout, quest page
- [ ] C2 Board, projects and project tabs
- [ ] C3 Me, Record, sign-in, landing
- [ ] C4 Docs, page titles, redirects
