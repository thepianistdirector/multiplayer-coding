**Docs QA — bounded findings; no release acceptance claim**

Source reviewed: `f66612bcb2eec9b868a0d1a4955cbfd0cba6feba`. No source edits or production mutations. Git status remained unchanged. Production observations below do not identify its deployed commit.

**Evidence**

- **AUTOMATED PASS:** `pnpm --filter @multiplayer/web exec vitest run tests/docs-reference.test.ts -t 'ordinary public documentation'` — 4/4 passed.
- **RUNTIME VERIFIED, read-only:** anonymous Chromium visits to `/docs`, `/guide`, all five guide sections, `/llms.txt`, and `/llms-full.txt` returned HTTP 200.
- Seven HTML routes had no document-level horizontal overflow at 1440/390/320 pixels; no page errors captured.
- Keyboard search submission, keyboard expansion of an MCP schema, and Clear recovery worked. Production Markdown contained fifteen tool headings and both helper commands.
- The support guide links all four named campaigns. Their records and owner were not modified or independently audited.

**Prioritized findings**

1. **P2 — Search misses published setup details and schema fields. Observed in production; explained by source.**  
   Reproduce: open `/docs?q=curl`, `/docs?q=tanduna-mcp-codex-login.mjs`, or `/docs?q=projectSlug`. Each returns zero results, although these strings appear in the setup guide or tool schemas. Searching `Claude Code` finds the task guide but misses the MCP guide’s explicit unsupported-client explanation.  
   Cause: [docs-reference.ts:19](apps/web/lib/docs-reference.ts#L19) indexes guide prose and tool names/descriptions, excluding supplemental setup content and schemas.  
   **Proposed fix:** index rendered supplemental content and schema fields, linking results to the relevant section/tool.  
   **Acceptance:** those queries return their corresponding documentation; existing exact-name and empty-result behavior still passes.

2. **P3 — The “Full guide” Markdown omits useful human-guide content. Observed in production and source.**  
   Reproduce: compare the [support guide](https://tanduna.com/guide/support-a-project) with [full Markdown](https://tanduna.com/llms-full.txt). The HTML provides all four campaign names and links; Markdown contains none. The guide glossary is also absent.  
   [docs-reference.ts:56](apps/web/lib/docs-reference.ts#L56) serializes core sections and helper commands, while other supplements remain HTML-only. It does disclose that examples require visiting canonical guides.  
   **Proposed fix:** include static supplements and glossary, or label the export’s coverage more narrowly.  
   **Acceptance:** an agent reading the export can discover the four campaigns and glossary, with upcoming/example labels preserved.

**Copy-agent-setup opportunity — P3 enhancement**

[GuideMcpSetup.tsx:104](apps/web/components/tanduna/GuideMcpSetup.tsx#L104) renders selectable commands without a copy control; production confirms this. Add **Copy setup commands** and optionally **Copy agent instructions** containing the docs URL and current prerequisites/limitations. Acceptance should cover exact clipboard contents, keyboard operation, announced success, and clipboard-denied recovery. Copying must not execute setup.

**Limits**

No helper execution, account login, authenticated workflows, MCP calls, security investigation, broad suites, or production writes. Layout checks do not establish accessibility conformance. No critical documentation defect was established within this scope.