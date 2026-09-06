**QA audit — candidate source, not release verification**

Source commit: `f66612bcb2eec9b868a0d1a4955cbfd0cba6feba`. No source edits, commits, deployments, or production mutations performed. Tracked diff remained empty.

**Prioritized findings**

1. **P2 — Home counts archived notifications as unread and displays them as active inbox items.**  
   Source: `apps/web/app/app/page.tsx:40–46` calls `app.inbox()` without excluding archived rows. `packages/server/src/pg/notification-triage.ts:46–56` explicitly returns archived notifications; the Inbox query excludes them at lines 69–74. The file backend agrees (`packages/server/src/app.ts:1796–1800`).
   
   **Reproduction:** Archive an unread notification in Inbox, then reload Home. Source predicts that its unread count and recent list still include that notification, although the active Inbox excludes it. **Source-confirmed mismatch; signed-in runtime reproduction not performed.**
   
   **Proposed fix:** Use active-notification semantics for Home’s count and preview. **Acceptance:** An archived unread item disappears from both Home measures after reload and remains available under Archived.

2. **P2 — Followed projects have no return list on Home.**  
   Source: `apps/web/app/app/page.tsx:40–55` populates Home and its sidebar solely through `listActorProjects`. Both implementations restrict this to memberships: `packages/server/src/app-queries.ts:191–197` and `packages/server/src/pg/identity.ts:403–411`. Following is offered separately at `apps/web/app/projects/[projectSlug]/page.tsx:144`.
   
   **Reproduction:** Follow a public project without joining, then open Home. Source predicts that the project is absent from both project lists; a user with no memberships still sees the empty membership state. **Source-confirmed navigation gap; production follow was not exercised.**
   
   **Proposed fix:** Add a distinct followed-project list without implying membership. **Acceptance:** Follow → Home → reload retains a working project link; unfollow removes it.

3. **P3 — Brand destination changes between workspace and public pages.**  
   Source: `apps/web/components/tanduna/Frame.tsx:84` sends workspace branding to `/`, but line 120 sends signed-in public-page branding to `/app`.
   
   **Reproduction:** While signed in, click Tanduna from a project workspace, then from Explore. The destinations differ. **Source-confirmed; anonymous workspace-to-landing navigation was verified in production.**
   
   **Proposed fix:** Point branding consistently to `/`; retain explicit Home/Open workspace controls. **Acceptance:** Signed-in and anonymous brand links reach the landing from desktop and mobile chrome.

**AUTOMATED PASS — 16 selected tests**

Commands used:

```bash
pnpm --filter @multiplayer/web exec vitest run tests/nav-routes.test.ts -t 'no Link or href|filesystem still exposes'
pnpm --filter @multiplayer/web exec vitest run tests/conversation-form.test.ts -t 'blank detection|body is read|authoritative save|CRLF|lost connection|successful results'
pnpm --filter @multiplayer/web exec vitest run tests/account-navigation.test.ts -t 'sends workspace brand links'
pnpm --filter @multiplayer/web exec vitest run tests/project-follow.test.ts -t 'confirms persisted readback|keeps the last confirmed state|does not claim success|preserves a confirmed following state'
pnpm --filter @multiplayer/web exec vitest run tests/inbox-triage.test.ts -t 'distinguishes an empty inbox|gives each filter its own message|never reuses a stale cursor'
```

Results respectively: **2, 6, 1, 4, 3 passed**. These validate route structure and selected helpers/rendering, not complete interaction flows.

**BLOCKED before test execution:**

```bash
pnpm --filter @multiplayer/server exec vitest run tests/notifications.test.ts -t 'filters unread, read, category, and archived rows independently'
```

Vitest could not write its generated configuration under read-only `node_modules/.vite-temp` (`EROFS`). No workaround attempted.

**RUNTIME VERIFIED — anonymous production, read-only**

Using fresh Chromium contexts with non-read requests blocked:

- Landing, `/app`, Explore, Commonwild overview, and its general/releases channels returned HTTP 200.
- All four campaign links were visible; Commonwild displayed its owner.
- Empty channels showed “No messages yet” and a sign-in path.
- At 390px and 320px, menu-to-channel navigation closed the menu; Escape closed it and returned focus to Menu. Workspace branding reached the landing.
- No horizontal document overflow or page errors in the completed checks.

Two initial browser attempts failed on reviewer selectors; corrected selectors passed.

**NOT TESTED:** Signed-in Home rendering, actual join/follow/archive/message writes, multi-user conversation updates, populated long threads, comprehensive accessibility, or candidate deployment parity. No Auth/RLS/runner investigation or broad suites were run. Production observations do not establish that this source commit is deployed.