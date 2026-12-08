# Blockers

Decisions and actions only the owner (Lucas) can take. Each entry says what is blocked, why, and the exact action. Agents add entries here and remove them once resolved; history stays in git.

Last updated: 2026-12-08.

## Open

### 1. No quest can be published in production (blocks the Gauntlet and the quest board)

- **Likely blocked:** publishing any task. Publication requires a passed task-publication review. The production Worker sets no `TANDUNA_TASK_REVIEW_MODE` and holds no review-provider key (checked by variable and secret names on 2026-12-08), so its web review mode resolves to `disabled` (`apps/web/lib/task-publication-web.ts`). Not verified: whether a separate review worker serves the new production database. Without publication nobody can claim a quest, the Gauntlet's Link and Claim checks cannot pass, and the quest board shows nothing.
- **First step:** the browser prompt in item 2 stops at step 5 and reports exactly what the review does; that settles it.
- **Why the owner:** every option is a spend or a governance decision.
- **Also needed, whichever option:** a plan is sent back until each task's plan is complete: planning requirements (repository, base branch, full base commit, deliverable, models, testing, acceptance workflow) that match the task's saved fields and model instructions, plus host-confirmed repository evidence. The web cannot save planning requirements; the maintainer's agent does it through MCP (`tanduna.tasks.set_requirements`, with `tanduna.tasks.set_model_requirement` and the task fields), and `tanduna.tasks.get_requirements` reports when it is complete. Since PR #64 the task page tells maintainers of an editable draft this. A web form is a follow-up packet on #44.
- **Action (choose one):** (a) enable the model review: approve a provider key and a monthly budget, and an agent wires it through a reviewed PR; (b) approve a maintainer-attested publication path for the beta (a governance change, reviewed as one); or (c) keep publication closed for now. Analysis: issue #44, comment of 2026-12-08.

### 2. Prove the production Gauntlet on a real pull request

- **Blocked:** evidence that the "Tanduna Gauntlet" check runs on GitHub against tanduna.com. GitHub already reaches Cloudflare (App ping redelivered with 202, webhook delivery returned 200 on 2026-12-08). Web-created quests now name their project's repository (PR #61), which the Link check needs. Depends on item 1.
- **Why the owner:** it needs a signed-in browser: installing the `tanduna-repositories` GitHub App on a repository and creating a project on tanduna.com with the owner's account.
- **Action:** give your Chrome agent the prompt (it also serves as item 1's first step: if the review is unavailable at step 5 it stops and reports why) in [docs/operations/gauntlet-prod-check-prompt.md](docs/operations/gauntlet-prod-check-prompt.md). It uses the public test repository `thepianistdirector/tanduna-gauntlet-prod-check` (created 2026-12-08, MIT). It pauses after creating the quest (step 4): then have your coding agent, connected to tanduna.com through MCP, complete that task's plan (see item 1) and confirm `tanduna.tasks.get_requirements` reports it complete; tell the Chrome agent to continue, and it reports both pull request results.

### 3. Cloudflare Web Analytics beacon blocked by the content security policy

- **Blocked:** a console error on every production page: `static.cloudflareinsights.com/beacon.min.js` is refused by the CSP. Cloudflare injects it automatically for tanduna.com; the token is not in the account's Web Analytics site list visible to the API.
- **Action (choose one):** (a) in the Cloudflare dashboard, Web Analytics, turn off automatic injection for tanduna.com; or (b) say you want Web Analytics, and an agent adds `static.cloudflareinsights.com` (script) and `cloudflareinsights.com` (connect) to the CSP through a reviewed PR.

### 4. Older accounts still store "<name> on MULTIPLAYER" as their bio

- **Blocked:** accounts created before PR #58 can keep the former product name in their stored bio; new accounts get "<name> on Tanduna". Since PR #85 the public profile leaves out a bio that is exactly "<name> on Tanduna" or "<name> on MULTIPLAYER" for the account's current display name or username. A legacy bio whose name no longer matches (for example after a display-name change) still shows. Settings → Profile loads the stored bio into the editor.
- **Why the owner:** rewriting stored user text is a data change in production.
- **Action:** answer yes or no to a one-line migration that rewrites bios exactly equal to `<display name> on MULTIPLAYER` to `<display name> on Tanduna`. It matches the text, not edit history: a bio someone edited back to exactly that text is rewritten too.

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

- **Blocked:** a person who deletes their Clerk account and signs up again with the same email gets "This email is already linked to another account": the old app account keeps the address. PR #65 (merged and live since 2026-12-08) refuses to create an account when the Clerk deletion is recorded first; an account created before the deletion still keeps the email, as do all existing ones.
- **Why the owner:** the reviewed design (#63, revision 2: replace the email with a placeholder, keep the account and its content) also has to void outstanding magic links and private-project invitations for that address, which changes two auth surfaces. Review found four open blockers in it (#63, comment of 2026-12-08).
- **Action:** say whether to build it with that scope (magic-link locking and invitation voiding included, five review rounds), or keep the current behaviour (deleted users cannot reuse their email).

### 9. Delete the stray Worker `tanduna-staging-production`

- **What happened:** on 2026-12-08, between about 07:40 and 08:38 UTC, four deploys went to a Worker named `tanduna-staging-production` instead of `tanduna`. They came from an old config without `env.production`, and wrangler then deploys to `<name>-<env>` without warning. tanduna.com was not affected; the merged changes reached it at 08:38 UTC. That Worker is a production build on the staging database binding. Its workers.dev address was disabled through the API; it answers 404. To prevent a repeat, the deploy steps in `docs/rethink/memory.md` now say to check that the deploy config names `tanduna`, dry-run first, and match the new version in `tanduna`'s deployment history. This is a manual step; no script enforces it.
- **Why the owner:** deleting a Worker is irreversible.
- **Action:** in the Cloudflare dashboard, Workers & Pages → `tanduna-staging-production` → Settings → Delete.
