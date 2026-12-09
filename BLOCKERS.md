# Blockers

Decisions and actions only the owner (Lucas) can take. Each entry says what is blocked, why, and the exact action. Agents add entries here and remove them once resolved; history stays in git.

Last updated: 2026-12-09 (night). Resolved 2026-12-09 ~02:00Z: the production Gauntlet is proven on real pull requests (see `docs/operations/gauntlet-prod-check-prompt.md`).

## Open

### 0. Choose the repository for the Tanduna project itself

- **Blocked:** creating Tanduna as its own project on tanduna.com (roadmap, quests and the four images in `docs/assets/project/`, staged on branch `docs/tanduna-roadmap`). The `tanduna-repositories` App can now see `thepianistdirector/multiplayer-coding`, but `tanduna.projects.create` needs a repository choice made in the browser: `tanduna.repositories.candidates` returned none on 2026-12-09.
- **Why the owner:** a repository choice is confirmed with GitHub in the owner's own browser session, and it expires after a short while.
- **Action:** open https://tanduna.com/app/projects/new, choose `thepianistdirector/multiplayer-coding`, and either finish the form there (name "Tanduna", slug `tanduna`, public, open source, category tools) or stop after choosing and tell an agent at once: it then creates the project through MCP while the choice is valid and adds the roadmap, quests and images. The first quests are then submitted as a plan and self-reviewed by the agent; publishing them needs your approval of the poll (`tanduna.proposals.decide`), which you can give in the same session. `LICENSE` holds the MIT text ("Copyright (c) 2026 MULTIPLAYER Contributors") but GitHub reports no SPDX id for it; the agent records `MIT` unless you say otherwise.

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
