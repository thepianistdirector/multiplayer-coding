**Public-MVP roadmap audit — source `369ccca742fd18600904cc8d40ebc78aee34c754`**

Review-only; checkout remained clean. No production mutations, account changes, delegation or implementation.

The primary `.planning/STATE.md` at **23:13 UTC** identifies R15 (`369ccca`) as the last verified release; R16 was dispatched but awaiting live verification. Its named waves and published-plan roadmap are already pending work, not new recommendations below.

**Evidence and checks**

All nine selected tests passed:

| Command | Result |
|---|---|
| `pnpm --filter @multiplayer/web exec vitest run tests/followed-projects-home.test.ts -t 'ordinary followed projects home'` | 2 passed |
| `pnpm --filter @multiplayer/server exec vitest run tests/project-follows.test.ts -t 'persists an ordinary follow and repeat follow once'` | 1 passed; file fixture |
| `pnpm --filter @multiplayer/web exec vitest run tests/task-page-links.test.ts -t 'task pagination links'` | 2 passed |
| `pnpm --filter @multiplayer/web exec vitest run tests/docs-reference.test.ts -t 'ordinary public documentation'` | 4 passed |

Read-only `curl -L --max-time 25` requests returned **HTTP 200** for [the homepage](https://tanduna.com/) and [documentation](https://tanduna.com/docs) at approximately 23:18 UTC. Parsed homepage HTML contained all four campaign names and links. This verifies HTTP content, not browser interaction or deployment identity.

**Prioritized findings and opportunities**

These are product gaps, not demonstrated release-blocking regressions.

1. **P1 roadmap — Close the manual contribution loop.**

   **Observed source:** The ordinary task contract exposes creation, revision editing, claim and release, but no manual result-submission operation: `packages/server/src/contract.ts:315–324`. The task workspace offers claim/release at `apps/web/app/p/[projectSlug]/tasks/[taskId]/page.tsx:245–280`. The guide explicitly directs contributors to share their GitHub PR in a channel and describes linked review as upcoming: `apps/web/components/tanduna/GuideContent.tsx:214–219`.

   **Reproduction:** Follow the documented claim → local work → GitHub PR journey. Its return path is a channel message; there is no ordinary task-level submission step.

   **Inferred impact:** Contributors and maintainers must reconcile claimed tasks with external work manually.

   **Proposed next packet:** Attach a contributor-supplied PR URL and task revision to the task, clearly marked as reported evidence. Keep GitHub authoritative; provider-confirmed completion remains dependent on the repository integration.

   **Acceptance:** Submission survives reload and appears consistently in the workspace and public brief. Merely submitting a URL never marks work accepted or merged. No runner activation is needed.

2. **P2 roadmap — Turn saved follows into a useful return journey.**

   **Observed source:** Follow persistence works. Home renders followed project cards, without activity information: `apps/web/components/tanduna/FollowedProjects.tsx:7–18`. The focused test explicitly checks that the component contains neither updates nor activity: `apps/web/tests/followed-projects-home.test.ts:16–24`.

   **Reproduction:** Follow a public project and return Home. The saved project is discoverable, but the followed-project section cannot identify newly opened polls or published tasks.

   **Inferred impact:** Returning users must revisit projects individually to discover participation opportunities. This is a missing capability, not a broken follow promise.

   **Proposed next packet:** Add a bounded list of actual public poll openings and task publications for followed projects. Existing follows and saved collaboration records provide the foundation; email delivery is unnecessary.

   **Acceptance:** Real qualifying events appear once with working links; empty projects show no fabricated activity; unfollow removes their entries.

3. **P2 roadmap — Distinguish claim availability from dependency readiness.**

   **Observed source:** `apps/web/lib/task-filters.ts:35–37` determines availability from publication state, task status and absence of a claim. Dependencies are displayed as IDs inside the publication disclosure: `apps/web/components/tanduna/TaskPublicationStatus.tsx:69–80`. Existing filter copy correctly asks users to confirm readiness.

   **Reproduction:** Inspect an unclaimed published READY task with an unfinished prerequisite. The availability predicate does not consider that prerequisite.

   **Proposed next packet:** After R16 verification, show linked prerequisite titles and recorded statuses prominently. Preserve the distinction between coordinating a claim and starting implementation.

   **Acceptance:** An unfinished prerequisite is visible from list/detail navigation; unknown status never means ready. Automated readiness filtering should wait for a trustworthy completion signal from opportunity 1.

**Limits and sequencing**

Recommended order: manual evidence handoff → followed-project activity → dependency-status presentation. R16 release verification remains a separate existing gate.

No authenticated production journeys, browser rendering, PostgreSQL tests, GitHub integration, provider execution, security investigation or broad suites were performed. Owner preservation was not independently queried; this review performed no writes. Passing tests establish only the selected source behavior, not public-MVP completion.