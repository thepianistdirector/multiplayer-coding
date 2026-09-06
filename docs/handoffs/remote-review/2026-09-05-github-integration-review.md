# Independent integrated GitHub source review

Frozen `/tmp/tanduna-github-integrated.patch` against51ab2e4, 30 paths. Isolated snapshot `/tmp/tanduna-github-integrated-review`. No subject edits, provider/migration actions, broad Auth/RLS/security suites or delegation.

## Finding: stale sibling repository display after selection

P2 ordinary integration issue. `apps/web/app/p/[projectSlug]/page.tsx` now renders the saved repository twice: once inside the client picker and again in server-rendered Properties. A successful picker save updates only its own `connection` state (`GitHubRepositoryConnection.tsx`, save success); the Properties row retains the previous server `connection`. The selection route has no affected-path invalidation, and the client does not refresh the current route. Selecting the first repository therefore produces “saved and confirmed” in one section alongside “Not recorded” in Properties until a full reload; a changed connection similarly leaves the old link there. Previously prefetched public-project content may also remain stale on navigation.

Correct the refresh/invalidation after an authoritative confirmed selection, or remove the duplicate stale summary. Keep failed/lost-response selection handling unconfirmed; do not announce success before readback. Root should verify immediate agreement of every visible repository label and navigation to an already visited public page after selection/replacement in its ordinary PG browser fixture.

## Otherwise approved source behavior

- File/PG source-control implementations, user client and corrected picker are byte-identical to the approved foundations. Personal stable owner-ID checks, public visibility, observed nullable license and configured install/update recovery remain intact.
- Shared wiring adds only connection collections/types/delegation/adapter composition. Existing betaFree hydration is preserved alongside new collection hydration. No task review/publication adapter or unrelated held source was introduced.
-0034 exactly matches the transferred frozen connection migration. New tables and nullable repository facts accommodate existing repository rows without inventing connections. The partial unique connection index governs upsert. Existing0033/0035 are unchanged; the filename-based migration runner can apply newly added0034 after already recorded0035. Required0034 must be present before the new unconditional project connection reads run, even when the provider is disabled. Ordinary migration and PG integration evidence remains root-owned; no control investigation performed.
- Workspace connection status receives only projected public facts and actual capability information. Root's mode gate keeps selection controls unavailable unless explicitly configured. Public campaign display uses the saved repository link, retains separately labelled declared license and unchanged crowdfunding state. Observed license is displayed by the picker; no publication/pledge activation is claimed.
- Browser callback errors now redirect to the new actionable recovery page, while explicit JSON callers keep the existing error contract. The page provides workspace, sign-in and guide destinations. Successful/cancelled callback semantics remain as approved.
- Creator guide explains conditional configured setup and personally owned-only scope without implying repository sync, PRs or checks are operational.

## Fresh evidence

Compared the four core foundation/picker files byte-for-byte to approved copies and compared0034 to transferred source. Inspected complete integration delta and migration/schema ordinary wiring.

Independently reproduced:
`pnpm --filter @multiplayer/web exec vitest run tests/github-connection-routes.test.ts -t 'returns an actionable browser recovery page for failed repository callbacks while retaining JSON errors'`
**1 passed**, 5 unrelated cases skipped, Node22.23.2. The previous foundation/picker reviews retain their exact named evidence. No browser, PG, fresh build or real provider run performed by this leaf.

Disposition: correct stale-display integration issue before final source acceptance; otherwise no material blocker found. Root still owns final PG/browser/build and actual provider prerequisites. Disabled fixture-ready code is not a completed live repository connection journey.

## Stale-view correction source approval

Reviewed root's frozen three-file follow-up: successful selection route invalidates workspace and public-project paths; picker calls router.refresh only after selection plus matching no-store saved readback; test mocks the router. **P2 source finding resolved; correction approved.** Failure paths do not call the refresh or announce a confirmed connection. Independently reran the five ordinary picker tests: PASS. Root must still reproduce immediate sibling labels and already-prefetched public navigation in its PG browser fixture. Minor normalization suggestion sent: trim the wrapper's projectSlug before invalidation, matching the handler's requiredString normalization for direct API callers.
