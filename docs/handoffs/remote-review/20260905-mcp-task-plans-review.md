# Independent MCP task-plan review

**APPROVE R2** — `/tmp/tanduna-mcp-task-plans-r2.patch`, six paths against `92b79413783cf3ee441cd6e4477694c3221d17b2`. No unresolved actionable findings in the bounded scope.

Review copy: `/tmp/tanduna-mcp-task-plans-review`. It was cloned independently at the specified base, then the frozen R1 patch and exact two-line R2 delta were applied. All six resulting files were byte-compared with the frozen author subject. This is separate from my own named-wave UI; that UI was not a review subject here.

The original 17 MCP tool source definitions and ordering are byte-identical. Four tools append, giving 21 total.

## Finding and correction

P2, resolved in R2: `task_plans.save_draft` originally advertised `destructiveHint:false`, although a successful save can replace or remove previously saved waves, task assignments and dependencies. The [official MCP ToolAnnotations schema](https://modelcontextprotocol.io/specification/2025-06-18/schema) reserves false for additive-only updates. The author changed `apps/web/lib/mcp-tools.ts:667` to `writeAnnotations({ destructive: true })` and added the matching assertion at `apps/web/tests/mcp-task-plans.test.ts:70`. I confirmed the exact delta and reran the affected focused lifecycle/inventory checks. No reviewer edits were made to the author subject.

## Source conclusions

- `apps/web/lib/mcp-tools.ts:136–191`: safe positive integer revisions, bounded 32-wave/1,000-task arrays, 80-character wave names, selected-task uniqueness, dependency membership/self/duplicate checks, and unknown-key rejection. Every required input is actually parsed; omitting expectedRevision does not become create-if-absent. Returned server wave IDs are preserved and remain backend-authoritative.
- `apps/web/lib/mcp-tools.ts:646–659`: get_draft forwards the explicit slug, poll ID and current actor to the existing scoped draft method; it does not save or start a review.
- `apps/web/lib/mcp-tools.ts:661–678`: save requires null or a positive exact revision, scopes the project, and forwards the complete validated plan to the existing draft mutation. It does not accept client-supplied publication/review state.
- `apps/web/lib/mcp-tools.ts:680–696`: submit accepts only slug, poll ID and expectedDraftRevision; unsaved content is rejected. Its description requires explicit agreement and distinguishes frozen pending review from voting, execution or publication. Same-draft retry is idempotent through the existing backend rather than a new provider request.
- `apps/web/lib/mcp-tools.ts:698–714`: list_published forwards project scope, optional 1–25 limit and bounded opaque cursor without rewriting the authoritative plans/nextCursor/reset response. It does not infer global wave order or completed work.
- Existing wrapper at `apps/web/lib/mcp-tools.ts:734–754` is unchanged: mutation success is returned only after awaiting persistence; failure returns an error tool result without success structuredContent. This is acknowledgment discipline, not a claim that an unsuccessful file write rolls back an earlier in-memory mutation. Guidance instructs rereading after conflicts or uncertainty.
- Setup/reference changes preserve the human/client setup boundary and give correct get/save/submit/list workflow, revision/ID reuse, and actual-review plus exact-option approval requirements. No actual Codex/GitHub login, provider review, execution, payment or production proof is invented.

## Independently reproduced checks

Node 22, frozen offline dependencies, isolated local file fixtures only. Exact commands:

```sh
pnpm --filter @multiplayer/web exec vitest run tests/mcp-task-plans.test.ts -t 'ordinary MCP poll-bound task plans'
pnpm --filter @multiplayer/web exec vitest run tests/mcp-handler.test.ts -t 'lists the explicit read and write tool surface with truthful annotations'
pnpm --filter @multiplayer/web exec vitest run tests/docs-reference.test.ts -t 'ordinary public documentation'
pnpm --filter @multiplayer/web exec vitest run tests/mcp-task-claims.test.ts -t 'ordinary MCP task claim coordination'
```

R1: 18 + 1 + 4 + 8 = 31 PASS; the handler file's other 18 cases were intentionally skipped by the named pattern. R2's only changes are the annotation and its assertion; I reran the 18 lifecycle/input/persistence cases plus the one inventory case: 19 PASS. The unchanged documentation and retained-claim checks carry their previous passing evidence.

Evidence logs:
- `/tmp/tanduna-mcp-task-plans-review-test-0.txt` through `-3.txt`
- `/tmp/tanduna-mcp-task-plans-review-r2-lifecycle.txt`
- `/tmp/tanduna-mcp-task-plans-review-r2-inventory.txt`

Tests include actual file-handler durable save/reload, stale save/submission rejection, saved-only immutable V2 submission and retry, no votes/runs, malformed nested input, deferred persistence and failed persistence, and scoped listing forwarding.

No primary edits, backend edits, migrations, authenticated production actions, actual model/provider calls, new credentials, broad auth/security/RLS suites, deployment, or delegation occurred. This approval is source plus bounded ordinary automated evidence. Root owns actual client/Postgres/integration/release proof.
