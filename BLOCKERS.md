# Blockers

Decisions and actions only the owner (Lucas) can take. Each entry says what is blocked, why, and the exact action. Agents add entries here and remove them once resolved; history stays in git.

Last updated: 2026-12-09 13:40 UTC (production database over quota, item 13). Resolved 2026-12-09: the production Gauntlet is proven on real pull requests (see `docs/operations/gauntlet-prod-check-prompt.md`); Tanduna exists as its own project on tanduna.com with its roadmap and 52 published quests. Shipped later that night: contributors link GitHub from Profile settings (#141), and Record v1 shows merged quest pull requests that passed the Gauntlet on public profiles (#142, migration 0070).

## Open

### 13. URGENT: the production database is over its Neon quota (tanduna.com partly down)

- **Since:** 2026-12-09 about 13:10 UTC. Every connection to the production Postgres (Neon endpoint `ep-proud-thunder-aw8i9zzm`, us-east-1) is refused with `ERROR: Your account or project has exceeded the quota. Upgrade your plan to increase limits.` No deploy happened then; the last one (Worker d2c618f0, 12:58 UTC) was verified at 13:00.
- **Down:** every page that reads data returns 500: `/quests`, `/explore`, project and quest pages, the app and MCP. GitHub App webhooks return 500 too, so the Gauntlet cannot check new pull requests (PR #169's check is stuck on "Waiting for CI", PR #170 has none). **Still up:** `/how-it-works`, `/pricing`, `/guide` and `/api/v1/health`, and since #172 the landing (`/`), which says live projects are offline.
- **Why the owner:** raising the limit is a Neon plan change (spend), or a wait for a monthly reset; both are your decision. Agents have no Neon account access.
- **Action:** open the Neon console for that project → Billing / Usage and see which limit was hit:
  - **Compute hours or data transfer:** these reset each billing month. Waiting is an option only if Neon shows a reset time you accept; otherwise upgrade the plan.
  - **Storage only:** over the storage limit Neon blocks writes, not connections, so it would not explain the refused connections. Ask Neon support why the compute is suspended, and choose between upgrading and asking an agent to reduce what grew.
- **Likely limit (agent's estimate, not measured):** network transfer (egress), 5 GB per project per month on Free. The project was created 2026-12-08 02:44 UTC and cut about 34 hours later. This endpoint alone could not have used the 100 CU-hour allowance: at its fixed 0.25 CU it used at most ~8.6. The allowance covers the whole project, so confirm project-wide compute in Usage. Storage over the limit blocks writes, not connections. The main suspect was every `/quests` and landing visit reading 500+ whole quests; #173 now reads only the shown columns and #174 caches the public reads for 30 s.
- **Cost on the Launch plan, always-on scenario** (neon.com/pricing, 2026-12-09; whether the cron keeps compute awake is unverified, see below):
  - Production compute: $19.35/month if it runs at 0.25 CU for all 730 hours ($0.106 per CU-hour).
  - Staging compute: the same again if it runs at that size all month.
  - Storage: $0.35 per GB-month (1 GB held all month is $0.35); retained history is billed separately.
  - Egress: if production used 5 GB in 34.4 hours and that average continued, about 106 GB per month, inside the 500 GB included per project. Actual rates before and after #173/#174 are unknown.
  - Total: about $20 (production only) to $40 a month in this scenario, with no monthly minimum; less if compute scales to zero.
- **After it is back:** say "database is back". An agent redelivers the GitHub webhook deliveries that failed since 13:10 UTC (GitHub keeps them for redelivery for three days only), reconciles any older affected pull request against GitHub, including PRs #169 and #170, and verifies production.
- **Possible contributor (unverified):** the Worker's `*/5 * * * *` cron (Gauntlet reconcile) may keep a scale-to-zero compute awake. Compare Neon's compute history with the Worker's cron logs and other database traffic before proposing a change; checking for pending work could itself wake the database.

### 0. The repository's default branch is not `main`

- **Note:** GitHub reports `codex/tanduna-remote-20260905` as the default branch of `thepianistdirector/multiplayer-coding`. The Tanduna project on tanduna.com (`/projects/tanduna`, created 2026-12-09 with its roadmap and 52 published quests) pins every quest to `main`, which is where work lands, so nothing is blocked today. Tools that follow the default branch (new pull requests opened from GitHub's web page, some integrations) start from the old branch.
- **Why the owner:** the default branch is a GitHub repository setting.
- **Action:** in GitHub, Settings → General → Default branch, switch to `main` (or say to leave it).

### 1. Merge or close the Gauntlet proof pull request

- **Note:** [tanduna-gauntlet-prod-check PR #1](https://github.com/thepianistdirector/tanduna-gauntlet-prod-check/pull/1) passed all five Gauntlet checks in production on 2026-12-09 and is still open. The test project on tanduna.com was deleted at your request; the repository stays.
- **Action:** merge or close it, as you prefer. Nothing depends on it.

### 2. Cloudflare Web Analytics beacon blocked by the content security policy

- **Blocked:** a console error on every production page: `static.cloudflareinsights.com/beacon.min.js` is refused by the CSP. Cloudflare injects it automatically for tanduna.com; the token is not in the account's Web Analytics site list visible to the API.
- **Action (choose one):** (a) in the Cloudflare dashboard, Web Analytics, turn off automatic injection for tanduna.com; or (b) say you want Web Analytics, and an agent adds `static.cloudflareinsights.com` (script) and `cloudflareinsights.com` (connect) to the CSP through a reviewed PR.

### 3. Older accounts still store "<name> on MULTIPLAYER" as their bio

- **Blocked:** accounts created before PR #58 can keep the former product name in their stored bio; new accounts get "<name> on Tanduna". Since PR #85 the public profile leaves out a bio that is exactly "<name> on Tanduna" or "<name> on MULTIPLAYER" for the account's current display name or username. A legacy bio whose name no longer matches (for example after a display-name change) still shows. Settings → Profile loads the stored bio into the editor.
- **Why the owner:** rewriting stored user text is a data change in production.
- **Action:** answer yes or no to a one-line migration that rewrites bios exactly equal to `<display name> on MULTIPLAYER` to `<display name> on Tanduna`. It matches the text, not edit history: a bio someone edited back to exactly that text is rewritten too.

### 4. Design lane model

- **Note:** the project skill `tanduna-fable-design` asks for Fable 5.1 at Medium for design sessions. Your global rule (subagents only Opus 5.5, GPT-6.2 Astra or Gemini 4 Neon; the root builds) took precedence, so the root Opus built the UI passes and Astra and Neon reviewed them.
- **Action:** confirm, or say if design work should go back to Fable.

### 5. Domain and old host

- **Note:** the Vercel project is suspended and no longer serves tanduna.com (DNS and the Worker on Cloudflare do). The domain renews on 2027-09-04.
- **Action:** before 2027-09-04, reactivate the suspended Vercel account (the domain renews through it) or transfer tanduna.com to another registrar.

### 7. Free the email of deleted Clerk users

- **Blocked:** a person who deletes their Clerk account and signs up again with the same email gets "This email is already linked to another account": the old app account keeps the address. PR #65 (merged and live since 2026-12-08) refuses to create an account when the Clerk deletion is recorded first; an account created before the deletion still keeps the email, as do all existing ones.
- **Why the owner:** the reviewed design (#63, revision 2: replace the email with a placeholder, keep the account and its content) also has to void outstanding magic links and private-project invitations for that address, which changes two auth surfaces. Review found four open blockers in it (#63, comment of 2026-12-08).
- **Action:** say whether to build it with that scope (magic-link locking and invitation voiding included, five review rounds), or keep the current behaviour (deleted users cannot reuse their email).

### 8. Delete the stray Worker `tanduna-staging-production`

- **What happened:** on 2026-12-08, between about 07:40 and 08:38 UTC, four deploys went to a Worker named `tanduna-staging-production` instead of `tanduna`. They came from an old config without `env.production`, and wrangler then deploys to `<name>-<env>` without warning. tanduna.com was not affected; the merged changes reached it at 08:38 UTC. That Worker is a production build on the staging database binding. Its workers.dev address was disabled through the API; it answers 404. To prevent a repeat, the deploy steps in `docs/rethink/memory.md` now say to check that the deploy config names `tanduna`, dry-run first, and match the new version in `tanduna`'s deployment history. This is a manual step; no script enforces it.
- **Why the owner:** deleting a Worker is irreversible.
- **Action:** in the Cloudflare dashboard, Workers & Pages → `tanduna-staging-production` → Settings → Delete.

### 9. Record v1 has no way to hide it

- **Note:** since #142 (live 2026-12-09), a public profile lists up to 50 of the person's earned records: quest pull requests merged after the Gauntlet passed on GitHub, while the project is public and the quest is published and not superseded. A record is earned only by someone whose GitHub account is linked when the pull request merges; linking later does not add earlier merges. There is no switch to hide the list.
- **Why the owner:** whether contribution history is opt-out is a product and privacy choice.
- **Action:** say "keep it" or "add a hide switch" (a small, reviewed PR: one profile setting read by `public_quest_records`).

### 10. Check the GitHub link button while signed in

- **Note:** #141 added Settings → Profile → GitHub account → "Link GitHub account". Captures on the box show the section, but the box cannot run GitHub's authorization, and production pages need a sign-in, so the live button and its return were not exercised end to end.
- **Action:** paste this into the Claude with access to your Chrome: "Open https://tanduna.com/app/settings/profile while signed in. In the GitHub account section, if it says Linked as @<login>, report the login and stop. If it says GitHub linking is not configured on this server, report that text and stop. Otherwise click Link GitHub account, approve the Tanduna authorization on GitHub, and report the text the section shows when you are back (expected: Linked as @<your login> and 'GitHub account linked.'), with a screenshot."


### 11. Check the category setter through MCP once
- **Note:** #163 shipped on 2026-12-09 (Worker 9d093fb7). It adds `tanduna.projects.set_category` and a Category form at `/p/<slug>/details`.
  - Migration 0074 was checked in production as the owner inside a rolled-back transaction: a set works, a stale expected value conflicts, and nothing was kept.
  - The agent's MCP client loaded its tool list before the deploy, so the authenticated MCP call was not exercised.
- **Action:** paste this into a Claude session connected to Tanduna's MCP: "Read tanduna.projects.get for projectSlug tanduna. If project.category is not exactly `tools`, report it and stop. Call tanduna.projects.set_category with expectedCategory `tools` and category `developer tools`; on CONFLICT, report it and stop. Read the project again and report its category. Then call set_category with expectedCategory `developer tools` and category `tools`, and read again (expected: `tools`). Now call tanduna.projects.set_category once more with projectSlug `tanduna`, expectedCategory `developer tools` and category `tools`, and report the result (expected: CONFLICT, because the category is already `tools`). Finally read tanduna.projects.get for projectSlug tanduna again and report project.category (expected: `tools`, unchanged by the refused call)."

### 12. Choose categories for your 22 projects
- **Note:** every production project was saved with the fallback category `tools`. Explore labels each card "Open source · tools", and card art leans toward the workshop picture. Since #163 an owner can change it at `/p/<slug>/details` or with `tanduna.projects.set_category`.
- **Why the owner:** they are your projects' public labels. Design review #162 asked for bulk recategorization to be a separate, owner-approved data change.
- **Action:** say "propose them". An agent then shows you a table of the 22 projects with each current category and a proposed one (such as games, science, climate or developer tools) and changes nothing yet. You approve or amend the table; only then does it apply the approved rows with compare-and-swap, using the current values shown in the table as the expected values, and list each change in the morning summary. Or set them yourself.
