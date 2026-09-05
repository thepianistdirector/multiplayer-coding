**Tanduna onboarding/MCP QA — 2026-09-05**

Source: `f66612bcb2eec9b868a0d1a4955cbfd0cba6feba`  
Review only. No source changes or production mutations. **14 selected tests passed; no blocking defect established within this scope.**

**Findings**

1. **P2 — Candidate GitHub helper and setup documentation disagree.**  
   **Observed in source:** [helper line 341](/home/codex/tanduna-work/qa/20260905T210408Z-06-mcp/apps/web/public/downloads/tanduna-mcp-codex-login.mjs:341) advertises `--github`, and line 376 selects that flow. [GuideContent line 280](/home/codex/tanduna-work/qa/20260905T210408Z-06-mcp/apps/web/components/tanduna/GuideContent.tsx:280) says GitHub-only accounts cannot use the helper; line 307 calls email/password its only accepted credential.  
   **Production distinction:** the downloaded production helper contains no `--github`; its current guide is consistent with that limitation. This is a candidate integration gap, not evidence of working GitHub login.  
   **Proposed fix:** distinguish the deployed password flow from the implemented, unverified GitHub candidate in shared documentation.  
   **Acceptance:** candidate helper help, HTML guide and Markdown describe the same modes and verification status before release.

2. **P3 — Claude Code’s setup limitation is missing from searchable and agent-readable documentation.**  
   **Observed in production:** [searching “Claude Code”](https://tanduna.com/docs?q=Claude+Code) or “Claude MCP” returns only “Work with your agent,” omitting the setup guide. The [full Markdown reference](https://tanduna.com/llms-full.txt) mentions Claude Code only as an example coding agent. The [HTML setup guide](https://tanduna.com/guide/connect-through-mcp) correctly says “Not covered.”  
   **Source cause:** that limitation lives in [GuideMcpSetup line 96](/home/codex/tanduna-work/qa/20260905T210408Z-06-mcp/apps/web/components/tanduna/GuideMcpSetup.tsx:96), outside the content indexed and exported by [docs-reference line 19](/home/codex/tanduna-work/qa/20260905T210408Z-06-mcp/apps/web/lib/docs-reference.ts:19).  
   **Proposed fix:** include client support status in shared guide data.  
   **Acceptance:** both searches return the MCP guide; Markdown explicitly states that Claude Code setup is unverified and offers the manual brief workflow.

**Verification**

Exact commands, all exiting successfully:

```sh
pnpm --filter @multiplayer/web exec vitest run tests/docs-reference.test.ts -t 'ordinary public documentation'
# 4 passed

pnpm --filter @multiplayer/web exec vitest run tests/mcp-handler.test.ts -t 'offers the latest supported version|accepts initialized notifications|lists the explicit read and write tool surface|lists discovery for omitted or empty query|returns the exact saved task brief'
# 6 passed, 13 skipped

pnpm --filter @multiplayer/web exec vitest run tests/mcp-config.test.ts -t 'builds the exact documented Codex add command arguments|reuses a matching named configuration|adds only when Codex explicitly reports'
# 3 passed, 4 skipped

pnpm --filter @multiplayer/web exec vitest run tests/mcp-github-login-helper.test.ts -t 'requires explicit github mode and preserves arguments after the separator'
# 1 passed, 9 skipped
```

Read-only HTTP GETs returned **200** for `/docs`, both search queries, the MCP guide, both Markdown references and the helper download. Production Markdown contains 15 parseable input schemas; tool names/order match the candidate inventory. The homepage still lists all four named campaigns.

The documented bearer-environment configuration agrees with [official Codex documentation](https://learn.chatgpt.com/docs/extend/mcp?surface=cli). This establishes configuration compatibility in principle, not successful Tanduna client login.

**Gaps / not tested**

No actual Codex or Claude Code connection, account login, authenticated production handshake, tool execution, browser interaction or token-expiry recovery was exercised. Protocol tests use mocked application dependencies. No Auth/RLS/runner investigation or broad suites ran. Owner records were not inspected or modified. Production deployment identity was not established; the differing helper confirms this snapshot must not be treated as production.