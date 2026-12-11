# Blockers

Decisions and actions only the owner (Lucas) can take. Each entry says what is blocked, why, and the exact action. Agents add entries here and remove them once resolved; history stays in git.

Last updated: 2026-12-11.

## Open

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
- **Since then:** emailed sign-in links were removed from the server, so the design no longer needs to void or lock magic links; the invitation part remains.
- **Action:** say whether to build it with that scope (magic-link locking and invitation voiding included, five review rounds), or keep the current behaviour (deleted users cannot reuse their email).

### 8. Delete the stray Worker `tanduna-staging-production`

- **What happened:** on 2026-12-08, between about 07:40 and 08:38 UTC, four deploys went to a Worker named `tanduna-staging-production` instead of `tanduna`. They came from an old config without `env.production`, and wrangler then deploys to `<name>-<env>` without warning. tanduna.com was not affected; the merged changes reached it at 08:38 UTC. That Worker is a production build on the staging database binding. Its workers.dev address was disabled through the API; it answers 404. To prevent a repeat, the deploy steps in `docs/rethink/memory.md` now say to check that the deploy config names `tanduna`, dry-run first, and match the new version in `tanduna`'s deployment history. This is a manual step; no script enforces it.
- **Why the owner:** deleting a Worker is irreversible.
- **Action:** in the Cloudflare dashboard, Workers & Pages → `tanduna-staging-production` → Settings → Delete.

### 9. Record v1 has no way to hide it

- **Note:** since #142 (live 2026-12-09), a public profile lists up to 50 of the person's earned records: quest pull requests merged after the Gauntlet passed on GitHub, while the project is public and the quest is published and not superseded. A record is earned only by someone whose GitHub account is linked when the pull request merges; linking later does not add earlier merges. There is no switch to hide the list, and since #274 a person's name on a quest or on Members links to it.
- **Why the owner:** whether contribution history is opt-out is a product and privacy choice.
- **Action:** say "keep it" or "add a hide switch" (a small, reviewed PR: one profile setting read by `public_quest_records`).

### 12. Choose categories for your 22 projects
- **Note:** every production project was saved with the fallback category `tools`, so the Projects page labels each card "Open source · Tools". An owner can change it at `/projects/<slug>/settings/details` or through the MCP.
- **Why the owner:** they are your projects' public labels. Design review #162 asked for bulk recategorization to be a separate, owner-approved data change.
- **Action:** say "propose them". An agent then shows you a table of the 22 projects with each current category and a proposed one (such as games, science, climate or developer tools) and changes nothing yet. You approve or amend the table; only then does it apply the approved rows with compare-and-swap, using the current values shown in the table as the expected values, and list each change in the morning summary. Or set them yourself.

### 15. Mark TD-202, TD-203 and TD-204 done

- **Note:** all three were built as maintainer pull requests on 2026-12-09 and are live: TD-202 in #190 (with #192 and #194), TD-203 in #198 and TD-204 in #199. Each touched files outside its quest's fence, so the Gauntlet could not close them. On 2026-12-11 they still showed Open and Waiting on the board.
- **Why the owner:** you have not asked for these three to be closed.
- **Action:** say "mark TD-202, TD-203 and TD-204 done". An agent marks each one done with its pull request number.

### 16. Project covers weigh 13 MB on the Projects page
- **Note:** measured on 2026-12-09, the 22 covers linked from Explore and the landing add up to 13.0 MB; the largest is a 3.1 MB PNG. Covers load lazily, so a visit downloads the ones that scroll into view, but each is served whole from Postgres (#44 keeps media there), which is heavy on phones.
- **Why the owner:** shrinking existing covers rewrites your projects' stored images. A code change that resizes new uploads in the browser is ordinary work and can go ahead without you.
- **Action:** say "re-encode the covers" (an agent downloads each cover, re-encodes it to WebP at most 1600 px wide, shows you a before/after table and replaces it only after you approve the table), or "leave them".

### 18. Close pull request #202

- **Note:** #202 is an earlier review queue, built on the old Pulls page and the file backend, both deleted since. #224 replaced it and is merged. #202 is still open.
- **Action:** say "close 202", or close it on GitHub.
