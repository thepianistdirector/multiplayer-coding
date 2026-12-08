# Blockers

Decisions and actions only the owner (Lucas) can take. Each entry says what is blocked, why, and the exact action. Agents add entries here and remove them once resolved; history stays in git.

Last updated: 2026-12-08.

## Open

### 1. Prove the production Gauntlet on a real pull request

- **Blocked:** evidence that the "Tanduna Gauntlet" check runs on GitHub against tanduna.com. GitHub already reaches Cloudflare (App ping redelivered with 202, webhook delivery returned 200 on 2026-12-08).
- **Why the owner:** it needs a signed-in browser: installing the `tanduna-repositories` GitHub App on a repository and creating a project on tanduna.com with the owner's account.
- **Action:** give your Chrome agent the prompt in [docs/operations/gauntlet-prod-check-prompt.md](docs/operations/gauntlet-prod-check-prompt.md). It uses the public test repository `thepianistdirector/tanduna-gauntlet-prod-check` (created 2026-12-08, MIT) and reports both pull request results.

### 2. Cloudflare Web Analytics beacon blocked by the content security policy

- **Blocked:** a console error on every production page: `static.cloudflareinsights.com/beacon.min.js` is refused by the CSP. Cloudflare injects it automatically for tanduna.com; the token is not in the account's Web Analytics site list visible to the API.
- **Action (choose one):** (a) in the Cloudflare dashboard, Web Analytics, turn off automatic injection for tanduna.com; or (b) say you want Web Analytics, and an agent adds `static.cloudflareinsights.com` (script) and `cloudflareinsights.com` (connect) to the CSP through a reviewed PR.

### 3. Existing profiles still read "<name> on MULTIPLAYER"

- **Blocked:** accounts created before PR #58 keep the former product name in their bio; new accounts get "<name> on Tanduna".
- **Why the owner:** rewriting stored user text is a data change in production.
- **Action:** answer yes or no to a one-line migration that rewrites only bios equal to `<display name> on MULTIPLAYER` to `<display name> on Tanduna` (bios anyone edited are left alone).

### 4. Design lane model

- **Note:** the project skill `tanduna-fable-design` asks for Fable 5.1 at Medium for design sessions. Your global rule (subagents only Opus 5.5, GPT-6.2 Astra or Gemini 4 Neon; the root builds) took precedence, so the root Opus built the UI passes and Astra and Neon reviewed them.
- **Action:** confirm, or say if design work should go back to Fable.

### 5. Domain and old host

- **Note:** the Vercel project is suspended and no longer serves tanduna.com (DNS and the Worker on Cloudflare do). The domain renews on 2027-09-04.
- **Action:** none now; keep the renewal date in mind.

### 6. Dogfooding

- **Blocked:** using Tanduna for Tanduna's own roadmap needs the owner's signed-in account (creating the project, connecting this repository through the GitHub App, publishing the first quests).
- **Action:** after blocker 1 passes, ask an agent to prepare the project text and quest list; you create and publish it from your account.
