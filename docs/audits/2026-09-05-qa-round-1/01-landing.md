**Landing and discovery audit — 2026-09-05**

Source: `f66612bcb2eec9b868a0d1a4955cbfd0cba6feba` (detached HEAD). No tracked changes before or after review. Production was inspected separately; its deployed commit was not verified.

**Assessment:** The headline, supporting sentence and primary “Explore projects” CTA communicate the intended contribution flow clearly at desktop and mobile sizes. This is reviewer judgment, not a five-second user study. Production explicitly identifies project preparation, concept illustrations, upcoming pledging, planned prices and the unverified MCP client login.

**Findings**

1. **P2 — Search promises story matching but misses story content.**  
   **Observed:** Commonwild’s public story contains “Mosslight.” Entering that term in [Explore](https://tanduna.com/explore?q=Mosslight) returns zero results despite the placeholder “Search names, stories, or addresses.” Clearing filters restores four results.  
   **Source:** `apps/web/components/tanduna/DiscoveryCampaigns.tsx:229`; both search implementations match only name, tagline and slug: `packages/server/src/app.ts:415`, `packages/server/src/pg/identity.ts:299`.  
   **Proposed fix:** Either include project descriptions in search or change the placeholder to name the supported fields.  
   **Acceptance:** A description-only term finds its project if story search remains advertised; name/slug searches and empty-result recovery continue working.

2. **P2 — Capacity-preview CTA offers an unavailable comparison.**  
   **Observed:** On [Explore](https://tanduna.com/explore), Commonwild displays “Try the capacity preview” despite having no planning estimate. Following it reaches [the preview section](https://tanduna.com/projects/commonwild#capacity-title), which reports an unavailable estimate and renders no slider. The destination is truthful; the CTA sets an unmet expectation.  
   **Source:** `apps/web/components/tanduna/DiscoveryCampaigns.tsx:353` renders the CTA regardless of estimate availability; `CampaignCapacityPreview.tsx:128` conditionally renders the control.  
   **Proposed fix:** Offer “Read proposal alternatives” when comparison is unavailable.  
   **Acceptance:** Estimate-free proposals offer a working reading action; “Try the capacity preview” appears only when an actual comparison is available.

**Verification**

| Surface / command | Result |
|---|---|
| `pnpm --filter @multiplayer/web exec vitest run tests/landing-stage-links.test.ts -t 'landing stage project links'` | **AUTOMATED PASS:** 3 tests |
| `pnpm --filter @multiplayer/web exec vitest run tests/campaign-discovery.test.ts -t 'builds stable discovery links\|shows a public project'` | **AUTOMATED PASS:** 2 tests; 9 skipped |
| Read-only Playwright/Chromium, fresh anonymous context; requests restricted to GET/HEAD | **RUNTIME VERIFIED:** landing HTTP 200; primary CTA reaches Explore; all four project tabs retain matching project links |
| Screenshots: landing 1440×900 / 390×844; Explore 1440×900 / 320×800 | Primary CTAs visible; Explore has no document overflow at 320px |
| Name search, unmatched search, clear-filter recovery | Expected results; story-search mismatch documented above |

No production records were mutated. All four campaigns and the displayed owner remained present.

**Gaps:** Candidate runtime/build, authenticated flows, task execution, voting, MCP, external repositories, comprehensive accessibility and human comprehension testing were **NOT TESTED**. No security investigation, broad suites, delegation, implementation, commits or deployment occurred.