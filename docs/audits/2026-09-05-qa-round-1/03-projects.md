**QA audit — campaign creation and repository selection**

Source: `f66612bcb2eec9b868a0d1a4955cbfd0cba6feba` (detached snapshot). Review only; no source edits, production writes, delegation, or account changes.

**Finding — P2: Reloading repository choices retains an invalid selection**

Source-observed; interaction reproduction **NOT TESTED**.

In [GitHubRepositoryConnection.tsx](/home/codex/tanduna-work/qa/20260905T210408Z-03-projects/apps/web/components/tanduna/GitHubRepositoryConnection.tsx:99), reloading replaces `candidates` without reconciling `selectedId`. Lines 254–267 acknowledge a missing selection but still enable **Connect selected repository** whenever that stale ID is nonempty. Submission sends it unchanged at line 146.

- **Reproduction:** Select candidate A. Obtain newer choices in another tab; allow A to expire while newer choices remain valid. Return and select **Reload choices**, then **Connect selected repository**.
- **Inferred impact:** The enabled button submits an unavailable choice and produces an avoidable error. Both backends reject expired candidates; PostgreSQL does so in `packages/server/src/pg/source-control.ts:381–388`.
- **Proposed fix:** Clear selections absent from refreshed choices; enable submission only for a current, unexpired candidate.
- **Acceptance:** Reload `[A, B]` to `[B]` after selecting A. Selection clears, submission stays disabled, and choosing B permits submission.

**Evidence and test results**

| Surface | Result |
|---|---|
| Creation validation, slug handling, beta/pricing copy | **AUTOMATED PASS:** 11 tests |
| Repository picker confirmation, failure handling, ownership copy | **AUTOMATED PASS:** 5 tests; mocked requests/static rendering |
| Unlimited creation and persisted beta marker | **BLOCKED:** server tests did not start |
| Personally owned public repository filtering | **BLOCKED:** server test did not start |

Exact commands:

```bash
pnpm --filter @multiplayer/web exec vitest run tests/project-create-form.test.ts -t 'slugify|deliberately edited|validation reports|valid form|all three|creating is free|public visibility|crowdfunding prerequisite|beta creator policy|server rejections|owned-project quota'
pnpm --filter @multiplayer/web exec vitest run tests/github-repository-connection.test.ts -t 'ordinary GitHub repository picker'
TEST_PG=0 pnpm --filter @multiplayer/server exec vitest run tests/public-beta-projects.test.ts -t 'ordinary public beta creation'
TEST_PG=0 pnpm --filter @multiplayer/server exec vitest run tests/github-connection.test.ts -t 'discovers only public repositories personally owned by the linked GitHub user'
```

Both server commands failed during configuration loading with `EROFS` writing `packages/server/node_modules/.vite-temp/...`. No server assertions ran. `TEST_PG=0` explicitly selected the disposable memory backend.

**Candidate source observations**

- `packages/server/src/app.ts:611–627` exempts public creation from the quota and assigns `betaFree`.
- `packages/db/migrations/0035_public_beta_projects.sql:3–4,44–54` backfills existing public projects, exempts new public projects, and stores their marker. Migration execution was not verified.
- Creation copy distinguishes a public project from token-campaign publication. Repository selection requires subsequent saved readback before displaying confirmation.

**Production observations — read-only Chromium**

Fresh anonymous browsing, with non-GET/HEAD requests blocked:

- [Landing](https://tanduna.com/), [Explore](https://tanduna.com/explore), and [Commonwild](https://tanduna.com/p/commonwild) returned 200.
- Landing HTML contained all four campaign names and rendered the beta grandfathering promise.
- `/app/projects/new` redirected to sign-in.
- Landing at 390px had no horizontal overflow; no page errors occurred during these visits.

**Gaps**

Authenticated creation, actual GitHub discovery/selection, PostgreSQL persistence, owner-record verification, candidate keyboard/mobile interactions, and post-beta grandfathering enforcement remain **NOT TESTED**. Public copy and passing component tests do not establish that this candidate’s backend is deployed.