# T143 public campaign content write candidate

IMPLEMENTED / AUTOMATED PASS / LOCAL POSTGRES RUNTIME VERIFIED for the focused mutation. Proposal only, not integrated or deployed. Frozen full patch /tmp/tanduna-campaign-content.patch; source /tmp/tanduna-campaign-content at b3e2b69. Nine files, only packages/server and new packages/db/migrations/0039_project_campaign_content_write.sql. Primary/release/historical candidates untouched. No provider, dependencies, production, Git writes or delegation.

The historical .planning/ROADMAP.md T143 candidate at /Users/lsantana/Developer/tanduna-local-work/backend-continuation-20260904/scratch/project-campaign-write-builder remains preserved/unintegrated; this is a new owner-authorized guarded mutation prerequisite, not an overlay of that old candidate. Max existing migration was0038. No changed table grants, RLS policies, schema columns, roles or capabilities. New0039 defines one narrowly scoped product function and grants EXECUTE on that function to existing app_user after revoking PUBLIC execution, following existing guarded mutation pattern. Existing current_app_user context supplies actor; no service pool mutation or owner-identity fallback.

## Contract and shared exports

`updateProjectCampaignContent(actorId, projectSlug, { expected, content }): Promise<ProjectCampaignContentView>` on AppContract/MultiplayerApp/PgApp. Existing getProjectCampaignContent unchanged. The exact prior content participates in CAS, including null versus empty arrays and array order. Return uses the existing read projection shape including project and optional existing cover.

`ProjectCampaignContentSnapshot = { descriptionMarkdown: string; storySections: ProjectCampaignStorySection[] | null; links: ProjectCampaignLink[] | null }`.
`UpdateProjectCampaignContentInput = { expected: ProjectCampaignContentSnapshot; content: ProjectCampaignContentSnapshot }`.

Index exports frozen shared parser/type patch /tmp/tanduna-campaign-content-shared-types.patch:
- PROJECT_CAMPAIGN_CONTENT_LIMITS: descriptionCodepoints100000, sections20, sectionHeadingCodepoints160, sectionBodyCodepoints20000, links20, linkLabelCodepoints120, linkUrlCodepoints2048, aggregateUtf8Bytes300000.
- parseProjectCampaignContentSnapshot(value:unknown): validates new content with exact keys, strings, arrays/null, Unicode codepoint limits, aggregate UTF8 byte limit, nonblank section/link text, absolute HTTP(S) URLs, noNUL/unpairedsurrogates. No trimming, URI rewriting, inferred links or text normalization.
- parseExpectedProjectCampaignContentSnapshot(value:unknown): exact shape/keys/string types only, no new-content length/count/byte/URL constraints; lets editors clear oversized legacy content.
- parseUpdateProjectCampaignContentInput(value:unknown): exact expected/content wrapper and both parsers.

A description may be empty. Null sections/links preserve legacy distinction; [] deliberately clears. Section headings/bodies and link labels remain nonblank when an item exists. New aggregate includes every description/heading/body/label/URL string. Existing2MB web transport limit unchanged. Pure parser uses TextEncoder, not Node-only Buffer. No cover/identity/slug/repository/license/status edit fields accepted.

## Persistence and scope

File module project-campaign-mutation.ts clones validated content, resolves optional cover before memory commit, then synchronously rechecks current PUBLIC state, exact current project/org configure capability and complete content snapshot after the final await. No partial mutation on invalid content or stale conflict. CoverAltText and all unrelated project fields retained. Ordinary file host still must await saveApp/persistDatabase before reporting durable success; no generalized persistence staging or file host save-failure rollback mechanism added.

PG module pg/project-campaign-write.ts uses ctx.pool + withActor, existing loadVisibleProjectBySlug/requireCapPg('project.configure'), then calls0039. Guard locks PUBLIC project row and applicable member/org-member rows, rechecks exact existing OWNER/ADMIN or ORG_OWNER/ORG_ADMIN role sources (MAINTAINER is intentionally not configure-capable; no owner-field/platform-admin shortcut), validates content shape and storage limits and exact prior JSON snapshot, and updates only description_markdown/campaign_story_sections/campaign_links. Standard URL parsing is performed by shared server validator; SQL additionally checks HTTP(S) prefix and field bounds. CAS conflict maps to domainCONFLICT; validation/capability failure mapped without partial transaction. Returned committed row mapped through existing campaign resolver; optional cover resolution occurs after transaction, outside write lock. No table-update grant introduced.

