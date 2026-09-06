# QA18 Home history recovery — independent review

**APPROVED. No blocking findings.**

Reviewed frozen `/tmp/tanduna-home-navigation-held.patch` followed by `/tmp/tanduna-home-navigation-mitigation.patch` against bd52f0e, reproduced in isolated `/tmp/tanduna-home-navigation-independent`. Subject and primary were not edited.

The new handler is bounded to an actual popstate whose destination pathname is exactly /app. It reloads the current URL rather than reconstructing it, retaining query and fragment. Same-path/query changes that only change the fragment bypass recovery. Other destinations, ordinary client links, first load and explicit reload are not proactively intercepted. The prior-location ref updates on route/query changes and on traversal; effect cleanup removes the same capture listener. The root mount is inside its own empty Suspense boundary for useSearchParams, without suspending the rest of the page.

FocusScroll remains separately mounted and unchanged. Its document focusin listener and animation-frame scrolling do not share state or event handling with HomeHistoryRecovery's window popstate listener. The mitigation neither synthesizes focus nor modifies horizontal navigation behavior. A Home history return intentionally creates a fresh document, with the ordinary reload cost and document-local state reset; this is the accepted bounded navigation tradeoff.

Reviewed the held-slice adaptation: followed-project section reads the existing independently reviewed public-follow query, keeps membership separate, and adds /app revalidation after actual follow changes. Archived inbox filtering is retained. Runner text describes saved records and an upcoming connector rather than an operational pairing workflow. No new backend behavior, schema migration, dependency or framework-file edit is introduced by the workaround.

The diagnosis and handoff correctly distinguish two reproduced baseline URL/body mismatches from the proposed application mitigation. They do not claim a framework fix, a general Back/Forward fix, production verification or unaffected behavior for every browser. Captured author evidence includes12 rapid-Back repetitions and1440/390/320 follow/unfollow/query/hash/Forward cases; those remain author runtime evidence, not this reviewer's independently rerun browser result. Root must reproduce the integrated candidate before release.

## Independent checks

Node22, frozen offline dependencies:
`pnpm --filter @multiplayer/web exec vitest run tests/home-history-recovery.test.ts tests/followed-projects-home.test.ts tests/project-follow.test.ts tests/qa-ordinary-polish.test.ts -t 'ordinary Home history recovery|ordinary followed projects home|public project follow form|ordinary QA product polish'`: **18 PASS**.

`pnpm --filter @multiplayer/web exec tsc --noEmit`: **PASS**.
`git diff --check`: **PASS**.

No browser follow mutation, provider/production operation, dependency version change, broad Auth/RLS/security suite or delegation performed during review. No new claim of PostgreSQL or deployed-runtime verification.
