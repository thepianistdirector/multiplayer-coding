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
- Gauntlet status: built in full and verified on the mock gate. The **first live run (2026-12-07, sandbox `thepianistdirector/tanduna-gauntlet-sandbox`, dev App `tanduna-gauntlet-dev-vswj`) found real bugs, now fixed on this branch but NOT yet re-verified live:** duplicate check runs from concurrent deliveries (14 on one PR) → per-PR lease (migration **0060**), adoption of our existing run, `check_suite.completed` no longer a trigger; Re-run now always writes a new run; clear "This quest is not linked to this repository." message; webhook response lists `reconciled`; `saveApp` works under `next dev`. The "every quest unknown" result was a seed bug (quests had no repository). Read the 2026-12-07 (late night) entry in memory.md. `GAUNTLET_MODE=live` (default `mock`) uses the `GITHUB_CONNECTION_MODE=live` App client and passes `GITHUB_APP_ID` so only this App's runs are adopted; `GAUNTLET_FAULT_PUBLISH_FAILURES=<1-9>` (refused in production) fails that many first writes. The landing's Gauntlet station stays "Soon" until the re-test passes.
- **Next packet 1 — live Gauntlet re-test (T2), with Lucas's browser agent:** local server behind the cloudflared quick tunnel, dev App already configured (Lucas's agent changes GitHub settings, never you). Scripts live in the session scratchpad: `live-server.sh` (env, secrets read from files), `live-reseed.mjs` (after the real connect flow: sets each test quest's repository through `updateTask`, links alice to a fake GitHub id), `reseed-when-connected.sh` (waits for PART A, reseeds, restarts with `FAULTS=2`). The re-test needs no new PRs: redeliver the original `pull_request.opened` deliveries, then re-run the billing-locked `ci` jobs, then press Re-run on PR #2. Expected per PR: #1, #2, #6, #9 success; #3 Claim; #4 Fence; #5 Size (10 > 5); #7 Link conflict; #8 no check. Own run counts per head must not grow except +1 on PR #2 (baseline in `own-runs-baseline.txt`). Fault: the redelivery of PR #1's opened delivery must return `publishState FAILED` in both `gauntlet` and `reconciled`, the check text stays old, and the ping redelivery's `reconciled` shows `PUBLISHED` on the same run id.
  Then: flip the landing station from "Soon" only with that evidence, and decide with Lucas whether retry-on-webhook is enough (there is no cron).
- Next packet 2: a server-side cross-project quest query for `/quests` (today it reads each public project's open task page). Then Record (merged work alive at 30 days).
- Any new migration must also bump the pinned count in `packages/server/tests/pg/project-needs.pg.test.ts`.
- Keep the ToS boundary: the official agent binary and the user's own login only; Tanduna never touches AI credentials, dispatches to subscriptions or pays for usage.