## Exact verification

Node22 PATH prefix /home/codex/tanduna-work/node-v22.23.2-linux-x64/bin:/opt/founderos-tools/bin. Frozen offline install; no added dependencies.

```
corepack pnpm --filter @multiplayer/server exec vitest run tests/project-campaign-write.test.ts -t 'ordinary public campaign content authoring'
TEST_PG=1 TEST_PG_URL=postgresql://postgres:postgres@localhost:55439/tanduna_campaign_content_20260906 corepack pnpm --filter @multiplayer/server exec vitest run tests/project-campaign-write.test.ts -t 'ordinary public campaign content authoring'
corepack pnpm --filter @multiplayer/server exec tsc --noEmit
corepack pnpm --filter @multiplayer/server exec eslint src/project-campaign-write.ts src/project-campaign-mutation.ts src/pg/project-campaign-write.ts src/app.ts src/contract.ts src/index.ts src/pg/app.ts tests/project-campaign-write.test.ts
git diff --check
```

File7PASS +1PG-onlyskip; PG7PASS +1file-onlyskip. Both include actual save/readback/edit/reorder/clear, complete stale/concurrent conflict, later-field validation without partial change, existing ADMIN allowed and MAINTAINER denied by method, unchanged cover metadata/project facts, oversized legacy expected cleared, exact75000emoji=300000UTF8byte save. File additionally persists/reloadsJSON and proves delayed optional-cover resolution cannot overwrite another confirmed write. PG additionally injects a task-local AFTERUPDATE failure trigger and proves all3columns rollback; fixture trigger/function removed in finally. Newmigration0039 applied in fresh task-local database by existing migrator. No broad Auth/RLS/security/runner tests. Initial PG editor test used incorrect joined_at fixture column; corrected to existing created_at, no product control change.

Extra unchanged read regression: PG existing single test `tests/pg/project-campaign-content.pg.test.ts -t 'returns legacy nulls and the authored campaign projection with exact ordering and text'` PASS using separate task-local database tanduna_campaign_content_20260906_read. Existing file single test `tests/project-campaign-content.test.ts -t 'round-trips authored links and story text and resolves only the saved cover key'` FAILED because legacy hydration adds betaFree:true and the preexisting expected fixture omits it. That test was not changed/weakened; unchanged baseline reproduction underway in /tmp/tanduna-campaign-read-baseline (b3e2b69), log /tmp/tanduna-campaign-read-baseline.log. Web typecheck also running at initial handoff write; results appended below.

## Integration limits and next step

RootUI/MCP uses shared types/parsers and actual project.configure capability, retains draft on conflict/failure and awaits authoritative saveApp in the file host. No frontend source included or browser claim made by this backend candidate. Root must normal-apply complete diff, independently review new guarded mutation/migration, reproduce focused PG lifecycle in its own fixture, and finish UI/runtime before release. Production0039 is NOT applied by this leaf. Existing historical42501 direct-project-UPDATE issue was not broadly investigated; authorized guarded product mutation works through app-role function without changing table update access.

Final addendum: web typecheck PASS. Unchanged b3e2b69 baseline reproduces the exact existing file round-trip failure (+betaFree:true); /tmp/tanduna-campaign-read-baseline.log. This is inherited fixture expectation drift, not caused by new mutation; old test remains untouched. New file7/PG7 and existing PGread1 PASS; server/web typechecks, scopedlint/diffcheck PASS. Frozen source/patch unchanged. Full patch includes the earlier shared-types hunks; do not apply those twice if a temporary integration checkout already has them. Root owns serial normal-hunk integration.

Reference read for function semantics: https://www.postgresql.org/docs/16/sql-createfunction.html . Local established0033/0025 guarded mutation patterns are the implementation context. Supabase changelog Markdown could not be parsed by browser tool (unsupported content type); no Supabase-specific API change is involved in this local PostgreSQL function addition.
