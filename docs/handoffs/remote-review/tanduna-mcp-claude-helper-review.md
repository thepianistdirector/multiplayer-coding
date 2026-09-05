# Independent Claude helper review

Frozen subject inspected: `/tmp/tanduna-mcp-claude-helper.patch`, author checkout `/tmp/tanduna-mcp-claude-helper`, base f66612b. Reviewer made no candidate source edits and no provider calls.

APPROVED after narrow correction: `/tmp/tanduna-mcp-claude-helper-argument-fix.patch` independently inspected and exact ordinary helper test rerun: 8 PASS. The corrected prefix is `--mcp-config JSON --strict-mcp-config ...clientArgs`, so both positional prompts and a forwarded literal `--` retain their meaning. No further blocking functional findings within this bounded helper review. Actual login/MCP connection remains root-owned.

Resolved original finding:

- P2, `apps/web/public/downloads/tanduna-mcp-codex-login.mjs:369`: helper-owned `--mcp-config` is appended after forwarded client arguments. Valid caller arguments containing the CLI end-of-options marker `--` cause the appended helper flags/JSON to be interpreted as positional prompt text, so Tanduna MCP is not installed for that session. Example forwarded args: `['--', '-literal prompt']`. Place `--mcp-config`, JSON, then `--strict-mcp-config` before forwarded args; the strict flag terminates the variadic configuration list, preserving ordinary prompts and the caller's end-of-options marker. Add a focused assertion. Sent to author and root; no live invocation with prompt attempted.

Otherwise bounded review findings:
- Installed `/home/codex/tanduna-work/claude-client/node_modules/.bin/claude --version` reports 2.1.261. Actual `--help` supports `--mcp-config` and `--strict-mcp-config`. Only version/help commands were invoked.
- Inline HTTP configuration includes literal `${TANDUNA_ACCESS_TOKEN}` in Authorization; actual access token is only in the child environment. No Claude persistent-config command/write exists in the new path; existing settings remain unchanged and are ignored only for this MCP session.
- Preflight checks availability before credentials are prompted, bounded help timeout, missing/unsupported CLI recovery, synchronous/asynchronous spawn errors, child code/signal propagation and default Codex option shape are handled.
- No new account/model configuration, credential storage, dependencies or backend changes in patch.

Reproduced exact ordinary checks with Node22:
- `pnpm --filter @multiplayer/web exec vitest run tests/mcp-claude-login-helper.test.ts -t 'ordinary Claude MCP login helper'`: 7 PASS.
- `pnpm --filter @multiplayer/web exec vitest run tests/mcp-github-login-helper.test.ts tests/mcp-config.test.ts -t 'requires explicit github mode|builds the official Supabase provider PKCE query|preserves the default password token request|passes the bearer only in the mocked child environment|builds the exact documented Codex add|reuses a matching named configuration|adds only when Codex explicitly'`: 7 PASS, 10 outside selected scope skipped.
- `pnpm --filter @multiplayer/web exec tsc --noEmit`: PASS.
- `node --check apps/web/public/downloads/tanduna-mcp-codex-login.mjs`: PASS.
- `git diff --check`: PASS.

Official references supporting the limited flag/config conclusions:
- https://code.claude.com/docs/en/cli-reference (session JSON MCP configuration and strict flag)
- https://code.claude.com/docs/en/mcp (HTTP header environment interpolation)

Mocked launch and CLI help do not establish real Tanduna authentication/connection. Root owns `/mcp` no-model runtime verification and any setup-copy claims. No broad Auth/RLS tests or production changes performed.
