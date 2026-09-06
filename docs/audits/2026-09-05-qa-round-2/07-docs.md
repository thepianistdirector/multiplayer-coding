**Docs QA — findings require correction**

Source: `369ccca742fd18600904cc8d40ebc78aee34c754`, detached HEAD; working tree clean before and after review. No implementation, delegation, account changes or production-record writes.

**Release distinction:** Primary `.planning/STATE.md` initially identified R15/source `369ccca` as live. Its 23:13 update recorded R16 deployment dispatched, verification pending. At **23:14 UTC**, my public browser reads observed **21 tools** in `/docs` and `/llms-full.txt`; this exceeds the frozen source’s 17. Production observations below are therefore timestamped evidence, not certification of this source’s deployment.

**Verification**

- `pnpm --filter @multiplayer/web exec vitest run tests/docs-reference.test.ts -t 'ordinary public documentation'` — **4 passed**.
- Read-only Chromium via `node` and existing Playwright: `/docs`, `/guide`, and all five guides at **1440/390/320** — all **21 page loads HTTP 200**, no document overflow or observed page exceptions.
- Search submission using Enter and Clear recovery passed.
- Copy setup succeeded; simulated clipboard denial exposed the identical, fully selectable 3,599-character brief.
- `/llms.txt`, `/llms-full.txt`, and helper download returned **200**, with appropriate content types. Helper was not executed.

**Prioritized findings**

1. **P2 — Creator guide contradicts its own future publication policy.**  
   **Observed:** [Start a project](https://tanduna.com/guide/start-a-project) shows an upcoming **Free / One / $0** campaign plan, while its limits say new publications after beta require a paid creator account. Reproduced again at 23:14.  
   **Source:** `apps/web/components/tanduna/GuideSection.tsx:216`; conflicting policy at `GuideContent.tsx:172`.  
   **Impact inferred:** Creators cannot determine whether a free publication allowance survives beta.  
   **Proposed fix:** Align the table with the current owner-approved policy and distinguish grandfathered projects.  
   **Acceptance:** Guide table, limits, docs index and copied agent brief describe the same entitlement.

2. **P2 — MCP setup guide understates available tools.**  
   **Observed:** [Connect through MCP](https://tanduna.com/guide/connect-through-mcp) says **15 scoped tools** and omits claim/release. Frozen source documents 17 elsewhere; the live [reference](https://tanduna.com/llms-full.txt) listed 21 at 23:14.  
   **Source:** `apps/web/components/tanduna/GuideMcpSetup.tsx:26` and `:39` maintain a separate inventory.  
   **Impact inferred:** Setup readers miss supported task-coordination actions.  
   **Proposed fix:** Generate the guide’s groups/count from the canonical tool inventory.  
   **Acceptance:** Human setup guide and Markdown expose matching names/counts, including claim/release.

3. **P3 — Search omits content rendered inside guides.**  
   **Observed:** [Searching Commonwild](https://tanduna.com/docs?q=Commonwild) returns zero results despite its named entry in the contributor guide. Searching `$25` likewise misses the creator-plan table.  
   **Source:** `apps/web/lib/docs-reference.ts:26` indexes base guide text and MCP setup, excluding other supplementary sections.  
   **Proposed fix:** Index rendered supplementary content and glossary entries, with links to their sections.  
   **Acceptance:** Exact terms present in these sections return the relevant guide or glossary destination.

**Copy-agent-setup opportunity:** The button and fallback already work. Adding the same entry point near the beginning of “Work with your agent” would improve discovery for readers arriving directly there; this is an enhancement, not a failure.

**Not tested:** Authenticated MCP/client login, helper execution, screen-reader behavior, external repository contents, exhaustive link checking or backend behavior. No broad Auth/RLS/runner tests ran. Production changed during review; rerun focused docs checks against the final accepted release.