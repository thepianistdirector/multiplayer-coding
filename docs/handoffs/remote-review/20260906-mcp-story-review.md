# Independent MCP campaign-story review

Disposition: **APPROVED for bounded integration; no actionable finding.** Six ordinary story-handler tests, eight documentation tests, two inventory-only cases and web typecheck independently pass. UI/browser behavior and production deployment remain separate gates.

## Frozen subject

Reviewed `/tmp/tanduna-mcp-project-story.patch` (eight files) on `b3e2b69` plus the independently approved `/tmp/tanduna-campaign-content.patch`, in owned isolated `/tmp/tanduna-campaign-content-review`. No moving primary or author source edits. Reverse-apply verification and `git diff --check` pass. Existing installed frozen dependencies reused; no new dependency, provider/production request, database change, delegation or broad suite in this MCP task.

Changed paths: `apps/web/lib/{mcp-tools.ts,docs-reference.ts,agent-setup-brief.ts}`, `apps/web/tests/{mcp-project-story.test.ts,docs-reference.test.ts,mcp-handler.test.ts,mcp-task-plans.test.ts}`, `docs/product/tanduna-mcp.md`. Backend context is separately reviewed in `/tmp/tanduna-campaign-content-independent-review.md`.

## Full diff and contract review

One new operation, `tanduna.projects.update_story`, is added to the existing inventory, making22 tools. Its input is exactly `{projectSlug,expected,content}`. Both snapshots require exactly descriptionMarkdown, storySections and links; nested objects also disallow additional fields. Public slug uses the existing bounded nonempty-string parser. No actor, role, cover, visibility, repository, license, task or billing field is accepted. The operation passes the authenticated handler actor to the existing backend, preserving PUBLIC restriction and project.configure authority. It does not infer editor authority from project ownership fields or client arguments.

The runtime uses the shared backend parser, with limits imported from the same module. New-content schema maxLength/maxItems values match the codepoint/item limits; nullable arrays and an empty description remain valid. Full expected snapshots deliberately omit new maxLength/maxItems/minLength restrictions, matching the backend's allowance for clearing older over-limit content. The exact text/null/ordered arrays from projects.get map to the documented expected input; schema generation never normalizes them. HTTP(S), nonblank content and aggregate300000 UTF8-byte validation remain in the shared parser, and the tool description states the aggregate/URL constraints.

Annotations are correctly readOnly:false, destructive:true, idempotent:false, openWorld:false. The adapter performs only the scoped content mutation, with no publication/provider operation. Existing dispatch waits for `saveApp` before constructing success. A persistence error returns `isError:true` without structured success; it does not promise that an earlier in-memory application mutation was rolled back. The guidance correctly treats uncertain responses as requiring a fresh read, and this change does not invent durable success from local state.

Generated Markdown, browser documentation and the setup guide consume the same inventory. Explicit expected-name tests add only the new tool and maintain the four task-plan tools in their original relative order. The copied setup brief and prose explain complete replacement, prior read, user-agreed content, null/order preservation, conflicts and image/frozen-plan exclusions. Adding “Public” to beta-grandfathering wording aligns with current scope rather than changing pricing policy. No false claim that story editing creates a repository, uploads a cover, publishes tasks, changes billing or supplies a passing review was introduced.

The new runtime server import is consumed through MCP/Markdown server routes and the existing server DocsBrowser/GuideMcpSetup graph; the client copy button imports only the plain setup-brief string. No new client import of persistence code was identified. Web production build is still root's combined integration check.

## Independent commands and results

All commands ran in the isolated review checkout with Node22 PATH `/home/codex/tanduna-work/node-v22.23.2-linux-x64/bin:/opt/founderos-tools/bin:$PATH`.

- `pnpm --filter @multiplayer/web exec vitest run tests/mcp-project-story.test.ts -t 'ordinary MCP public campaign story'` — **6 PASS**; `/tmp/tanduna-mcp-project-story-review-tests.log`.
- `pnpm --filter @multiplayer/web exec vitest run tests/docs-reference.test.ts -t 'ordinary public documentation'` — **8 PASS**; `/tmp/tanduna-mcp-project-story-review-docs.log`.
- `pnpm --filter @multiplayer/web exec vitest run tests/mcp-handler.test.ts tests/mcp-task-plans.test.ts -t 'lists the explicit read and write tool surface with truthful annotations|advertises the four explicit lifecycle tools and revision requirements'` — **2 PASS,35 unselected cases skipped**; metadata/inventory only, not a broader handler/plan suite. `/tmp/tanduna-mcp-project-story-review-inventory.log`.
- `pnpm --filter @multiplayer/web exec tsc --noEmit --incremental false` — **PASS**, exit0; `/tmp/tanduna-mcp-project-story-review-typecheck.log`.

Story tests invoke the actual HTTP Request/Response handler and file-backed application with a synthetic resolved actor. They prove durable file reload and projects.get readback, ordered content, stale rejection without another persistence call, explicit clear/null behavior, invalid/unrelated-field rejection, and no success when file persistence fails. They do not prove production login, remote transport, Postgres HTTP integration or the independent public editor UI. Prior backend review separately applied0039 to a fresh ordinary local Postgres fixture and verified its mutation/readback behavior.

Root owns final combined build, representative UI/MCP integration, release packaging and any separately authorized production migration/deployment. No content was published by this review and no broader release-ready claim is made.
