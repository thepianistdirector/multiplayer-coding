# Blockers

Decisions and actions only the owner (Lucas) can take. Each entry says what is blocked, why, and the exact action. Agents add entries here and remove them once resolved; history stays in git.

Last updated: 2026-12-09 (night).

## Open

### 0. Deploy PRs #117 and #118 (Cloudflare credentials expired)

- **Blocked:** #117 (decline a poll still in discussion) and #118 (MCP task lists without planning requirements) are merged on `main` (`fa7c654`) and built, but not deployed. Production runs `main` at `ca5ad66` (#115 and #116). The Cloudflare credential files shared with the root session for deploys were removed after the first deploy of the night.
- **Why the owner:** only you can share the Cloudflare credentials again.
- **Action:** share the Cloudflare account ID, email and Global API key again through the T3 secret card when an agent asks, or deploy yourself: in a checkout of `main` at `fa7c654`, in `apps/web`: `pnpm cf:build:production`, then `OPEN_NEXT_DEPLOY=true pnpm exec wrangler deploy --env production -c wrangler.jsonc`. Before deploying, follow the deploy checks in `docs/rethink/memory.md` (item 8 shows why): `env.production` in `wrangler.jsonc` names the Worker `tanduna`, and a dry run (`--dry-run`) targets it; afterwards, `pnpm exec wrangler deployments list --env production -c wrangler.jsonc` shows the new version on `tanduna`. Rollback: `pnpm exec wrangler rollback <previous version ID from that list> --env production -c wrangler.jsonc`.

### 1. Prove the production Gauntlet on a real pull request

- **Blocked:** evidence that the "Tanduna Gauntlet" check runs on GitHub against tanduna.com (no Gauntlet pull request recorded in production yet, checked 2026-12-08 ~16:00Z).
- **Done since the last update:** plan review ran on the Claude API (PR #100) until PR #115 turned the paid review off; the MCP can save, review, vote and publish a plan (PR #104); the repository observation that every review required now works on Workers (PR #105, verified in production). The `tanduna-repositories` App is installed on `thepianistdirector/tanduna-gauntlet-prod-check`, and its project `gauntlet-prod-check` exists with one draft quest ("Handle empty input in the parser").
- **Why the owner:** the quest must be published from the owner's account (the project belongs to it), and the test pull requests come from the Chrome agent's browser session.
- **Done since the last update (2026-12-09 ~01:00Z):** the quest now has complete planning requirements (base commit `3f71fdd`, a `node` check command, models) and is submitted for publication as `tpub_d67585ae7fe18126f2400d9cea1a18b9` on the poll `prp_90007f1ed1833230c25c454cc6582f48` ("Publish the parser quest?", option `yes`). Tanduna's paid plan review is off since PR #115; plans are now reviewed by the submitting maintainer's own agent. The root's MCP client could not see the two new review tools in its already-running session, so the review step is left to a fresh session.
- **Action:** start a new coding-agent session connected to tanduna.com through MCP with your account (a new session loads the new tools). By asking it to do the following you give the agreement these calls require:
  1. `tanduna.task_publications.review_brief {projectSlug: "gauntlet-prod-check", publicationId: "tpub_d67585ae7fe18126f2400d9cea1a18b9"}`.
  2. The agent reviews the plan itself, following the returned `instructions`.
  3. `tanduna.task_publications.submit_review {projectSlug: "gauntlet-prod-check", publicationId: "tpub_d67585ae7fe18126f2400d9cea1a18b9", model: "<the agent's model id>", output: <its completed review, shaped as the brief's outputSchema>}`. The verdict is final.
  4. If PASSED, with `projectSlug: "gauntlet-prod-check"` and `proposalId: "prp_90007f1ed1833230c25c454cc6582f48"`: `tanduna.proposals.open_vote`; `tanduna.proposals.vote` with `optionKey: "yes"`; `tanduna.proposals.decide` with `approved: true` and `approvedOptionKey: "yes"`. The quest is then published.
  5. Give your Chrome agent the prompt in [docs/operations/gauntlet-prod-check-prompt.md](docs/operations/gauntlet-prod-check-prompt.md) from step 5: it claims the task and reports both pull request results.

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

### 6. Dogfooding

- **Blocked:** using Tanduna for Tanduna's own roadmap needs the owner's signed-in account (creating the project, connecting this repository through the GitHub App, publishing the first quests).
- **Action:** after item 1 passes, ask an agent to prepare the project text and quest list; you create and publish it from your account.

### 7. Free the email of deleted Clerk users

- **Blocked:** a person who deletes their Clerk account and signs up again with the same email gets "This email is already linked to another account": the old app account keeps the address. PR #65 (merged and live since 2026-12-08) refuses to create an account when the Clerk deletion is recorded first; an account created before the deletion still keeps the email, as do all existing ones.
- **Why the owner:** the reviewed design (#63, revision 2: replace the email with a placeholder, keep the account and its content) also has to void outstanding magic links and private-project invitations for that address, which changes two auth surfaces. Review found four open blockers in it (#63, comment of 2026-12-08).
- **Action:** say whether to build it with that scope (magic-link locking and invitation voiding included, five review rounds), or keep the current behaviour (deleted users cannot reuse their email).

### 8. Delete the stray Worker `tanduna-staging-production`

- **What happened:** on 2026-12-08, between about 07:40 and 08:38 UTC, four deploys went to a Worker named `tanduna-staging-production` instead of `tanduna`. They came from an old config without `env.production`, and wrangler then deploys to `<name>-<env>` without warning. tanduna.com was not affected; the merged changes reached it at 08:38 UTC. That Worker is a production build on the staging database binding. Its workers.dev address was disabled through the API; it answers 404. To prevent a repeat, the deploy steps in `docs/rethink/memory.md` now say to check that the deploy config names `tanduna`, dry-run first, and match the new version in `tanduna`'s deployment history. This is a manual step; no script enforces it.
- **Why the owner:** deleting a Worker is irreversible.
- **Action:** in the Cloudflare dashboard, Workers & Pages → `tanduna-staging-production` → Settings → Delete.
