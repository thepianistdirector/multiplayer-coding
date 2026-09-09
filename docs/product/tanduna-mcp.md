# Tanduna MCP public-beta adapter

Status: the authenticated MCP endpoint is deployed. The deployed adapter supports Codex and Claude Code with password or GitHub helper sign-in. Root verified an actual Codex project-search tool call and Claude Code HTTP connection against the real handler/local PostgreSQL fixture; its identity provider was explicitly a fixture. A complete production Supabase→helper→client sign-in remains unverified. Direct client OAuth is not the helper path, and the adapter does not expose the full platform.

Start with the [public documentation](https://tanduna.com/docs) or the canonical [MCP setup guide](https://tanduna.com/guide/connect-through-mcp). Agents can read the [short Markdown index](https://tanduna.com/llms.txt) and [full guide with current tool schemas](https://tanduna.com/llms-full.txt).

## What this adapter provides

`POST /api/mcp` is a stateless Streamable HTTP MCP endpoint. It implements JSON-RPC `initialize`, `ping`, `tools/list`, and `tools/call`, accepts the `notifications/initialized` notification, and returns JSON tool results as both text and `structuredContent`. `GET` and `DELETE` return `405` because this bounded server does not open server-sent event streams or allocate MCP sessions.

Every JSON-RPC `POST` requires a verified Supabase bearer actor. The route passes that actor's Tanduna user ID to the existing `AppContract`; project visibility and mutation capabilities remain enforced by the same application boundary used by the web product. Browser cookies, GitHub provider tokens, Codex credentials, and user IDs supplied in tool arguments are not accepted as MCP identity. Unsupported `GET` and `DELETE` requests return `405` without opening a session.

The source tool inventory contains 42 tools. Confirm a target endpoint with `tools/list`; this inventory does not establish deployment or hosted-client acceptance of each addition:

| Tool | Behavior |
| --- | --- |
| `tanduna.projects.search` | Search projects visible to the actor. Empty query returns the visible discovery set. |
| `tanduna.projects.get` | Read a visible project's saved campaign story, channels, and members. |
| `tanduna.tasks.list` | List task summaries for a visible project. |
| `tanduna.tasks.get` | Read a scoped task and its complete current revision fields. |
| `tanduna.tasks.get_requirements` | Read saved structured planning requirements and completeness. |
| `tanduna.tasks.set_requirements` | Save planning requirements against the expected task revision, within existing draft guards. |
| `tanduna.tasks.set_model_requirement` | Set permitted model metadata against the exact observed previous requirement; this is not model attestation. |
| `tanduna.tasks.brief` | Return the exact saved Markdown work brief. |
| `tanduna.proposals.list` | List proposal summaries and poll states. |
| `tanduna.proposals.get` | Read options, estimates, votes, and the weighted outcome. |
| `tanduna.repositories.candidates` | Read unexpired repository choices authorized through the browser flow. |
| `tanduna.projects.create` | Create a project atomically with an authorized repository candidate; it does not create or publish a repository. |
| `tanduna.projects.update_story` | Replace a public campaign description, ordered story sections and related links against its exact previously read content. Requires project.configure. |
| `tanduna.projects.join` | Join a visible project under existing membership rules. |
| `tanduna.channels.read` | Read bounded root-message history and revisit saved checkpoints; each message ID is a thread root. |
| `tanduna.channels.post_message` | Post to a scoped channel with a required client nonce for retry safety. |
| `tanduna.threads.read` | Read a saved root and bounded replies; navigate one arrival ceiling or focus an exact reply. |
| `tanduna.threads.post_reply` | Reply to a saved root with a retained nonce; confirmed retries return the original message and mentions. |
| `tanduna.inbox.list` | Read the current actor’s saved notifications with bounded state/category filtering; reading does not mark or archive. |
| `tanduna.proposals.create` | Create a discussion, optionally with alternative poll options. New options have null estimates and no recommendation. |
| `tanduna.proposals.open_vote` | Open a scoped proposal for voting under existing maintainer rules. |
| `tanduna.proposals.vote` | Record or replace the actor's vote for an existing option key. |
| `tanduna.tasks.create` | Create a task using the complete saved revision contract. |
| `tanduna.tasks.claim` | Claim an available published or legacy task using its saved ID, with an optional coordination note. |
| `tanduna.tasks.release` | Release a claim under existing claimant/maintainer rules; returns the saved task or a minimal release receipt. |
| `tanduna.tasks.update` | Replace all fields of a scoped task with a new revision. Existing product behavior may invalidate execution pledges. |
| `tanduna.task_questions.create` | Save one question and blocked work pinned to a task revision and scoped channel. |
| `tanduna.task_questions.get` | Read a question, current decision and whether its pinned task revision is still current. |
| `tanduna.task_questions.list` | Page through a task's saved questions. |
| `tanduna.task_questions.history` | Page through a question's immutable decision history. |
| `tanduna.task_questions.record_decision` | Record an explicit maintainer WAIT, CONTINUE or STOP decision against its expected decision revision. |
| `tanduna.task_plans.get_draft` | Read a maintainer's saved poll-bound plan and revision. |
| `tanduna.task_plans.save_draft` | Save named waves, task assignments and dependencies against the expected draft revision. |
| `tanduna.task_plans.submit_draft` | Freeze the exact saved revision with the person's agreement and queue textual review. Submission does not publish the tasks. |
| `tanduna.task_plans.list_published` | Read a bounded page of published plans with their frozen waves and tasks. |
| `tanduna.needs.list_public` | Read paged public open needs, filtered by kind and skill. |
| `tanduna.needs.list` | Read needs in an accessible project; status ALL retains history. |
| `tanduna.needs.get` | Read an exact saved need and its current revision. |
| `tanduna.needs.find_created` | Recover the current editor’s original creation by requestKey without writing. |
| `tanduna.needs.publish` | Publish with project.configure authority, agreed content and a stable requestKey. |
| `tanduna.needs.update` | Replace content with editor authority and exact expectedRevision. |
| `tanduna.needs.set_status` | Fill, close or reopen with editor authority and exact expectedRevision. |

The adapter does not expose invitations, member-role administration, organizations, releases, Build Jams, billing, treasury, general repository administration, pull requests, runners, pledges, leases, runs, or provider operations. Their presence elsewhere in source does not establish that they are operational. Task claim/release is available through both the workspace and MCP. A successful claim coordinates work; it does not execute instructions or accept a contribution. Claim retries by the same person preserve the original claim; release is not marked idempotent, so read the saved task after an uncertain response before retrying. Repository authorization begins in the web workspace; the tools can read its saved candidates and create a project with one. Final maintainer publication decisions use the web workspace. Submitted plans await the configured textual review worker; no MCP tool can manufacture a review pass. Capacity pledging, automatic execution and billing are not operational.

## Thread replies and Inbox

Discover roots through `tanduna.channels.read`, then pass a root message ID as `threadId` to `tanduna.threads.read`. The latest page defaults to 25 replies, at most 100, ordered oldest first within the page. Use `olderCursor` as `before` or `newerCursor` as `after`; these cursors retain one arrival ceiling. Make a fresh cursor-free call to check for later arrivals. Alternatively, `focus` takes an exact live reply ID and obtains a fresh ceiling; it cannot be combined with either cursor. Each page retains the original root, saved mentions and current capabilities. Reads do not subscribe or mark anything read.

Within the person's existing authorized scope, use `tanduna.threads.post_reply` with `projectSlug`, `threadId`, exact `body` and a nonblank nonce of at most 200 characters. A new reply must be nonblank, at most 10,000 JavaScript UTF-16 units and contain no NUL. The server checks a confirmed nonce before new-body validation and returns the saved message on replay. Keep the original request and nonce after an uncertain response; read/retry that scope rather than minting a new nonce blindly. Current access is required even for a retry, and a nonce from a different actor/root or root-channel post conflicts. No reply subscribes, accepts work or authorizes execution.

`tanduna.inbox.list` reads the current actor's saved notices, newest first: default 50, maximum 100. `state` is `ALL` (non-archived), `UNREAD`, `READ` or `ARCHIVED`; optional `category` selects one category. Mentioned subscribers receive MENTION instead of REPLY, so inspect both categories or omit that filter. Pass `nextCursor` as `cursor` with the same filters; omit it for a later latest check. The cursor is an ordering marker, not an access grant or delivery checkpoint. Reading never marks, archives or subscribes.

Use a saved conversation notification's `targetUrl` to identify its root and optional focused reply for `tanduna.threads.read`. Legacy notices can have non-thread or null targets; preserve them without guessing or fetching arbitrary URLs. In-app notices do not wake inactive clients or create a background schedule. These three source additions require confirmation through the connected endpoint's actual tool list; local handler tests do not prove hosted helper/client authentication. See [conversation navigation and retry details](mcp-conversation-reads.md).

## Beta helper setup

The public launcher is the current beta setup path for a confirmed Tanduna email/password account, with Node.js and Codex already installed. End-to-end production Codex login remains unverified. GitHub accounts can use the optional helper command `node tanduna-mcp-codex-login.mjs --github`. The browser and helper must run on the same computer; actual GitHub helper login remains unverified. Creating another email account does not link it to an existing GitHub account.

Run these three commands:

```sh
mkdir -p "$HOME/.local/share/tanduna"
curl -fsSL 'https://tanduna.com/downloads/tanduna-mcp-codex-login.mjs' -o "$HOME/.local/share/tanduna/tanduna-mcp-codex-login.mjs"
node "$HOME/.local/share/tanduna/tanduna-mcp-codex-login.mjs"
```

Running the third command explicitly authorizes the launcher to add the named `tanduna` entry to the current user's local Codex MCP configuration when it is absent. Before changing that configuration, the launcher runs:

```sh
codex mcp get tanduna --json
```

It reuses the entry only when the URL and bearer-token environment variable already match. If the name points somewhere else or is disabled, the launcher reports the conflict and stops without overwriting it. When the entry is absent, it runs the equivalent of:

```sh
codex mcp add tanduna --url 'https://tanduna.com/api/mcp' --bearer-token-env-var TANDUNA_ACCESS_TOKEN
```

The launcher fetches Tanduna's public connection settings from `/api/mcp/config`; no repository access, hidden key, or manual environment setup is required. It prompts for the email and hides password input, signs in directly at the public Supabase Auth token endpoint using the publishable key as `apikey`, verifies that a non-empty access token was returned, and starts `codex` with that short-lived token only in the child process environment. It does not send the publishable key as a bearer token, and it does not print or persist the password, access token, or refresh token. Arguments after `--` are forwarded to Codex, for example `node "$HOME/.local/share/tanduna/tanduna-mcp-codex-login.mjs" -- --model gpt-6-astra`.

For a local Tanduna instance, point only the public-config lookup at the local origin:

```sh
TANDUNA_URL='http://127.0.0.1:3100' node "$HOME/.local/share/tanduna/tanduna-mcp-codex-login.mjs"
```

The access token comes from this explicit Supabase login, not from a Tanduna browser session. Do not copy a browser cookie, put a token in the URL, or store a literal token in Codex configuration. The launcher intentionally does not retain a refresh token; after access-token expiry, exit and run it again. The optional `--github` flow uses the existing GitHub identity provider with PKCE and returns to `http://127.0.0.1:43821/tanduna-mcp/callback`. Tanduna must permit that exact callback. This is separate from direct Codex MCP OAuth login, which remains unavailable. No repository is connected by helper sign-in.

To exercise only the transport handshake and tool inventory without mutations:

```sh
TANDUNA_MCP_URL='https://<tanduna-host>/api/mcp' \
TANDUNA_ACCESS_TOKEN='<short-lived Supabase access token>' \
node scripts/tanduna-mcp-smoke.mjs
```

The script never prints the token. It performs `initialize`, `notifications/initialized`, and `tools/list` only.

## Current limits and recovery

A Tanduna browser session is not a Codex MCP client session. `codex mcp login tanduna` is not a verified setup path for this deployment. Direct client OAuth remains future work; this document does not provide speculative commands for it.

If the helper reports an existing conflicting Codex entry, inspect that local entry rather than overwriting it. If account confirmation is incomplete or sign-in fails, resolve it in the web workspace before retrying. If the short-lived session expires, exit the launched Codex process and run the helper again. Never treat a successful endpoint handshake or tool listing as proof that a complete client login succeeded.

Start agent work by searching projects, reading one project, listing its tasks, and fetching a selected task's saved brief. Use IDs returned by these reads. Claim and release through the supported MCP tools or web workspace. Before `tanduna.tasks.update`, read the current revision and supply the complete required fields; the operation replaces those fields, rather than accepting a partial patch. A saved task, downloaded brief or successful write says nothing about what model ran, whether code was executed or whether maintainers accepted a contribution.

Public projects created during beta stay free forever. Additional public beta projects are free; publishing new projects after beta requires a paid creator account under the planned policy. Billing is not active. Campaign eligibility still requires a public GitHub repository and an established open-source license; creating a Tanduna project neither creates a repository nor opens capacity pledging.

Your client may request approval before replacing a story, updating a task or releasing a claim. Review and approve the intended change in the client. An unattended client configured to refuse approval requests can reject these calls before they reach Tanduna; changing the tool listing or a successful read does not prove a write occurred.

## Transport and implementation notes

- The endpoint supports protocol versions `2025-11-25`, `2025-06-18`, and `2025-03-26`; initialization selects the requested supported version or responds with the latest supported version.
- Subsequent HTTP requests may send `MCP-Protocol-Version`. Unsupported values receive HTTP `400`.
- Each client message is one HTTP `POST`. JSON-RPC notifications receive HTTP `202` with no body.
- The server is stateless and sends no `MCP-Session-Id`; therefore no client session storage or reconnect stream is required.
- Tool argument validation errors and application rejections return MCP tool results with `isError: true`. Unknown tools and malformed protocol requests return JSON-RPC errors.
- Mutation responses are produced only after the existing application call and file-backend persistence complete. PostgreSQL mutations remain authoritative inside their existing transaction boundaries.
- If an `Origin` header is present, it must match the MCP endpoint origin.

The implementation uses platform `Request`, `Response`, and JSON primitives. No MCP SDK dependency was present in the workspace, and this bounded request-response surface does not need one. Add the official SDK only if later work requires stateful sessions, SSE, OAuth middleware, resources, prompts, sampling, or task-augmented tool execution.

## Sources

Accessed 2026-09-05:

- [MCP Streamable HTTP transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)
- [MCP lifecycle and version negotiation](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle)
- [MCP tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)
- [MCP authorization](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)
- [Supabase OAuth 2.1 Server](https://supabase.com/docs/guides/auth/oauth-server)
- [Supabase MCP authentication](https://supabase.com/docs/guides/auth/oauth-server/mcp-authentication)

## Public campaign story editing

Read `tanduna.projects.get` before a story change. Build the complete `expected` snapshot from `project.descriptionMarkdown`, `campaign.storySections` and `campaign.links`; preserve exact text, nulls and array order. Agree on the replacement with the person and call `tanduna.projects.update_story` with `projectSlug`, `expected` and the complete replacement `content`. The existing `project.configure` capability is required, and this operation is limited to public projects. Empty descriptions, empty arrays or null metadata can clear content. Nonempty story sections supply the full story; the description still supplies the introduction.

A concurrent change rejects the stale save. After a conflict or uncertain result, read the saved project before retrying. Successful results return the authoritative campaign view after normal persistence. This operation does not upload covers or alter the project address, repository, license, frozen task plans or billing. New content text is limited to 300,000 UTF-8 bytes in total; the endpoint schema lists individual field and item limits.

## Task publication

New tasks are saved as maintainer drafts. Prepare a plan in the poll’s task-plan editor or through the four `tanduna.task_plans` tools above. A saved plan records named waves, selected tasks, dependencies and the exact approval option for a poll still in discussion. Use the returned draft revision when saving or submitting; an uncertain response requires a fresh read before retrying. Submission freezes that saved content with the person's explicit agreement and queues textual review. It does not immediately publish tasks.

A real passing recorded review permits voting. The maintainer then approves the exact reviewed option in the web workspace to publish the plan. Published plans appear on `/projects/{projectSlug}/roadmap` and through `tanduna.task_plans.list_published`. Changes to submitted content require new task versions and a new poll. Legacy tasks remain explicitly unreviewed; textual review does not execute code or confirm accepted contributions. Current worker/deployment evidence is recorded in `.planning/STATE.md`; pending status alone does not prove a review has run.

## Claude Code and agent onboarding

Use the same helper with `--client claude`, optionally adding `--github`. Node22 is recommended. Claude Code receives `--mcp-config` JSON containing a literal environment-variable reference in its Authorization header, followed by `--strict-mcp-config` and user arguments. The actual bearer is supplied only to the child environment. This session does not write permanent Claude settings. Its unrelated MCP configurations are ignored only for that session. `--client codex` is explicit default behavior; existing Codex configuration checks remain unchanged.

The landing, documentation index and MCP guide offer **Copy setup for my agent**. The brief points at current canonical docs, lets the agent configure local prerequisites/client settings, and leaves registration, email confirmation, GitHub consent and credential entry to the person. It requires an actual connected-server/tool-list/read-only search check, not a success claim based on copying commands. Clipboard-denied recovery exposes selectable text.

Claude Code2.1.261 `mcp list` does not consume session-only `--mcp-config`; root used an isolated temporary configuration containing only the local fixture URL and environment placeholder to verify its real HTTP transport. It reported Connected and the fixture recorded initialize. No Fable/model request or Claude provider login was invoked. In the earlier 15-tool fixture, Codex0.153.4 initialized, listed those tools and called `tanduna.projects.search` successfully as the local fixture actor. Neither observation proves production helper sign-in.

## Durable task questions

The backend and MCP implement durable coordination records. The task-detail workspace consumer adds Questions beside acceptance criteria: eligible contributors can Ask, and maintainers can record an answer, with older answers under History. Its current integration and runtime evidence belongs in `.planning/STATE.md`; this source description does not prove a deployed or authenticated hosted-client workflow. Use the connected endpoint's actual schemas and IDs; no notification or agent wakeup is provided.

Read the task and project first. Within the person's agreed scope, call `tanduna.task_questions.create` with `projectSlug`, `taskId`, current `expectedTaskRevision`, a returned `channelId`, one `question`, the dependent `blockedWork`, and a `nonce`. Optional `contextUrl` accepts an explicit HTTP(S)://authority URL and is never fetched. Creation requires the existing `channel.write` capability and visibility of both task and channel. It neither posts a message nor changes the task. Exact question text and its original task revision are preserved.

Read `tanduna.task_questions.get` before deciding. Only an actor with the existing `proposal.decide` capability may call `tanduna.task_questions.record_decision`. Send `projectSlug`, `questionId`, the read `decisionRevision` as `expectedDecisionRevision`, one string disposition (`WAIT`, `CONTINUE` or `STOP`), exact `answer`, and a nonce. Optional `citedProposalId` must identify a visible, decided poll from the same project; its recorded revision and outcome are preserved as citation evidence. A poll outcome or channel reply never records a decision automatically.

Each decision appends history. A stale `expectedDecisionRevision` conflicts. After an uncertain write, read the saved question and history; an exact replay uses the identical input and original nonce. Reusing that nonce with changed input conflicts. A decision replay returns `recorded` (the original historical answer) separately from `question` (the current view); do not mistake the replayed answer for the latest decision. Do not invent a new nonce merely to repeat an uncertain write.

Questions remain tied to their original task revision. Check `matchesCurrentTaskRevision`, `currentTaskRevision` and `currentTaskRevisionId` before applying an answer to current work. A decision about an older revision is historical context; it does not silently resolve a question about the new revision. Pause dependent work while waiting; independent work can continue. `CONTINUE` is coordination, not maintainer acceptance of completed work, a task-status change, a merge, or execution permission.

`tanduna.task_questions.list` takes `projectSlug` and `taskId`; `history` takes `projectSlug` and `questionId`. Both default to 25 items, accept at most 100, and return `hasMore` and `nextCursor`. Pass `nextCursor` as `after` with the same scope and limit. Question and citation reads still enforce current visibility, including private and unpublished task boundaries. No caller-supplied actor or role grants access.


## Bounded discovery and recovery

Prefer `tanduna.tasks.list` with `limit:25` and optional `available`, `query`, `view` and `status`. Follow `page.nextCursor` as `cursor` with identical filters and limit; `page.reset` indicates a restart, so deduplicate task IDs. Omitting all paging and filter arguments preserves the legacy complete list. Needs lists default to 25 and cap at 100; follow `nextCursor` as `after` with unchanged filters.

Needs publishing retains a stable `requestKey` and exact content. Recover uncertain creation with `tanduna.needs.find_created`. Read `needs.get` before revisioned update/status changes. Typed destinations reference existing same-project records; use a returned destination URL only when `destinationAvailable` is true. FILLED and CLOSED retain history.

Tool failures include `structuredContent.error` with `code`, `message`, and `recovery`. `OUTCOME_UNKNOWN` means the write may already be saved: read current state, preserve original nonces/request keys, and never blindly repeat a creation without replay support. Read failures use `UNAVAILABLE`; initialization or authentication-service outages return a redacted HTTP 503 JSON-RPC error.


## Login checks and actionable failures

Every normal helper launch checks local CLI support first, then authenticates and verifies MCP initialize, tools/list and a read-only projects.search before launching. `--check` runs only authentication and the endpoint check, without requiring an installed agent, changing client configuration or making a model request. It does not prove the selected client itself connected: inspect its MCP menu after launch.

Public config must match the exact requested HTTPS origin (loopback HTTP is permitted for local development). Discovery, password/PKCE exchanges and MCP checks reject HTTP redirects. Codex setup checks bounded subprocess results, refuses competing authorization headers and preserves existing tool restrictions with a warning. Tokens remain only in process memory and the launched child's environment; no refresh token or provider token is retained. Session expiry still requires rerunning the helper.

Unconfirmed email, invalid credentials and rate limits have bounded recovery messages without echoing arbitrary provider details. Actual MCP bearer verification distinguishes rejected identity (401), account binding conflict (409), and provider/network outage (503); verification requests have a ten-second timeout. No cookie fallback or caller-selected actor is accepted.

Official references checked 2026-09-09: [Codex MCP](https://developers.openai.com/codex/mcp), [Claude Code MCP](https://code.claude.com/docs/en/mcp), [Supabase sessions](https://supabase.com/docs/guides/auth/sessions), and [Supabase error codes](https://supabase.com/docs/guides/auth/debugging/error-codes).
