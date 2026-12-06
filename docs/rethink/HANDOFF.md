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
- Do not commit, push, open PRs, merge or deploy without Lucas's explicit authorization for that exact action (AGENTS.md).
- Don't start implementation until Lucas answers the section 14 decisions that affect it: thesis, copy/ToS stance, Stripe Connect instead of Lemon Squeezy, Teams priority, Talent, visual direction, and executing F0/F1 on `main`. Ask for the list and repos of his ~20 seed projects.
- Keep the ToS boundary: the official agent binary and the user's own login only; Tanduna never touches AI credentials, dispatches to subscriptions or pays for usage.
