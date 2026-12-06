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
- Branch `ccr-606d4fc3-hikzu8` already merges `origin/main` and carries the F1 start: re-theme, new landing, trailer, seed data in `docs/rethink/seed/`. Done since: `/quests` board, quest page as a ticket, `pnpm seed:oss` local fixture, neutral Pricing. Next safe packet: Gauntlet v0 (fence, size and CI verdict on the PR before maintainer review; GitHub adapter work, so T2 review), then a server-side cross-project quest query, then Record (merged work alive at 30 days).
- Keep the ToS boundary: the official agent binary and the user's own login only; Tanduna never touches AI credentials, dispatches to subscriptions or pays for usage.
