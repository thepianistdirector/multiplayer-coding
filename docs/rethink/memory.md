# Tanduna rethink — memory

Append-only learnings from working sessions: wins, mistakes and decisions with their why. Newest first.

## 2026-12-07 (later) · Gauntlet v0 (built in full, verified on the mock)

- **Lucas's answers:** verdict shown **both** on Tanduna and as a GitHub check run; a bounced PR **stays open** with its reason (the Gauntlet never closes, merges or runs code); size rule **per quest type, recommended, maintainers may change it** (S 300 / M 600 / L 1200 changed lines, lockfiles and generated files excluded, optional per-quest override up to 20000); PR links to a quest by **branch `quest/<id>` or a `Quest: <link>` line** in the body; **the PR author must be the claim holder with a linked GitHub account** (unlinked holder bounces); **"build full, test on mock"**: Lucas changes the GitHub App permissions himself and the live check is done together.
- **Shipped:** pure engine `packages/domain/src/gauntlet.ts` (link, claim, fence, size, CI → PASSED / BOUNCED / PENDING); provider-neutral `PullRequestGatePort` + live GitHub gate + mock in `packages/github/src/pull-request-gate.ts` (new client calls: get PR, list files, create/update check run); shared orchestration `packages/server/src/gauntlet.ts` over a `GauntletStore` (file fixture + Postgres, migration `0059_quest_gauntlet.sql` with forced RLS); webhook evaluation for pull_request, check_suite, check_run and status; quest page section "The Gauntlet" with the five rules, per-PR stamps and the maintainer size form; the work brief now tells agents how to open the PR.
- **Why durability is ordered (request → verdict → publish):** a verdict must never be lost and the UI must never say "On GitHub" before GitHub confirmed the check run. Rows record the request before any remote call, store the verdict with publishState PENDING, and flip to PUBLISHED only on the provider's answer; FAILED rows keep the error server-side and `reconcileGauntlet` retries them. There is no cron, so the webhook route reconciles up to 5 unfinished rows on every delivery.
- **Why unlinked PRs are ignored (no row, no check):** the Gauntlet only speaks about PRs that named a quest; a quest id from another repository's project is treated as unknown so the check never confirms that a private quest exists.
- **Why settings are outside the task revision:** the revision is hashed and signed for execution; a size rule change must not invalidate pledges. Settings live in their own table and apply from the next push.
- **Mistake:** the "unchanged verdict, don't republish" comparison failed on Postgres because jsonb reorders object keys. Compare with `canonicalize`, never with raw JSON strings of stored jsonb.
- **Mistake:** the live gate test failed because `Promise.all` interleaved requests on a queued transport; GitHub reads in the gate are sequential now (also kinder to rate limits).
- **Mistake:** the Drizzle mirror for the new tables was declared after `export const schema`, so `schema.gauntletPulls` was undefined; declare mirrors before the schema object.
- **Mistake:** a pinned migration count in `tests/pg/project-needs.pg.test.ts` (replay idempotence) had to move 58 → 59. Every new migration must update it; it is not a weakened test, it is the exact count of files.
- **Mistake (process):** a shell command with a stray `rm -f /dev/null` was refused by the auto-mode classifier; write scratch scripts with the Write tool and keep shell commands free of unrelated destructive verbs.
- **Evidence:** AUTOMATED PASS — domain 58, github 148, server file backend 816 (PG skipped), **server on Postgres 1138 pass / 44 skipped on a fresh database**, web 1363 / 129 files, typecheck, lint, format, `next build`. RLS mutation check: making the read policy `USING (true)` failed the Gauntlet RLS test, then restored. RUNTIME VERIFIED locally with the mock gate: signed webhooks produced PR 12 PASSED and PR 13 BOUNCED (claim, fence, size, CI) with the expected check-run text; quest page at 1440 and 390, anonymous and maintainer, 0 overflow, 0 console errors; keyboard save of S set the budget to 300, reset returned 600; saved / reset / invalid / forbidden notices render with status/alert roles; anonymous sees no form. **NOT TESTED: live GitHub** (`GITHUB_MODE=live` is still unsupported and `defaultAdapters` uses the mock gate).
- **Still pre-existing:** React key warning on `/p/*`, `/app/settings` 404, "Creator plans" mention in the guide.

## 2026-12-07 · Quest board, quest page, local OSS seed, neutral Pricing

- **Lucas's answers this round:** build the quest board, the quest detail page and a workspace polish; keep "We built the bouncer" as launch positioning (accepted gap until the Gauntlet ships); seed the 20 projects into a **local fixture only**; Pricing gets **neutral copy** (OSS free always, Pro/Teams "coming", no price, no checkout) until he picks the provider and price.
- **Shipped:** `/quests` board (all open quests across public projects as tickets: criteria, proof, fence, claim, brief; search, category, unclaimed-only; first 48 then "Show all"); quest page `/projects/[slug]/tasks/[id]` as a ticket (contract strip, Quests breadcrumb, agent setup button, planning record folded); "Quests" in nav and as the landing/How-it-works CTA; task rows show proof and fence; `TaskSummary` now carries `goal`, `requiredCommands`, `allowedPaths`; `pnpm seed:oss` (scripts/seed-oss.mjs).
- **Why the seed publishes through the real flow:** anonymous viewers only see tasks whose publication entry is PUBLISHED, and publishing needs planning requirements + a provider-kind review pass + an approved proposal. The seed runs that exact flow with a synthetic local review (labeled, no model) so local screens match production behavior. It refuses Postgres/DATABASE_URL.
- **Learning:** there is no cross-project task query in AppContract; the board reads each public project's open task page (fine at 26 projects; needs a server query before hundreds of projects).
- **Learning:** web tests render components with classic JSX, so new markup tests must `vi.stubGlobal('React', React)`. Hand-built `TaskSummary` fixtures (cast partials) break when the type gains fields; update the fixture, don't make UI code defensive.
- **Pre-existing, not fixed:** React "missing key" console warning on `/p/[slug]/*` pages (AppFrame/ProjectLayout/DisclosureMenu). Docs/guide still mention "Creator plans, on the pricing page" for projects created after beta; revisit when Pro is decided.
- **Evidence:** web Vitest 128 files / 1,360 tests, server 805 tests (Postgres suites skipped: no database here, so the PG path of the new TaskSummary fields is NOT TESTED at runtime), eslint, prettier, typecheck and `next build` pass; rendered `/quests`, filters, empty state and quest page at 1440 and 390 with no console errors or overflow; keyboard path on `/quests` reaches every control with a visible ring.

