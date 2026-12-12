/** Shared user guidance for the rendered guide and generated agent documentation. */
export const MCP_ENDPOINT = 'https://tanduna.com/api/mcp';
export const MCP_VERIFICATION = 'We have not verified sign-in and the first tool call end to end across all local and hosted clients.';
export const MCP_PLUGINS_URL = 'https://chatgpt.com/plugins';
export const MCP_HOSTED_STEPS = [
  'Open Plugins in the same workspace as your Codex Cloud chat. Look for Tanduna in Installed. Local setup stays on your computer.',
  'If Tanduna is missing and your workspace allows it, choose Add custom MCP server. Enter the server URL, select OAuth and review the permissions.',
  'Complete sign-in. Check Connected accounts in plugin settings. Read-only is enough for the test.',
  'Ask the original chat which Tanduna tools it can use. Then try the check below.',
] as const;
export const MCP_READ_CHECK = 'Call tanduna.projects.search with the query "Tanduna" through MCP in this chat. Report only the tool name and project count. If unavailable, stop and report the failed step and error code. Do not use the public website or another client. No writes.';
export const MCP_HOSTED_RECOVERY = [
  { problem: 'Installed but no tools', action: 'Check the account and workspace under Plugins. Finish connecting the existing app. If connected, use Refresh tools and try the read again in the same chat. If needed, compare with a fresh chat. Keep your original chat for its files.' },
  { problem: 'OAuth invalid_scope', action: 'If the error names openid, the registered client may lack that permission. Ask the server operator to check the exact client and return address. Share the error name only. Never share the sign-in link or create a duplicate plugin.' },
  { problem: 'Reads work but changes are blocked', action: 'Check membershipRole in tanduna.projects.get. It shows your direct role on this project. A null result means no direct membership. Check your client permissions separately and agree on the change before requesting write access.' },
];

export const MCP_CODEX_COMMANDS = [
  '# Codex (codex mcp add replaces an existing entry named tanduna; check first with codex mcp get tanduna)',
  'codex mcp add tanduna --url https://tanduna.com/api/mcp',
  'codex mcp login tanduna',
];
export const MCP_CLAUDE_COMMANDS = [
  '# Claude Code (then run /mcp, pick tanduna and choose Authenticate)',
  'claude mcp add --transport http tanduna https://tanduna.com/api/mcp',
];
export const MCP_CONNECT_COMMANDS = [...MCP_CODEX_COMMANDS, ...MCP_CLAUDE_COMMANDS];
export const MCP_CHECK_COMMAND = 'codex mcp list   # or, in Claude Code: /mcp';
export const MCP_CONNECTION_CHECK = 'A saved server entry alone is not a successful connection. Paste this into your chat. Check that the tool returned a project count, even if it is zero.';
export const MCP_CLIENT_SESSIONS = 'The client manages its own session. Never copy a token. For a hosted chat, manage the connected account in Plugins. Signing out of the website does not disconnect your agent. To disconnect, run codex mcp logout tanduna, or in Claude Code open /mcp, pick tanduna and clear its authentication. Removing the server entry (codex mcp remove tanduna or claude mcp remove tanduna) leaves your other MCP servers unchanged.';
export const MCP_TASK_DISCOVERY = 'Find work with tanduna.quests.list. Without a projectSlug, use query to search public quests by project, title, goal, allowed file or proof command. Try a tool like pytest or a path like docs/. Set available to true for work that is ready to claim. Pass nextCursor back as cursor for more. With a projectSlug you can filter by view and status within that project. Follow page.nextCursor and deduplicate quest IDs if page.reset says the listing restarted. Read the quest, work brief and Gauntlet rules with tanduna.quests.get before agreeing to claim. Check quest.available on that read. A READY quest can still be waiting on a prerequisite. Read again if the plan changes, even when the revision stays the same. tanduna.quests.claim returns the brief again.';
export const MCP_PLAN_STEPS = [
  { title: 'Check what can move', body: 'Use tanduna.projects.get with projectSlug and an empty questPlan object. A direct owner or admin can preview changes. Only quests marked editable can move.' },
  { title: 'Preview the effects', body: 'Send the version as expectedVersion with your edits on the same read tool. Compare the old and new waves and see which quests will become available. Claimed or started work stays in place.' },
  { title: 'Save and check', body: 'After agreement, check canSave. In tanduna.projects.update, send the same edits and version plus the digest as previewDigest. Read the plan again. On conflict, compare and preview again.' },
] as const;
export const MCP_QUEST_PLAN = MCP_PLAN_STEPS.map((step) => step.body).join(' ');
export const MCP_WRITE_RECOVERY = 'Tool failures include structuredContent.error with code, message and recovery, and isError:true. OUTCOME_UNKNOWN means a write may already be saved: read saved state first and retain the original nonce or requestKey. Never create a replacement key just to repeat the same operation. For a creation tool without replay support, check whether the intended record exists before creating another. CONFLICT requires a fresh read and comparison, not a guessed revision. UNAVAILABLE is a failed read that can be retried when the service recovers.';
export const MCP_RECOVERY = [
  ...MCP_HOSTED_RECOVERY,
  { problem: 'Local sign-in does not open', action: 'Run the login on the computer where your browser is. Open the link your client prints if the browser did not open by itself. Codex and Claude Code wait for the browser to return to a local address on that computer.' },
  { problem: 'HTTP 401 — not signed in', action: 'In Plugins, check the connected account. For local clients, run codex mcp login tanduna again, or in Claude Code open /mcp and choose Authenticate. Finish registration and choose your username on the website first if you have not.' },
  { problem: 'HTTP 409 — account link needs attention', action: 'Sign in on the Tanduna website to resolve the account link before reconnecting. Repeating a tool call does not repair that link.' },
  { problem: 'HTTP 503 — service unavailable', action: 'Retry after Tanduna or its sign-in service recovers. An outage is not evidence that your login is wrong.' },
  { problem: 'HTTP 403 or a forbidden tool result', action: 'For a connection failure, check the Tanduna address and account access. For a tool result, check current project membership and the capability required by that action.' },
  { problem: 'Signed in with a different account', action: 'Use the same sign-in method as your Tanduna account. Check the primary account in Plugins or sign in again from your local client. Creating another account does not link the two.' },
  { problem: 'Client missing or too old', action: 'Install or update Codex or Claude Code and check that its command runs in this terminal. Both support MCP servers that sign in through the browser.' },
];
