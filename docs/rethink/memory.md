# Tanduna rethink — memory

Append-only learnings from working sessions: wins, mistakes and decisions with their why. Newest first.

## 2026-12-06 · First-principles rethink session (Claude, cloud session)

### Decisions from Lucas (interview)
- Goal for the next 1–3 months: traction, investment, portfolio and a sustainable business — all four.
- Scope: **concept first** (rethink doc + clickable prototype) before deciding what code to rewrite.
- Launch hero: **both sides at once** (maintainers + contributors).
- Money path: Lucas wants all options considered (bounties, BYOK with cap, inference pool) and asked Claude to design it.
- Anti-slop pains: unrequested PRs, review cost, low quality and coordination — all four.
- Provider ToS stance: Lucas chose **"aggressive, iterate later"**. Claude kept the mechanism compliant-by-construction and flagged risky copy; copy choice stays open (decision 2 in the doc).
- Hooks: verifiable reputation, power in the project, game. Not chosen: live feed of agents working.
- Governance: **configurable per project**.
- Revenue: Pro plan, OSS always free, labeled sponsored placements/partnerships with dev-tool companies (trials/credits for contributors), donations; Tanduna itself is a project on Tanduna. Take rate on money and compute margin were **not** chosen.
- Contributor mode: manual run first, Autopilot daemon as level 2.
- Visual: "surprise me" → Claude chose **Ticket & Stamp** (cobalt, vermilion stamp, highlighter yellow for money; Archivo + Inter + JetBrains Mono).
- Distribution: starting from zero, plus ~20 OSS projects Lucas designed for Tanduna.
- Language: strategy doc in Spanish, product/prototype in English.
- Name stays Tanduna; tagline open. Claude recommends "Lend your agent to open source."
- Authorized: commit + push to the session branch. No PR, no merge, no deploy.

### Learnings (why they matter)
- **Win:** reframing from "crowdfunding agent capacity" to an **admission layer — pay for review, not for PRs** is supported by evidence (agents start 40%+ of GitHub PRs; curl ended its bounty; open bounties attract swarms; Expensify's spec→assign→paid-review model is the healthy one).
- **Win:** most of the existing backend maps onto the new model (immutable task revisions → quest contract, briefs, claims, polls/voting power, MCP, GitHub App, lease protocol, Rust runner crates). The rethink is mainly product + UI.
- **Risk found:** Lemon Squeezy (the previously chosen payments provider) prohibits marketplaces and reportedly shuts down 2027-03-31 → use Stripe Connect for Fuel/rewards; never custody funds.
- **Risk found:** Gemini CLI no longer serves consumer tiers (since 2026-06-18) → don't list it as a contributor agent.
- **ToS boundary:** official agent binary + the user's own login + projects the user chose is defensible; Tanduna touching credentials, dispatching to subscriptions, paying for usage, or "donate/share/pool your subscription" copy crosses the line. OpenAI's "Sign in with ChatGPT" is a sanctioned path worth applying to.
- **Context gotcha:** the session branch `ccr-606d4fc3-hikzu8` is 215 commits behind `origin/main` (last activity 2026-09-08). Lucas's Mac had a dirty checkout not on the remote. Start implementation from `origin/main` on a new branch.
- **Environment gotcha:** tanduna.com is unreachable from the cloud container (proxy). Audit the UI by running `main` locally with the file fixture (see docs/operations/local-development.md); seeded login `bob@local.test` / `password123`.
- **Mistake avoided:** the first hero copy ("sits idle… point it at a roadmap") was close to "put your idle Claude to work for others"; added the "Your machine, your login… Tanduna never sees your AI credentials" line.
- **Process note:** Lucas wants clarifying questions before non-trivial work and learnings persisted every session; bake both into handoffs (see HANDOFF.md).
