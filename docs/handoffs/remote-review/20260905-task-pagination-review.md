# QA22 task pagination — independent review

Decision: APPROVED for ordinary workspace pagination integration, with one nonblocking consistency note below. Root still owns integrated runtime and release verification.

Reviewed frozen `/tmp/tanduna-task-pagination.patch` (12 paths) against `a4308f33649e33e3e495aef759dd74c58f14a6c2`, independently applied in `/tmp/tanduna-task-pagination-independent`. No author subject or primary source edited.

## Source conclusions

- `listProjectTaskPage` is additive; old list callers remain unchanged. Workspace uses the bounded page method while New task and existing visibility/readiness semantics remain intact.
- SQL applies literal case-insensitive title/ID, exact status, availability and selected view filters before `LIMIT pageSize + 1`. Ordering is ascending creation timestamp then byte-ordered ID; reverse query orders descending, selects the adjacent bounded slice and reverses it for display. The file implementation uses matching byte comparison.
- Cursor binds project, normalized filters and page size. Invalid or changed-filter cursors visibly reset. Empty out-of-range cursor pages reset without a phantom Previous link. Full and partial final-page reverse traversal is covered.
- Counts and row selection share the same actor/project/task publication scope and filters. Readiness remains totals over all visible saved tasks; tab counts apply search/status/availability before the selected tab. Publication/claim/model metadata is loaded for the returned page, preserving immutable roadmap position/dependencies and review evidence.
- Native GET filtering omits stale cursors; Previous/Next retain filters; view changes and Clear reset page position. Copy distinguishes page row count from total matching tasks.
- No migration, dependency or existing mutation/control change. Integrate normal hunks into the newer release so QA09, held Home, MCP claim predicates and newer AppContract methods remain present.

## Independently reproduced

Commands run in the isolated clone with Node 22.23.2 and the existing locked dependency versions:

- `pnpm --filter @multiplayer/server exec vitest run tests/task-list-page.test.ts -t 'bounded task pagination'`: 6/6 PASS, file backend.
- Same command with `TEST_PG=1`, own local database `tanduna_qa22_independent_20260905`: 6/6 PASS, 34.65 seconds of test execution. Includes 1,000 distinct task traversal, every reverse page, public/maintainer counts, all filters, invalid/out-of-range cursor recovery, partial final page and immutable publication metadata.
- `pnpm --filter @multiplayer/web exec vitest run tests/task-page-links.test.ts tests/task-filters.test.ts -t 'task pagination links|saved task filters'`: 8/8 PASS.
- Server and web `exec tsc --noEmit`: PASS.
- `git diff --check`: PASS.

Author browser evidence inspected at `/tmp/tanduna-task-pagination-evidence/browser-report.json`: 20 pages/1,000 distinct tasks, Previous/filter/reset keyboard paths at 1440/390/320, 900 public-visible records, no page errors or document overflow. These browser/build results are author evidence, not independently rerun in this review. Root should reproduce integrated browser behavior before release.

## Nonblocking integration consistency note

The new availability predicates exclude DRAFT/SUBMITTED but allow absent publication entries (`task-list-page.ts` and PG `COALESCE(e.state, 'LEGACY_UNREVIEWED')`). The newer reviewed claim guard allows only explicit PUBLISHED/LEGACY_UNREVIEWED. Normal creation and migration populate entries, so no ordinary supported-flow defect was established. For consistent exceptional missing-entry behavior, use the same explicit allowed states when integrating; the file summary already treats absent entries as DRAFT. This is product filtering consistency only.

## Claim limits

This is bounded workspace pagination, not whole-platform pagination. MCP/other old list callers remain unbounded. File storage still holds the entire fixture database; SQL counts still scan matching scope and no new index was added. Pages across separate requests are not a database snapshot: concurrent changes may alter totals or membership. The evidence establishes stable traversal for a fixed data set, not arbitrary concurrent-edit snapshot consistency. No production/provider actions or broad Auth/RLS/security suites were performed.
