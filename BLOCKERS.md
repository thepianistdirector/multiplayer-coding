# Blockers

Decisions and actions only the owner (Lucas) can take. Each entry says what is blocked, why, and the exact action. Agents add entries here and remove them once resolved; history stays in git.

Last updated: 2026-12-08.

## Open

### 1. No quest can be published in production (blocks the Gauntlet and the quest board)

- **Likely blocked:** publishing any task. Publication requires a passed task-publication review. The production Worker sets no `TANDUNA_TASK_REVIEW_MODE` and holds no review-provider key (checked by variable and secret names on 2026-12-08), so its web review mode resolves to `disabled` (`apps/web/lib/task-publication-web.ts`). Not verified: whether a separate review worker serves the new production database. Without publication nobody can claim a quest, the Gauntlet's Link and Claim checks cannot pass, and the quest board shows nothing.
- **First step:** the browser prompt in item 2 stops at step 5 and reports exactly what the review does; that settles it.
- **Why the owner:** every option is a spend or a governance decision.
- **Also needed, whichever option:** a plan is sent back until every task in it has planning requirements (repository, base branch, full base commit, models, testing). The web cannot save them; the maintainer's agent saves them with the MCP tool `tanduna.tasks.set_requirements`. The task page says so since PR #64. A web form for them is a follow-up packet on #44.
- **Action (choose one):** (a) enable the model review: approve a provider key and a monthly budget, and an agent wires it through a reviewed PR; (b) approve a maintainer-attested publication path for the beta (a governance change, reviewed as one); or (c) keep publication closed for now. Analysis: issue #44, comment of 2026-12-08.

### 2. Prove the production Gauntlet on a real pull request

- **Blocked:** evidence that the "Tanduna Gauntlet" check runs on GitHub against tanduna.com. GitHub already reaches Cloudflare (App ping redelivered with 202, webhook delivery returned 200 on 2026-12-08). Web-created quests now name their project's repository (PR #61), which the Link check needs. Depends on item 1.
- **Why the owner:** it needs a signed-in browser: installing the `tanduna-repositories` GitHub App on a repository and creating a project on tanduna.com with the owner's account.
- **Action:** once item 1 is resolved, and after your coding agent (connected to tanduna.com through MCP) has saved the quest's planning requirements (see item 1), give your Chrome agent the prompt in [docs/operations/gauntlet-prod-check-prompt.md](docs/operations/gauntlet-prod-check-prompt.md). It uses the public test repository `thepianistdirector/tanduna-gauntlet-prod-check` (created 2026-12-08, MIT) and reports both pull request results.

### 3. Cloudflare Web Analytics beacon blocked by the content security policy

- **Blocked:** a console error on every production page: `static.cloudflareinsights.com/beacon.min.js` is refused by the CSP. Cloudflare injects it automatically for tanduna.com; the token is not in the account's Web Analytics site list visible to the API.
- **Action (choose one):** (a) in the Cloudflare dashboard, Web Analytics, turn off automatic injection for tanduna.com; or (b) say you want Web Analytics, and an agent adds `static.cloudflareinsights.com` (script) and `cloudflareinsights.com` (connect) to the CSP through a reviewed PR.

### 4. Existing profiles still read "<name> on MULTIPLAYER"

- **Blocked:** accounts created before PR #58 keep the former product name in their bio; new accounts get "<name> on Tanduna".
- **Why the owner:** rewriting stored user text is a data change in production.
- **Action:** answer yes or no to a one-line migration that rewrites only bios equal to `<display name> on MULTIPLAYER` to `<display name> on Tanduna` (bios anyone edited are left alone).

### 5. Design lane model

- **Note:** the project skill `tanduna-fable-design` asks for Fable 5.1 at Medium for design sessions. Your global rule (subagents only Opus 5.5, GPT-6.2 Astra or Gemini 4 Neon; the root builds) took precedence, so the root Opus built the UI passes and Astra and Neon reviewed them.
- **Action:** confirm, or say if design work should go back to Fable.

### 6. Domain and old host

- **Note:** the Vercel project is suspended and no longer serves tanduna.com (DNS and the Worker on Cloudflare do). The domain renews on 2027-09-04.
- **Action:** before 2027-09-04, reactivate the suspended Vercel account (the domain renews through it) or transfer tanduna.com to another registrar.

### 7. Dogfooding

- **Blocked:** using Tanduna for Tanduna's own roadmap needs the owner's signed-in account (creating the project, connecting this repository through the GitHub App, publishing the first quests).
- **Action:** after items 1 and 2 pass, ask an agent to prepare the project text and quest list; you create and publish it from your account.

### 8. Free the email of deleted Clerk users

- **Blocked:** a person who deletes their Clerk account and signs up again with the same email gets "This email is already linked to another account": the old app account keeps the address. New stranded accounts from the sign-in race are prevented by PR #65; existing ones and every future deletion still keep their email.
- **Why the owner:** the reviewed design (#63, revision 2: replace the email with a placeholder, keep the account and its content) also has to void outstanding magic links and private-project invitations for that address, which changes two auth surfaces. Review found four open blockers in it (#63, comment of 2026-12-08).
- **Action:** say whether to build it with that scope (magic-link locking and invitation voiding included, five review rounds), or keep the current behaviour (deleted users cannot reuse their email).
