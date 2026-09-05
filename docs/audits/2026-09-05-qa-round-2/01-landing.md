**QA verdict:** One P3 CTA finding. No blocking defect reproduced in landing clarity or project discovery.

**Source and release boundary**

Reviewed clean, detached snapshot `369ccca742fd18600904cc8d40ebc78aee34c754`. Primary `.planning/STATE.md`, read-only, records this commit as deployed R15 at 22:52 UTC; R16 remains unshipped. Production observations below were independently made through anonymous Chromium browsing.

**Finding — P3: Capacity CTA offers an unavailable interaction**

- **Observed:** On [Commonwild](https://tanduna.com/projects/commonwild), click **Try capacity preview**. The destination says “No token comparison available.” Selecting each of its three alternatives produces the same result; no capacity slider exists.
- **Source:** `apps/web/components/tanduna/CampaignProject.tsx:142–145` and `:294–298` show preview links whenever a proposal exists, without checking for usable estimates. Explore already handles this distinction at `DiscoveryCampaigns.tsx:354–355`.
- **Impact, inferred:** Visitors following discovery encounter a promised interaction they cannot try. The destination explains the limitation honestly; this is an expectation mismatch, not evidence of fabricated execution.
- **Proposed fix:** Use “Read proposal alternatives” when no option supports capacity comparison.
- **Acceptance:** With all estimates absent or zero, both project CTAs describe reading alternatives. With a usable estimate, the preview CTA reaches an adjustable comparison.

**Tested surfaces and results**

| Check | Result |
|---|---|
| Production landing, 1440×900 / 390×900 / 320×900 | HTTP 200; no document overflow; hero and primary CTA visible |
| Four landing project tabs | Selected project’s task, brief, proposal and project links remain consistent |
| Explore at 320×700 | Primary project CTA visible; category filtering, combined search/no-match, Clear filters and search recovery passed |
| Four public project destinations | HTTP 200; matching project names |
| Keyboard activation of landing Explore CTA | Passed |
| Instrumented discovery/project navigation | No page errors or HTTP responses ≥400 observed |

Exact ordinary test commands:

```text
pnpm --filter @multiplayer/web exec vitest run tests/landing-stage-links.test.ts -t 'renders every project link|includes the task list|starts on the first project'
```

**3 passed.**

```text
pnpm --filter @multiplayer/web exec vitest run tests/campaign-discovery.test.ts -t 'builds stable discovery links|shows a public project|extracts the first story paragraph'
```

**3 passed; 8 intentionally unselected.**

Runtime checks used `node` heredocs with existing Playwright/Chromium, fresh anonymous contexts and read-only navigation.

**Clarity and truthfulness assessment**

The [landing](https://tanduna.com/) communicates open-source participation with a personal coding agent and human review above the fold. “Explore projects” has clear visual priority over “How it works.” Capacity pledging, automatic dispatch and creator pricing are explicitly upcoming; illustrations and allocation examples are labeled. All four campaigns and their displayed owner remain present.

Five-second comprehension is a reviewer judgment, **not user-validated evidence**.

**Gaps and disposition**

No authenticated flows, real agent execution, build, database tests, accessibility certification or unshipped R16 runtime review performed. No repository edits or production mutations made. Proposed next action: the bounded CTA-copy correction and acceptance check above.