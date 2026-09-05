**Mobile QA audit — 2026-09-05**

Source: `f66612bcb2eec9b868a0d1a4955cbfd0cba6feba` (detached HEAD). No tracked changes made. Production observations below do **not** establish that this candidate commit is deployed.

**Findings**

1. **P2 — Keyboard focus leaves navigation labels clipped offscreen.**  
   **Observed production:** At 320×844, open `/guide` and press Tab seven times from a fresh page. “Start a project” receives focus, but its bounds remain x=281–417; only its icon and part of the focus ring are visible. Screenshot inspection confirmed the label remains hidden after 600ms. Similar partial clipping occurred for discovery categories and task navigation.
   
   **Source correspondence:** `apps/web/components/tanduna/Guide.module.css:922`, `DiscoveryCampaigns.module.css:2151`, and `apps/web/app/globals.css:1035` implement horizontal scrolling containers. This establishes corresponding source structure, not deployed-source identity.
   
   **Proposed fix:** Scroll each focused item fully into its container’s visible area, including its focus indicator.  
   **Acceptance:** At 320 and 390px, Tab and Shift+Tab through every guide, category, project, and task-view control; each focused label and indicator must remain fully visible without manual horizontal scrolling.

2. **P3 — Primary mobile navigation uses small touch targets.**  
   **Observed production:** Menu trigger is 36×36px; expanded menu rows are 36px high; project navigation items are 32px high. Controls function, but offer limited touch area.
   
   **Source:** `apps/web/app/globals.css:2157` explicitly sets these mobile dimensions.  
   **Proposed fix:** Increase primary mobile controls to at least 44×44px effective hit areas.  
   **Acceptance:** Measure rendered hit areas at both widths and verify adjacent targets remain distinct without introducing overflow. This is a usability recommendation, not a demonstrated conformance failure.

**Tested surfaces and results**

| Check | Result |
|---|---|
| Read-only Chromium, fresh signed-out contexts, 320×844 and 390×844 | 48 route/viewport checks: HTTP 200 throughout; document width matched viewport; no uncaught JavaScript errors |
| Routes | Landing, Explore, all four campaign pages, Commonwild public task brief, workspace overview/tasks/proposals/poll/builds/pulls/releases/members/treasury/general channel, Jams, Docs, guide/index and MCP guide, sign-in/sign-up/recovery |
| Keyboard | First 18 Tab stops on Explore, tasks, guide, Docs and sign-in at both widths; clipping finding above |
| Menu | Opened at 320px; Escape closed it and restored trigger focus |
| Recovery | Unmatched Explore search displayed explanatory empty state and reset links at both widths; activating Clear filters restored discovery at 320px |
| Console/network sampling | No console errors on sampled keyboard routes; Next prefetch requests reported `ERR_ABORTED` during navigation, without observed page failure |

Browser commands used inline `node` scripts resolving `@playwright/test` through the explicitly permitted package path.

**AUTOMATED PASS**

```bash
pnpm --filter @multiplayer/web exec vitest run tests/nav-routes.test.ts -t 'no Link or href points at a missing app route'
```

Result: **1 passed, 1 skipped**. This checks source links, not mobile rendering.

**Gaps / NOT TESTED**

Candidate runtime, authenticated layouts and editing flows, failed-save/retry/input retention, actual mobile keyboards, Safari/iOS, physical touch accuracy, screen readers, and full-page visual inspection of every route. No authentication submissions, production record mutations, provider activity, security investigation, or broad suites were performed. All four campaign pages remained readable; owner records were not inspected or modified.