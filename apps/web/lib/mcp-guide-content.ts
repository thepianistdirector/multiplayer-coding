/** Shared user guidance for the rendered guide and generated agent documentation. */
export const MCP_CONNECT_COMMANDS = [
  '# Codex',
  'codex mcp add tanduna --url https://tanduna.com/api/mcp',
  'codex mcp login tanduna',
  '# Claude Code (then run /mcp, pick tanduna and choose Authenticate)',
  'claude mcp add --transport http tanduna https://tanduna.com/api/mcp',
];
export const MCP_CHECK_COMMAND = 'codex mcp list   # or, in Claude Code: /mcp';
export const MCP_CONNECTION_CHECK = 'Your client finds Tanduna’s sign-in through the endpoint and opens it in your browser. Sign in with the same account you use on the website (GitHub or email) and approve access for your client. The client then lists Tanduna as connected. A saved server entry alone is not a successful connection: ask the client to run tanduna.projects.search and check that it returns projects.';
export const MCP_CLIENT_SESSIONS = 'The client stores and refreshes its own Tanduna access; you never copy a token. Signing out of the website does not disconnect your agent. To disconnect, run codex mcp logout tanduna, or in Claude Code open /mcp, pick tanduna and clear its authentication. Removing the server entry (codex mcp remove tanduna or claude mcp remove tanduna) leaves your other MCP servers unchanged.';
export const MCP_TASK_DISCOVERY = 'Start with tanduna.projects.search and tanduna.projects.get. Find tasks with tanduna.tasks.list using limit:25 and optional available, query, view or status filters. Follow page.nextCursor as cursor with the same filters and limit; page.reset means the listing restarted, so deduplicate task IDs. Calls with only projectSlug keep the legacy complete list. Read tanduna.tasks.brief before agreeing to claim work.';
export const MCP_NEEDS_GUIDANCE = 'Find contributor needs with tanduna.needs.list_public, filtered by kind or skill, or use tanduna.needs.list for one accessible project. Lists default to 25 and allow at most 100; pass nextCursor as after with unchanged filters. Read an exact record with tanduna.needs.get. Project editors can publish, update, fill, close or reopen needs within an agreed scope. Retain requestKey and exact content for publication; use tanduna.needs.find_created after a lost response. Read the current expectedRevision before updating or changing status. FILLED and CLOSED retain history. Follow destinationUrl only when destinationAvailable is true.';
export const MCP_WRITE_RECOVERY = 'Tool failures include structuredContent.error with code, message and recovery, and isError:true. OUTCOME_UNKNOWN means a write may already be saved: read saved state first and retain the original nonce or requestKey. Never create a replacement key just to repeat the same operation. For a creation tool without replay support, check whether the intended record exists before creating another. CONFLICT requires a fresh read and comparison, not a guessed revision. UNAVAILABLE is a failed read that can be retried when the service recovers.';
export const MCP_RECOVERY = [
  { problem: 'The browser sign-in does not open', action: 'Run the login on the computer where your browser is. Open the link your client prints if the browser did not open by itself. Codex and Claude Code wait for the browser to return to a local address on that computer.' },
  { problem: 'HTTP 401 — not signed in', action: 'Run codex mcp login tanduna again, or in Claude Code open /mcp and choose Authenticate. Finish registration and choose your username on the website first if you have not.' },
  { problem: 'HTTP 409 — account link needs attention', action: 'Sign in on the Tanduna website to resolve the account link before reconnecting. Repeating a tool call does not repair that link.' },
  { problem: 'HTTP 503 — service unavailable', action: 'Retry after Tanduna or its sign-in service recovers. An outage is not evidence that your login is wrong.' },
  { problem: 'HTTP 403 or a forbidden tool result', action: 'For a connection failure, check the Tanduna address and account access. For a tool result, check current project membership and the capability required by that action.' },
  { problem: 'Signed in with a different account', action: 'Use the same sign-in method as your Tanduna account. Disconnect (codex mcp logout tanduna, or clear authentication in /mcp) and log in again. Creating another account does not link the two.' },
  { problem: 'Client missing or too old', action: 'Install or update Codex or Claude Code and check that its command runs in this terminal. Both support MCP servers that sign in through the browser.' },
];
