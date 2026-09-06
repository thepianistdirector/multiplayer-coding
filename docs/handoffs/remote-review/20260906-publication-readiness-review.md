# Publication-aware readiness independent review

Subject: frozen `/tmp/tanduna-publication-readiness.patch`, six paths at `df88266613a1c5d9bd53b485d077467806449431`, applied in isolated `/tmp/tanduna-publication-readiness-review`. No author/primary source edits.

Disposition: one narrow correction requested; otherwise no actionable finding from this bounded review.

## P2 — File totals must use the same missing-entry DRAFT fallback as the row

`packages/server/src/task-list-page.ts:173` reads `publicationStates.get(task.id)` without the existing default. When an entry is absent, `task-publications.ts:60` `publicationEntry()` explicitly treats that task as DRAFT. The page row therefore carries publication.state DRAFT, and the unchanged availability predicate refuses it, but the new totals classify its saved READY status as ready rather than unpublished. This contradicts the row and offers a Ready summary for unpublished work.

Reproduced using the actual frozen API in an isolated in-memory fixture: create public project/task, remove only its fixture publication entry, read maintainer page and available filter. `/tmp/tanduna-readiness-missing-entry.mjs` returned:

```json
{"taskStatus":"READY","publicationState":"DRAFT","totals":{"all":1,"open":1,"closed":0,"ready":1,"underway":0,"backlog":0,"unpublished":0},"availableRows":0}
```

Suggested correction: default the file counting lookup to DRAFT (`publicationStates.get(task.id) ?? 'DRAFT'`) and add a focused ordinary missing-entry regression. Availability remains false for both undefined and DRAFT, so this can preserve existing filtering. This is distinct from the web helper's deliberately preserved behavior for an omitted publication prop: here the actual row already supplies explicit DRAFT metadata from the server's canonical fallback. No PG finding claimed; normal PG rows have the existing registration invariant.

## Independent checks

- `pnpm --filter @multiplayer/web exec vitest run tests/task-work-status.test.ts -t 'ordinary publication-aware task readiness'`:6PASS.
- `pnpm --filter @multiplayer/server exec vitest run tests/task-list-page.test.ts -t 'bounded task pagination'`:7PASS.
- `TEST_PG=1 TEST_PG_URL=postgresql://postgres:postgres@localhost:55439/tanduna_publication_readiness_review_20260906 pnpm --filter @multiplayer/server exec vitest run tests/task-list-page.test.ts -t 'bounded task pagination'`:7PASS, fresh task-specific DB, including1000-task traversal/reverse/filter/cursor checks and created/submitted READY tasks.
- Web `tsc --noEmit --incremental false`:PASS.
- Server `tsc --noEmit`:PASS.
- `git diff --check`:PASS.

Source review confirms closed DONE/CANCELLED takes priority, explicit drafts/submissions do not render Ready, submitted approval wording requires the available provider/ID/hash summary metadata, and detailed fixture/review wording remains in existing TaskPublicationStatus. This is display metadata, not a new cryptographic evidence validation or authorization boundary.

The count partition is disjoint and complete for normal stored statuses and entries. SQL uses the existing entry join without an added query; page metadata stays limited to returned tasks. File map avoids repeated count lookups. Existing visible-row scope, saved-status/search/availability filter predicates, ordering, cursor calculations, limits, original legacy behavior and mutation controls otherwise remain unchanged. No N+1 query added.

Read the author's10-case browser report (1440/320, JS on/off list/overview, keyboard link and anonymous absence; errors[]). Those remain author evidence; this reviewer did not rebuild or claim an independent browser run. Root owns combined supersession/detail/readiness runtime verification.

Finding sent to root; direct canonical author message failed with live-agent-path-not-found, so root was asked to relay. No source modifications, migrations, production/provider access, broad suites or delegation.

## R2 correction — final approval

Reviewed and applied only in the isolated review subject `/tmp/tanduna-publication-readiness-r2-delta.patch`: one file counting lookup now defaults missing entries to DRAFT, plus one focused file-only regression. No SQL/web/filter/cursor/source-authority changes. The availability branch already rejects DRAFT, preserving the prior undefined-entry refusal.

Independent rerun of the exact bounded pagination file: **8PASS**. Independent original reproducer now returns the same READY/DRAFT row and zero available rows, with corrected `ready:0, unpublished:1, open:1`. The new test also proves anonymous absence. The initial R1 findings/output above remain preserved as historical failure evidence; no assertions were weakened.

Final disposition: **APPROVED**, including R2. Earlier independent6web/7PG/both-typecheck passes cover the otherwise unchanged subject; this delta adds no type/API or SQL change. Root's combined runtime integration remains separate. No actionable finding remains from this bounded review.