## 2026-12-06 (night) · F1 slice started on the real app + trailer rendered

- **Shipped to the branch:** Ticket & Stamp tokens in `apps/web/app/globals.css` (same token names, new values, so every route re-themes at once), Archivo/Inter/JetBrains Mono via next/font in `layout.tsx`, a new landing (war-on-slop hero, the 7-station route, inference-only backing, "The roadmap decides. Not the loudest PR."), "Publish your roadmap" instead of "Start a campaign", and the How it works hero. Why: tokens were the contract almost every component paints with (only cover scrims hard-code dark), so a token-level swap gave the whole app the new look with zero component rewrites.
- **Honesty rule applied:** stations and backer forms that do not run yet (Gauntlet, Record, Fuel line, Partner credits, Autopilot) carry "Soon". The hero line "We built the bouncer" is aspirational until the Gauntlet exists; re-check before a public launch claim.
- **Evidence:** web Vitest 127 files / 1,355 tests pass; eslint and prettier clean on changed files; `next build` passes (fonts fetched at build); rendered at 1440 and 390 on /, /explore, /p/neon-colony, /how-it-works, /pricing, /auth/sign-in with no console errors and no horizontal overflow; token pairs meet WCAG AA (lowest 4.68:1). Not tested: Playwright e2e suite, keyboard walk-through, screen reader.
- **Decision:** did not import the 20 seed projects into the file fixture. Why: production already shows Lucas's prepared projects from live data (`PREPARED_CAMPAIGN_SLUGS`), and changing the fixture would rewrite many test expectations. The extracted data lives in `docs/rethink/seed/seed-projects.json` (20 projects, 128 quests, sizes inferred) for a later import packet.
- **Trailer:** `docs/rethink/trailer/tanduna-trailer-16x9.mp4` and `-9x16.mp4` (40 s, H.264 + AAC, synthesized audio, no paid credits). Mistake fixed: the finalist ticket covered the headline (16:9) and clipped (9:16) because the JS unit didn't match the CSS portrait unit; JS now uses the same `--u` formula. Lesson: when JS positions elements sized by CSS vars, derive both from one formula.
- **Gotchas:** root `package.json` is `"type":"module"`, so Node scripts using `require` must be `.cjs`. Running `next build` while `next dev` runs on the same `.next` can break the dev server; stop dev first.
- **Still pending (Lucas):** subscription payment provider, Pro price/contents (the pricing page still shows the old $25 creator plan and "campaigns" wording), partner list.

## 2026-12-06 (later) · Decisions round 2

- **No USD for tasks or projects. Ever.** Backers contribute inference only: their local agent (Run/Autopilot), a capped key (OpenRouter/provider) used by Tanduna-hosted runners for claimed quests, or partner inference credits. Why: Lucas wants the community to give capacity, not money; this also removes money-transmission risk and bounty-swarm incentives. Money exists only in Pro/Teams/Talent subscriptions and partner deals. "Sign in with ChatGPT" plan route was not selected.
- **Tone: war on slop.** Name the enemy (slop), never brands or providers. Hero: "AI slop is killing open source. We built the bouncer." Brand line: "Agents welcome. Slop isn't."
- **Launch trailer:** 30–45 s motion piece (kinetic type + animated UI), 16:9 and 9:16 for X, no paid generation credits.
- **Order:** OSS first; Pro + Talent one week later; Teams/enterprise in 3–4 weeks. Payment provider for subscriptions: Lucas decides in a few days.
- **Visual:** Ticket & Stamp approved; cut text.
- **Seed projects:** the 20 public thepianistdirector repos from Sep 2026 (commonwild, motion-foundry, lore-commons, patchwork-studio, compute-commons, context-harbor, drift-concord, folio-commons, intent-relay, manyfold-lands, matter-commons, rehearsal-worlds, wonder-relay, civic-safelab, renewal-engine, earth-rehearsal, vital-rehearsal, grid-horizons, research-continuum, lean-model-lab). They carry ROADMAP.md, TASKS.md, project-plan.json and task-contracts.json → use them as quest sources.
- **Proceed** with implementation on top of `origin/main`.
- Learning: `.claude/skills/tanduna-fable-design` still describes the superseded Linear/crowdfunding direction and USD-equivalent pledges; it must be updated to Ticket & Stamp + inference-only Fuel. No claude.ai UI design skills were found via skill search.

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
