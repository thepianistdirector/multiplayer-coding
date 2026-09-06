**Tanduna QA audit — onboarding and MCP**

Source: `369ccca742fd18600904cc8d40ebc78aee34c754`, detached HEAD; working tree clean before and after review. No files changed, production writes, client logins, provider calls, or delegation.

The primary `.planning/STATE.md` at 22:52 UTC records this exact source as deployed R15; R16 remains unshipped. This is recorded release evidence, not an independently verified deployment identity.

**Findings**

1. **P2 — Live MCP setup guide omits claim/release and advertises 15 tools instead of 17.**  
   **Observed:** GET [MCP setup guide](https://tanduna.com/guide/connect-through-mcp), then read “What the tools cover”: 15 tools; Tasks lists only `list/get/brief/create/update`. The live [Markdown reference](https://tanduna.com/llms-full.txt) contains 17 definitions, including `tanduna.tasks.claim` and `tanduna.tasks.release`. Selected handler tests also return 17. This makes the newly shipped coordination actions harder to discover.
   
   **Source:** [GuideMcpSetup.tsx:26](/home/codex/tanduna-work/qa/20260905T230309Z-06-mcp/apps/web/components/tanduna/GuideMcpSetup.tsx:26); count calculated at line 39 and displayed at line 129.  
   **Proposed fix:** Generate the guide inventory from the canonical tool definitions and explain claim/release.  
   **Acceptance:** Rendered guide, Markdown reference, and `tools/list` expose the same 17 names; removing either coordination tool from the guide fails a focused parity check.

2. **P3 — Public Claude setup instructions omit that other MCP configurations are ignored in the launched session.**  
   **Observed:** The public guide describes temporary configuration without explaining this session limitation. The copied brief and Markdown setup instructions also omit it. The helper always supplies `--strict-mcp-config`; its own help text correctly explains the behavior.
   
   **Source:** [GuideMcpSetup.tsx:101](/home/codex/tanduna-work/qa/20260905T230309Z-06-mcp/apps/web/components/tanduna/GuideMcpSetup.tsx:101), [launcher:369](/home/codex/tanduna-work/qa/20260905T230309Z-06-mcp/apps/web/public/downloads/tanduna-mcp-codex-login.mjs:369), [docs-reference.ts:11](/home/codex/tanduna-work/qa/20260905T230309Z-06-mcp/apps/web/lib/docs-reference.ts:11).  
   **Inferred impact:** Users may unexpectedly lose access to their usual MCP integrations during Tanduna work. The flag semantics are confirmed by the [official Claude CLI reference](https://code.claude.com/docs/en/cli-reference); no real Claude session was launched.  
   **Proposed fix/acceptance:** Explain the limitation and ordinary-session recovery before launch, consistently across the guide, Markdown, and copied brief.

**AUTOMATED PASS — 17 selected tests**

Each command used `pnpm --filter @multiplayer/web exec vitest run FILE -t PATTERN`:

| FILE | PATTERN | Result |
|---|---|---|
| `tests/docs-reference.test.ts` | `ordinary public documentation` | 4 passed |
| `tests/mcp-handler.test.ts` | `offers the latest supported version\|accepts initialized notifications\|lists the explicit read and write tool surface\|lists discovery for omitted or empty query\|returns the exact saved task brief` | 6 passed, 13 skipped |
| `tests/mcp-claude-login-helper.test.ts` | `selects either client\|uses inline HTTP configuration\|keeps session configuration\|checks supported Claude flags\|retains termination signals` | 5 passed, 3 skipped |
| `tests/mcp-config.test.ts` | `builds the exact documented Codex add command arguments\|recognizes\|adds only when` | 2 passed, 5 skipped |

These validate mocked handler/client behavior and documentation generation. Codex’s environment-based bearer configuration agrees with [official OpenAI documentation](https://learn.chatgpt.com/docs/extend/mcp?surface=cli).

**Live observations and gaps**

Read-only Python HTTP checks returned 200 for `/guide/connect-through-mcp`, `/docs`, `/llms.txt`, `/llms-full.txt`, and the helper download. Downloaded helper text matched the snapshot. Initial `python` invocation failed because that executable was absent; `python3` succeeded.

**NOT TESTED:** production registration→helper→Codex/Claude login, GitHub callback completion, authenticated live tool discovery/calls, rendered browser/keyboard/clipboard behavior, or database integration. Primary state also explicitly leaves production helper login unverified. No security, Auth/RLS, or runner suites ran. No completed onboarding or execution claim is supported by this audit.