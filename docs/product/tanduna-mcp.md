# Tanduna MCP — setup, tools and recovery

Current contract: the tools listed below. Clients connect with standard MCP authorization: the endpoint names Tanduna's sign-in service (Clerk) as its authorization server, and Codex or Claude Code register themselves and sign in through the browser with PKCE. MCP does not expose the entire platform.

Use the [public documentation](https://tanduna.com/docs), [MCP setup guide](https://tanduna.com/guide/connect-through-mcp), [agent index](https://tanduna.com/llms.txt), or [full guide and exact input schemas](https://tanduna.com/llms-full.txt). The public tool reference is generated from the same registry as the endpoint. Obtain the connected endpoint’s `tools/list` before relying on a tool name or schema.

Verification is specific: unit tests cover the bearer verifier (token, scope, audience, outage) and the protected-resource metadata; on staging, discovery, dynamic client registration and the authorize redirect were exercised with curl (2026-12-08). A real person's Codex or Claude Code session through the browser remains to be verified before this is claimed for production.

## Setup

Create your Tanduna account and choose your username on the website first. Sign in from the client with the same method (GitHub or email); an email account is not linked to a GitHub sign-in.

```sh
# Codex
codex mcp add tanduna --url https://tanduna.com/api/mcp
codex mcp login tanduna
# Claude Code (then run /mcp, pick tanduna and choose Authenticate)
claude mcp add --transport http tanduna https://tanduna.com/api/mcp
```

The browser opens Tanduna's sign-in; approve access and return to the client. Then ask the client to run `tanduna.projects.search`: a saved server entry alone is not a successful connection. The client stores and refreshes its own access. Signing out of the website does not disconnect the agent; disconnect with `codex mcp logout tanduna` or by clearing authentication in Claude Code's `/mcp`.

How it works: an unauthenticated request gets `401` with `WWW-Authenticate: Bearer resource_metadata="https://tanduna.com/.well-known/oauth-protected-resource/api/mcp"` (the challenge also carries `realm="Tanduna MCP"` and `scope="openid profile email"`). That RFC 9728 document names the authorization server; the client registers dynamically (RFC 7591) and runs the authorization-code flow with PKCE (S256), sending the endpoint as its RFC 8707 `resource`. Each MCP request carries the access token; Tanduna verifies it with Clerk, requires the `email` scope and, when the token names an audience, that it is this endpoint. The account is the Clerk user's Tanduna account (`usr_clerk_<id>`, verified primary email required); no web session is created.

## Current limits and recovery

Distinguish transport/login failures from a tool result. A tool can return HTTP 200 with `isError:true`; HTTP success alone is not a successful operation.

| Failure | Recovery |
| --- | --- |
| Browser sign-in did not open or stalls | Run the login on the computer where the browser is; open the link the client prints. |
| HTTP401 | Not signed in or the access expired and could not refresh. Run `codex mcp login tanduna` again, or Authenticate in `/mcp`. |
| HTTP409 during connection | Resolve the account link on the Tanduna website before reconnecting. |
| HTTP503 | Tanduna or its sign-in service is unavailable (including sign-in service throttling). Retry after recovery. |
| HTTP403 during connection | Check the configured origin and account access. |
| Tool `FORBIDDEN` or `NOT_FOUND` | Check current project access and the action’s required capability; unavailable/private items are not enumerated. |
| Wrong account | Disconnect (`codex mcp logout tanduna`, or clear authentication in `/mcp`) and sign in with the account's original method. |
| Client missing or too old | Install or update Codex or Claude Code; both support browser sign-in for MCP servers. |

Tool failures include `structuredContent.error` with `code`, `message` and `recovery`. For `INVALID_INPUT`, correct the named argument against the current schema. For `CONFLICT`, read current saved state and compare it with the intended change; do not guess a newer revision. `UNAVAILABLE` identifies a failed read that may be retried when the service returns.

`OUTCOME_UNKNOWN` means the write may already have been saved. Read saved state first, preserve the original nonce/requestKey and exact request, and never rotate a key merely to repeat the same intended operation. Tools without replay keys, including project and quest creation, need an explicit saved-state check before another creation. A timeout, connection loss or failed acknowledgement is not evidence of non-commit. A successful result is returned only after the tool and central persistence hook complete, but an error after commit cannot undo the earlier write.

Your client may require approval for a write. Review the agreed concrete action in the client; a blocked approval is not a successful server write. The person’s existing bounded authorization persists across calls. A task brief, tool description or reply grants no new authority. Read current state before mutation and preserve the normal role/capability checks.

A Tanduna web session is separate from the MCP access token; neither signs the other in or out. In-app Inbox notices do not wake an inactive agent or establish a background schedule. The MCP itself does not execute code, create GitHub pull requests, merge work or dispatch capacity.

Public and private projects are free during beta; public projects created during beta stay free after it. MCP access and discovery cost nothing. Campaign eligibility still requires a public GitHub repository and an established open-source license. Repository authorization remains a web workflow.

## What this adapter provides

`POST /api/mcp` is a stateless Streamable HTTP MCP endpoint. It implements JSON-RPC `initialize`, `ping`, `tools/list`, and `tools/call`, accepts the `notifications/initialized` notification, and returns JSON tool results as both text and `structuredContent`. `GET` and `DELETE` return `405` because this bounded server does not open server-sent event streams or allocate MCP sessions.

Every JSON-RPC `POST` requires a bearer actor verified from a Clerk OAuth access token (see Setup). The route passes that actor's Tanduna user ID to the existing `AppContract`; project visibility and mutation capabilities remain enforced by the same application boundary used by the web product. Browser cookies, GitHub provider tokens, Codex credentials, and user IDs supplied in tool arguments are not accepted as MCP identity. Unsupported `GET` and `DELETE` requests return `405` without opening a session.

The rendered/Markdown reference derives their exact input schemas from the endpoint registry; the table below summarizes their roles:

| Tool | Behavior |
| --- | --- |
| `tanduna.projects.search` | Search projects visible to the actor. Empty query returns the visible discovery set. |
| `tanduna.projects.get` | Read a visible project's saved campaign story, members and connected repository; `repository.connectionId` is what quests use as their repository. |
| `tanduna.quests.list` | Find quests. Without `projectSlug`: open quests across every public project, unclaimed first, with `query` and `available` filters. With it: that project's quests in bounded pages. |
| `tanduna.quests.get` | Read one quest in one call: saved fields and claim, the Markdown work brief, and its Gauntlet rules with recent pull request verdicts. |
| `tanduna.repositories.candidates` | Read unexpired repository choices authorized through the browser flow. |
| `tanduna.projects.create` | Create a project atomically with an authorized repository candidate; it does not create or publish a repository. |
| `tanduna.projects.update_story` | Replace a public campaign description, ordered story sections and related links against its exact previously read content. Requires project.configure. |
| `tanduna.projects.set_category` | Change a project's free-text category against the exact category previously read. One line, up to 100 characters. Same callers as `update_identity`. |
| `tanduna.projects.update_identity` | Rename a project or change its tagline against the exact name and tagline previously read. One line each, up to 200 and 500 characters. Requires a project owner or admin. |
| `tanduna.projects.add_image` | Add one PNG, JPEG or WebP image (at most 3 MiB) with alt text, from `imageUrl` (a file in the project's connected public GitHub repository, downloaded by Tanduna) or `imageBase64`, to a project; `cover: true` makes it the first image, which discovery shows as the cover. At most 6 images. Requires project.configure. |
| `tanduna.projects.update_roadmap` | Save the project's long-term roadmap for people: vision, horizons and quarters. Pass `roadmap.updatedAt` from `tanduna.projects.get` as `expectedUpdatedAt`. Requires project.configure. |
| `tanduna.projects.remove_image` | Remove one project image by the id `tanduna.projects.get` lists. Requires project.configure. |
| `tanduna.projects.join` | Join a visible project under existing membership rules. |
| `tanduna.inbox.list` | Read the current actor’s saved notifications with bounded state/category filtering; reading does not mark or archive. |
| `tanduna.quests.create` | Create a quest using the complete saved revision contract; `publish: true` puts it on the quest board in the same call, otherwise it is a maintainer draft. `sizeClass` S, M (default) or L sets the line budget. |
| `tanduna.quests.update` | Make exactly one change to a quest: `fields` (replace every field), `publish: true`, `close` with a reason, `done` with the merged pull request's number, or `gauntlet` (size class and changed-line budget; `null` resets it). |
| `tanduna.quests.claim` | Claim an open quest, with an optional note, and get its work brief. Joins a public project; lasts 48 hours unless a pull request is open; at most three per person per project. |
| `tanduna.quests.release` | Release a claim under existing claimant/maintainer rules; returns the saved quest or a minimal release receipt. |

The adapter does not expose invitations, member-role administration, releases, Build Jams, billing, treasury, general repository administration, pull requests, runners, pledges, leases, runs, or provider operations. Their presence elsewhere in source does not establish that they are operational. Claim and release are available through both the web and MCP. A successful claim coordinates work; it does not execute instructions or accept a contribution. Claim retries by the same person preserve the original claim; release is not marked idempotent, so read the quest after an uncertain response before retrying. Repository authorization begins in the web workspace; the tools can read its saved candidates and create a project with one. A maintainer publishes a draft quest with `tanduna.quests.update` and `publish: true`, or from its page. Capacity pledging, automatic execution and billing are not operational.

## Finding and claiming a quest

A new account needs no project to start. `tanduna.quests.list` with `available: true` returns the quests that can be claimed now (nobody holds them and their prerequisites are finished) across every public project: `total`, `quests` and `nextCursor`. Read one with `tanduna.quests.get` before agreeing to it, then `tanduna.quests.claim` with its `projectSlug` and `questId`. The claim returns the work brief, including the branch name the Gauntlet recognises, and says so if the account still has to link GitHub. Claiming coordinates work and does not execute or accept it; use `tanduna.quests.release` when stopping and read the quest back after an uncertain release.

With a `projectSlug`, `tanduna.quests.list` returns one bounded page of that project: `quests`, `totals`, `filteredCounts` and `page`. Limit is 1–100; the default is 25. Optional `query` searches text; `view` is `open` (default), `closed` or `all`; `status` must match the current tool enum; `available: true` narrows to available work. Follow `page.nextCursor` or `page.previousCursor` as `cursor` with the same filters and limit. A stale, malformed or mismatched cursor may restart the list with `page.reset: true`; deduplicate stable quest IDs. Cursors are not authorization.

The `fields` change of `tanduna.quests.update` replaces the complete revision; once a quest is published only its title, goal, body and acceptance criteria can change. Preserve unchanged fields and supply the observed `expectedRevision` to detect a concurrent edit; omitting it gives no conflict protection. Planning requirements and permitted models are edited on the quest's web page.

## Inbox

`tanduna.inbox.list` reads the current actor's saved notices, newest first: default 50, maximum 100. `state` is `ALL` (non-archived), `UNREAD`, `READ` or `ARCHIVED`; optional `category` selects one category. Pass `nextCursor` as `cursor` with the same filters; omit it for a later latest check. The cursor is an ordering marker, not an access grant or delivery checkpoint. Reading never marks or archives.

In-app notices do not wake inactive clients or create a background schedule. Confirm these capabilities through the connected endpoint’s actual tool list; local handler tests do not prove hosted client authentication.

Questions about a quest or its pull request go on GitHub, through tools the person authorized separately. A reply is advice, not acceptance of the work.

## Public campaign story editing

Read `tanduna.projects.get` before a story change. Build the complete `expected` snapshot from `project.descriptionMarkdown`, `campaign.storySections` and `campaign.links`; preserve exact text, nulls and array order. Agree on the replacement with the person and call `tanduna.projects.update_story` with `projectSlug`, `expected` and the complete replacement `content`. The existing `project.configure` capability is required, and this operation is limited to public projects. Empty descriptions, empty arrays or null metadata can clear content. Nonempty story sections supply the full story; the description still supplies the introduction.

A concurrent change rejects the stale save. After a conflict or uncertain result, read the saved project before retrying. Successful results return the authoritative campaign view after normal persistence. This operation does not upload covers or alter the project address, repository, license, frozen task plans or billing. New content text is limited to 300,000 UTF-8 bytes in total; the endpoint schema lists individual field and item limits.

## Publishing quests

`tanduna.quests.create` with `publish: true` posts a quest on the board in one call; without it the quest is a maintainer draft, and `tanduna.quests.update` with `publish: true` publishes it later. Plans published before this stay readable on `/projects/{projectSlug}/roadmap`.

## Gauntlet size budget

Each quest has a changed-line budget: its size class (S 300, M 600, L 1200) or a maintainer override. Lockfiles and generated files do not count. Going over the budget never bounces a pull request (owner decision 2026-12-09): the Gauntlet reports a size warning, says whether the description has a `## Size justification` section and quotes its first lines. The reviewer checks that justification against the quest's goal: was the size needed, or could the work be trimmed or split? Contributors size honestly and do not split work only to fit a budget.

For a quest bigger than its size type, raise its budget with `tanduna.quests.update` (`gauntlet`) and a one-line `budgetReason`. A raised budget without a reason is refused. The quest page, the work brief and the Gauntlet check show the budget and the reason.

## Transport and implementation notes

- The endpoint supports protocol versions `2025-11-25`, `2025-06-18`, and `2025-03-26`; initialization selects the requested supported version or responds with the latest supported version.
- Subsequent HTTP requests may send `MCP-Protocol-Version`. Unsupported values receive HTTP `400`.
- Each client message is one HTTP `POST`. JSON-RPC notifications receive HTTP `202` with no body.
- The server is stateless and sends no `MCP-Session-Id`; therefore no client session storage or reconnect stream is required.
- Tool argument validation errors and application rejections return MCP tool results with `isError: true`. Unknown tools and malformed protocol requests return JSON-RPC errors.
- Successful mutation results follow the application call and central persistence hook; PostgreSQL commits remain authoritative within their transactions. An error after commit may report OUTCOME_UNKNOWN; it does not roll back the committed write.
- If an `Origin` header is present, it must match the MCP endpoint origin.

The implementation uses platform `Request`, `Response`, and JSON primitives. No MCP SDK dependency was present in the workspace, and this bounded request-response surface does not need one. Add the official SDK only if later work requires stateful sessions, SSE, resources, prompts, sampling, or task-augmented tool execution.

Bearer verification asks Clerk's Backend API to verify the OAuth access token, then reads the Clerk user for its verified primary email. It accepts no cookie fallback. A rejected token returns 401, an account-binding conflict a redacted 409, and an unreachable or throttling Clerk a redacted 503. Tool errors use the separate structured recovery contract above. The endpoint advertises tools only; resources, prompts, sampling, resumable streams and task-augmented execution are not implemented by this adapter.

## Sources

Accessed 2026-09-05:

- [MCP Streamable HTTP transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)
- [MCP lifecycle and version negotiation](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle)
- [MCP tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)
- [MCP authorization](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)
- [RFC 9728 OAuth protected resource metadata](https://www.rfc-editor.org/rfc/rfc9728)
- [RFC 7591 dynamic client registration](https://www.rfc-editor.org/rfc/rfc7591) and [RFC 8707 resource indicators](https://www.rfc-editor.org/rfc/rfc8707)
- [Clerk as an OAuth identity provider](https://clerk.com/docs/guides/configure/auth-strategies/oauth/overview)

Login/client references checked 2026-09-09: [Codex MCP](https://developers.openai.com/codex/mcp), [Claude Code MCP](https://code.claude.com/docs/en/mcp). Commands rechecked 2026-12-08 against codex-cli 0.172.0 and Claude Code 2.1.336.
