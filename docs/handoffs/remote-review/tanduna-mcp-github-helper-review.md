# Independent MCP GitHub helper source review

Frozen two-path `/tmp/tanduna-mcp-github-helper.patch` against51ab2e4; handoff read. Reviewed in isolated copy without provider calls, account changes, configuration writes, real login/model invocation, broad Auth/security suites or delegation.

**APPROVED for the explicit opt-in helper implementation. No ordinary source blocker found.** This is not evidence of a successful deployed GitHub login, Codex launch or MCP session.

`--github` is explicit; no flag preserves the email/password flow, and arguments after `--` remain Codex arguments. The existing named MCP configuration is inspected before login and a missing entry is added only after a returned session token. Conflicting configuration stops with the existing recovery message.

The listener starts before opening the browser and uses the documented exact same-computer callback, `http://127.0.0.1:43821/tanduna-mcp/callback`. The provider request follows the candidate's independently researched Supabase PKCE flow; this leaf reviewed the frozen implementation and referenced handoff, not a new external provider response. Denial or unconfirmed exchange rejects login; five-minute timeout, occupied-port and browser-open fallback messages are actionable. Cancellation closes the listener and aborts an in-flight exchange; the settled guard prevents a late session from launching Codex. The confirmed access token goes through the existing child-process environment path; provider/refresh-token results are not used to launch or refresh a session. Authentication is correctly distinguished from repository connection and direct Codex MCP OAuth.

Independent Node22.23.2 checks:

`pnpm --filter @multiplayer/web exec vitest run tests/mcp-github-login-helper.test.ts tests/mcp-config.test.ts -t 'requires explicit github mode|builds the official Supabase provider PKCE query|preserves the default password token request|passes the bearer only in the mocked child environment|builds the exact documented Codex add|reuses a matching named configuration|adds only when Codex explicitly'`

**7 passed** (4 new helper cases, 3 existing configuration cases). Six new loopback cases intentionally not run: inherited leaf sandbox cannot bind local sockets. Four unrelated configuration cases also skipped. Their source was reviewed; author's13-case pass is author evidence only. `node --check` and `node ... --help` passed without network/configuration writes.

Root must confirm the exact loopback redirect on the deployed Supabase project, deploy the helper and prove same-computer login with an existing authorized GitHub-only account and installed Codex. Browser handoff, token acquisition, app identity mapping and actual MCP calls remain runtime gates. Update root-owned human/agent docs alongside release: the old absolute “GitHub-only unsupported” statement becomes stale, but the optional helper must remain clearly unverified end-to-end until real evidence exists. Keep direct Codex OAuth and repository App configuration distinct.
