**Mobile QA audit — review only**

Source: `369ccca742fd18600904cc8d40ebc78aee34c754`, clean detached snapshot. Current primary `.planning/STATE.md` identifies this source as deployed R15; the snapshot’s older release-status prose is stale. R16 was not reviewed. No repository or production records changed.

**Observed production results**

Chromium with touch/mobile emulation at **390×844 and 320×844**:

- **52 route/viewport checks:** landing, Explore, docs, three guide pages, Jams, sign-in/sign-up/recovery layouts, all four campaign pages, public task detail, Commonwild overview/tasks/proposals/poll/builds/pulls/releases/members/treasury/channel, and intentional 404.
- All 50 normal visits returned HTTP 200; two intentional missing-page visits returned 404. **No document overflow.**
- Keyboard checks passed: skip link, menu opening, Escape with focus restoration, category navigation, campaign-tab activation, filter clearing and invalid-cursor recovery.
- Scrollable category chips become visible on keyboard focus. Small radio controls have large clickable labels.
- Two visits logged hydration errors, detailed below.

**Prioritized findings**

1. **P2 — Intermittent React hydration error remains observable.**  
   The initial sequential matrix logged **React #418** at 320px on `/projects/lore-commons` and `/p/commonwild/treasury`. Both returned 200 and rendered content; no persistent failure was established. Eight fresh-page checks plus twelve checks repeating the preceding-route sequences produced no further errors.

   **Reproduction:** anonymous Chromium, mobile/touch enabled, 320×844; sequentially navigate Motion Foundry → Lore Commons and Members → Treasury while capturing console and page errors. Reproduction is intermittent.

   **Source locations:** `apps/web/app/projects/[projectSlug]/page.tsx` and `apps/web/app/p/[projectSlug]/treasury/page.tsx:23` are route entry points, **not identified causes**. The initial capture lacks a component stack; assigning a faulty source line would be speculative.

   **Proposed fix/acceptance:** capture the mismatched server/client subtree and correct its render difference. Repeat both full navigation matrices and isolated visits with route/stack capture. Clean repeats alone do not establish a fix.

2. **P3 — Estimate disclosure has a narrow touch target.**  
   On all four campaign pages at 390px, “Estimate basis, sources, and unknowns” measures **282×18 CSS px**. Its surrounding panel padding does not enlarge the summary control. This is a usability improvement, not an established accessibility-conformance failure.

   **Source:** `apps/web/components/tanduna/CampaignCapacityPreview.tsx:179`; `CampaignCapacityPreview.module.css:303`.

   **Proposed fix/acceptance:** give the summary a minimum 44px touch height. Verify opening/closing across the enlarged area and keyboard activation at both widths.

**Commands and automated evidence**

| Command | Result |
|---|---|
| `pnpm --filter @multiplayer/web exec vitest run tests/task-filters.test.ts -t 'saved task filters'` | 6 passed |
| `pnpm --filter @multiplayer/web exec vitest run tests/task-edit-form.test.ts -t 'retains the exact draft\|retains stale entries\|keeps entries when persistence'` | 3 passed; 3 unselected |
| `node /tmp/qa08-{matrix,interact,followup,errors,sequence,targets}.cjs` — individually | Production browser checks described above |

The edit-recovery tests establish source-helper behavior, not rendered authenticated recovery.

**Not tested:** authenticated Home/account/editor layouts, actual write failures or lost-response recovery, pagination beyond the six public tasks, physical devices, Safari/iOS keyboard behavior, screen readers, or production authentication. No broad Auth/RLS/runner testing, provider invocation, billing changes, or production mutations occurred.