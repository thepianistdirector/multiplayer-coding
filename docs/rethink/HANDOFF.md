# Handoff prompt — Tanduna after the December 2026 rethink

Paste into the next session working on this repository.

---

You are continuing Tanduna after the first-principles rethink of 2026-12-06. Read, in this order:
1. `docs/rethink/2026-12-06-tanduna-first-principles.md` (Spanish): the thesis, mechanics, business model, risks, the plan and **section 14: open decisions**.
2. `docs/rethink/memory.md`: decisions Lucas made in the interview and the learnings, with their why.
3. `docs/rethink/prototype/index.html`: the English clickable prototype ("Ticket & Stamp" direction). Open it in a browser with hash routes `#home`, `#quests`, `#quest-MF-041`, `#project`, `#review`, `#night`, `#record`, `#season`, `#new`.
4. `AGENTS.md` and the latest entry of `.planning/STATE.md` on `origin/main`.

Working rules Lucas set — follow them every session:
- **Before any non-trivial task, ask clarifying questions first**: surface doubts, missing context and open decisions, and dig for the underlying need. Never assume. Use the native question UI.
- **Persist learnings every session**: append wins, mistakes and decisions with their why to `docs/rethink/memory.md` (and any connected `memory.md`), and to your memory system if you have one. Include both habits in any handoff prompt you write.
- Communicate with Lucas in Spanish (rioplatense); product UI and code in English.

Starting point:
- Base new work on `origin/main` (the old session branch is 215 commits behind). Do not discard Lucas's work; check for unpushed work first.
- Do not commit, push, open PRs, merge or deploy without Lucas's explicit authorization for that exact action (AGENTS.md). Commit + push to the session branch was authorized on 2026-12-06; PR, merge and deploy were not.
- Lucas answered most section 14 decisions (see memory.md, round 2): inference-only Fuel, war-on-slop tone, OSS first then Pro + Talent in ~1 week and Teams in 3–4 weeks, Ticket & Stamp approved, proceed on `main`. Still open: payment provider, Pro price/contents, partner list — ask before touching pricing or checkout.
- Branch `ccr-606d4fc3-hikzu8` already merges `origin/main` and carries the F1 start: re-theme, new landing, trailer, seed data in `docs/rethink/seed/`. Done since: `/quests` board, quest page as a ticket, `pnpm seed:oss` local fixture, neutral Pricing, and **Gauntlet v0** (link, claim, fence, size and CI verdict per pull request; Tanduna page + GitHub check run; maintainer size rule; migration 0059). Read the 2026-12-07 (later) entry in memory.md before touching it.
- Gauntlet status: built in full and verified on the **mock** gate only. Live GitHub is NOT TESTED and NOT WIRED: `defaultAdapters` always injects `createMockPullRequestGate()`; the live gate (`createGitHubPullRequestGate(appClient)`) is unit-tested but no runtime uses it. The landing's Gauntlet station stays "Soon" until live evidence exists.
- **Next packet 1 — live Gauntlet, together with Lucas (ask first, T2 review):**
  1. Lucas updates the GitHub App himself: permissions Checks read & write, Pull requests read, Contents read, Commit statuses read; events pull_request, check_suite, check_run, status. Do not change GitHub settings yourself.
  2. Wire the live gate behind an explicit flag (e.g. `GAUNTLET_MODE=live`, default mock) using the app client from `GITHUB_CONNECTION_MODE=live`; refuse live mode without that connection.
  3. On a throwaway repository Lucas chooses: a linked PR that passes, one that bounces on each rule, a fork PR (head-sha path), a re-run from the check's "Re-run" button, and a forced publish failure that `reconcileGauntlet` recovers. Record request ids and screenshots of the check run.
  4. Only then flip the landing station from "Soon" and re-check the hero line "We built the bouncer".
  Note: there is no cron; unfinished verdicts are retried on every webhook delivery (up to 5). Decide with Lucas whether that is enough before launch.
- Next packet 2: a server-side cross-project quest query for `/quests` (today it reads each public project's open task page). Then Record (merged work alive at 30 days).
- Any new migration must also bump the pinned count in `packages/server/tests/pg/project-needs.pg.test.ts`.
- Keep the ToS boundary: the official agent binary and the user's own login only; Tanduna never touches AI credentials, dispatches to subscriptions or pays for usage.
