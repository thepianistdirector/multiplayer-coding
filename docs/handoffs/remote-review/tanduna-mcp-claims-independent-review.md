# Combined MCP claim/release and publication-state review

**APPROVED. No blocking findings.**

Reviewed `/tmp/tanduna-mcp-task-claims.patch` plus `/tmp/tanduna-claim-publication.patch` applied normally to isolated4b58c5f at `/tmp/tanduna-mcp-claims-independent`. No subject/primary edits.

The two MCP additions call existing AppContract claim/release methods as the resolved actor, with no new transport authority or alternative persistence path. Optional note accepts omission/null/empty text and validates the declared maximum before invoking the mutation; ordinary backend normalization retains its trimming/null behavior. Unexpected keys/invalid inputs use the existing tool failure path. Claims are correctly marked idempotent because a repeated same-person claim preserves the existing claim and note. Release retains its ordinary non-idempotent contract.

The existing MCP dispatcher awaits saveApp for each write before constructing a successful result. Persistence failure returns an error, and documentation directs users to read saved task state after an uncertain response. Release forwards the existing saved-task or minimal-release-receipt result without adding a task read that could fail after the release succeeded. No execution, model-use proof or accepted contribution is inferred from either operation.

Publication-state correction is appropriately placed: file checks the current publication entry immediately before synchronous claim application; PG checks after the existing task row lock and before the same-user repeat path/guarded mutation. Only PUBLISHED and explicitly LEGACY_UNREVIEWED qualify. DRAFT, SUBMITTED (including reviewed-but-not-approved) and absent metadata do not become claimable merely because a maintainer can read them. Existing release behavior, membership rules, SQL guards, migrations and RLS are unchanged. Tests confirm published/legacy claim and release still work and preserve task fields and immutable publication request.

Documentation/setup brief and generated schemas agree on17 tools. Claims are coordination, repository selection remains in the workspace, and pledging/execution/billing are not implied operational. Existing caller authorization language is retained.

## Independent evidence

Node22, locked offline dependencies:
- Web `tests/mcp-task-claims.test.ts -t 'ordinary MCP task claim coordination'`:8PASS.
- Web `tests/mcp-handler.test.ts -t 'lists the explicit read and write tool surface'`:1PASS, other cases excluded.
- Web `tests/docs-reference.test.ts -t 'ordinary public documentation'`:4PASS.
- Server `tests/task-claim-publication.test.ts -t 'ordinary task claim publication state'`:4filePASS.
- Same exact server file/pattern with TEST_PG=1 in own disposable local database `tanduna_mcp_claims_independent_20260905`, localhost55439:4PGPASS.
- Server typecheck, web tsc --noEmit, git diff --check:PASS.

All tests used `pnpm --filter PACKAGE exec vitest run FILE -t PATTERN`. No broad Auth/RLS/security suite, provider call, production data operation or delegation. The provider-shaped review transcript in state tests is an explicitly synthetic fixture. Actual authenticated MCP-client coordination/runtime and production release verification remain root work; no such claim is established by this review.
