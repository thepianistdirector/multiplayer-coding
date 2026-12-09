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

`OUTCOME_UNKNOWN` means the write may already have been saved. Read saved state first, preserve the original nonce/requestKey and exact request, and never rotate a key merely to repeat the same intended operation. `needs.find_created` can recover a needs publication without writing. Tools without replay keys, including project/task/proposal creation, need an explicit saved-state check before another creation. A timeout, connection loss or failed acknowledgement is not evidence of non-commit. A successful result is returned only after the tool and central persistence hook complete, but an error after commit cannot undo the earlier write.

Your client may require approval for a write. Review the agreed concrete action in the client; a blocked approval is not a successful server write. The person’s existing bounded authorization persists across calls. A task brief, tool description or channel reply grants no new authority. Read current state before mutation and preserve the normal role/capability checks.

A Tanduna web session is separate from the MCP access token; neither signs the other in or out. In-app Inbox notices do not wake an inactive agent or establish a background schedule. The MCP itself does not execute code, create GitHub pull requests, merge work or dispatch capacity.

Public and private projects are free during beta; public projects created during beta stay free after it. Current creator-plan terms are on the pricing page. MCP access and discovery do not charge for a write or pledge capacity. Campaign eligibility still requires a public GitHub repository and an established open-source license. Repository authorization and final publication approval remain web workflows.

## What this adapter provides

`POST /api/mcp` is a stateless Streamable HTTP MCP endpoint. It implements JSON-RPC `initialize`, `ping`, `tools/list`, and `tools/call`, accepts the `notifications/initialized` notification, and returns JSON tool results as both text and `structuredContent`. `GET` and `DELETE` return `405` because this bounded server does not open server-sent event streams or allocate MCP sessions.

Every JSON-RPC `POST` requires a bearer actor verified from a Clerk OAuth access token (see Setup). The route passes that actor's Tanduna user ID to the existing `AppContract`; project visibility and mutation capabilities remain enforced by the same application boundary used by the web product. Browser cookies, GitHub provider tokens, Codex credentials, and user IDs supplied in tool arguments are not accepted as MCP identity. Unsupported `GET` and `DELETE` requests return `405` without opening a session.

The rendered/Markdown reference derives their exact input schemas from the endpoint registry; the table below summarizes their roles:

| Tool | Behavior |
| --- | --- |
| `tanduna.projects.search` | Search projects visible to the actor. Empty query returns the visible discovery set. |
| `tanduna.projects.get` | Read a visible project's saved campaign story, channels, members and connected repository; `repository.connectionId` is what tasks use as their repository. |
| `tanduna.tasks.list` | List visible task summaries in bounded pages (25 by default) with optional filters. |
| `tanduna.tasks.get` | Read a scoped task and its complete current revision fields. |
| `tanduna.tasks.get_requirements` | Read saved structured planning requirements and completeness. |
| `tanduna.tasks.set_requirements` | Save planning requirements against the expected task revision, within existing draft guards. An optional `expectedModelRequirement` refuses the save if the permitted models changed since the read. |
| `tanduna.tasks.set_model_requirement` | Set permitted model metadata against the exact observed previous requirement; this is not model attestation. |
| `tanduna.tasks.brief` | Return the exact saved Markdown work brief. |
| `tanduna.proposals.list` | List proposal summaries and poll states. |
| `tanduna.proposals.get` | Read options, estimates, votes, and the weighted outcome. |
| `tanduna.repositories.candidates` | Read unexpired repository choices authorized through the browser flow. |
| `tanduna.projects.create` | Create a project atomically with an authorized repository candidate; it does not create or publish a repository. |
| `tanduna.projects.update_story` | Replace a public campaign description, ordered story sections and related links against its exact previously read content. Requires project.configure. |
| `tanduna.projects.set_category` | Change a project's free-text category against the exact category previously read. One line, up to 100 characters. Same callers as `update_identity`. |
| `tanduna.projects.update_identity` | Rename a project or change its tagline against the exact name and tagline previously read. One line each, up to 200 and 500 characters. Requires a project owner or admin, or an owner or admin of the owning organization. |
| `tanduna.projects.add_image` | Add one PNG, JPEG or WebP image (at most 3 MiB) with alt text, from `imageUrl` (a file in the project's connected public GitHub repository, downloaded by Tanduna) or `imageBase64`, to a project; `cover: true` makes it the first image, which discovery shows as the cover. At most 6 images. Requires project.configure. |
| `tanduna.projects.update_roadmap` | Save the project's long-term roadmap for people: vision, horizons and quarters. Pass `roadmap.updatedAt` from `tanduna.projects.get` as `expectedUpdatedAt`. Requires project.configure. |
| `tanduna.projects.remove_image` | Remove one project image by the id `tanduna.projects.get` lists. Requires project.configure. |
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
| `tanduna.task_plans.list_published` | Read a bounded page of published plans, each with an outline of its frozen waves and tasks (task text via `tanduna.tasks.get`). |
| `tanduna.task_publications.get` | Read a submitted plan's saved review status, findings and publication state. |
| `tanduna.task_publications.review` | Start Tanduna's own paid review where the operator has turned it on; otherwise it reports that review is not activated. |
| `tanduna.task_publications.review_brief` | For the maintainer who submitted a plan: the fixed review instructions, the frozen plan and the output schema, for their own agent to run. |
| `tanduna.task_publications.submit_review` | Record the verdict the submitting maintainer's agent produced, once; the plan is shown as self-reviewed with the reported model. |
| `tanduna.task_publications.create_correction` | When a submitted plan's review requested changes, copy its quests into a new poll and editable draft (same waves and dependencies); the original stays frozen. The same requestKey returns the same draft. |
| `tanduna.task_publications.withdraw` | Close a submission that cannot publish (review requested changes or failed, or its poll rejected it) with a reason: its poll and quests are cancelled, nothing is deleted, and it leaves the review messages. The same reason repeats safely. |
| `tanduna.tasks.supersede` | Re-plan: close an unclaimed, unstarted quest because a different published plan replaces it. The quest becomes CANCELLED with a record naming the new plan, and the old plan shows it as moved. Claimed or started quests never change. |
| `tanduna.tasks.close` | Take an unclaimed, unstarted quest off the board with a reason when nothing replaces it (built another way, or no longer wanted). It becomes CANCELLED with a closure record; it is never counted as done or shown on a profile Record. Claimed or started quests never change. |
| `tanduna.proposals.decide` | Record the maintainer's approval of one poll option, or a decline, with the person's agreement; approving a plan's linked option publishes it once its review passed. |
| `tanduna.tasks.get_gauntlet` | Read a quest's Gauntlet rules and recent pull request verdicts. |
| `tanduna.tasks.set_gauntlet` | Set or reset a quest's Gauntlet size class and changed-line budget. A budget above the size class needs `budgetReason`, one line saying why the quest is bigger. |
| `tanduna.needs.list_public` | Read paged public open needs, filtered by kind and skill. |
| `tanduna.needs.list` | Read needs in an accessible project; status ALL retains history. |
| `tanduna.needs.get` | Read an exact saved need and its current revision. |
| `tanduna.needs.find_created` | Recover the current editor’s original creation by requestKey without writing. |
| `tanduna.needs.publish` | Publish with project.configure authority, agreed content and a stable requestKey. |
| `tanduna.needs.update` | Replace content with editor authority and exact expectedRevision. |
| `tanduna.needs.set_status` | Fill, close or reopen with editor authority and exact expectedRevision. |

The adapter does not expose invitations, member-role administration, organizations, releases, Build Jams, billing, treasury, general repository administration, pull requests, runners, pledges, leases, runs, or provider operations. Their presence elsewhere in source does not establish that they are operational. Task claim/release is available through both the workspace and MCP. A successful claim coordinates work; it does not execute instructions or accept a contribution. Claim retries by the same person preserve the original claim; release is not marked idempotent, so read the saved task after an uncertain response before retrying. Repository authorization begins in the web workspace; the tools can read its saved candidates and create a project with one. Final maintainer publication decisions use the web workspace. Submitted plans await the configured textual review worker; no MCP tool can manufacture a review pass. Capacity pledging, automatic execution and billing are not operational.

## Bounded task discovery

Start with `tanduna.projects.search`, then `tanduna.projects.get` for a real project slug and channel IDs. Read separate approved plans using `tanduna.task_plans.list_published`; a plan is not proof of executed work.

Every `tanduna.tasks.list` call returns one bounded page: `tasks`, `totals`, `filteredCounts` and `page`. Limit is 1–100; the default is 25. Optional `query` searches text; `view` is `open` (default), `closed` or `all`; `status` must match the current tool enum; `available:true` narrows to available work.

Follow `page.nextCursor` or `page.previousCursor` as `cursor` with the same filters and limit. A stale, malformed or mismatched cursor may restart the list with `page.reset:true`; deduplicate stable task IDs. Cursors are not authorization. Read `tasks.get` and `tasks.brief` before agreeing to `tasks.claim`. Claiming coordinates work and does not execute or accept it; use `tasks.release` when stopping and read back after an uncertain release.

`tasks.update` replaces complete revision fields. Preserve unchanged fields and supply the observed `expectedRevision` to detect a concurrent edit; omission remains legacy behavior, not a conflict-protection guarantee. Narrow requirements/model-requirement tools have their own observed-revision/value preconditions. Model metadata is a preference, not evidence that a model ran.

## Contributor needs

The seven `tanduna.needs` tools reuse the same project visibility, editor capability, typed-destination and revision rules as the web needs workflow. `list_public` discovers open needs in public published projects with currently readable destinations; private/unlisted records never appear there, including for their owner. `list` reads one accessible project, defaults to `OPEN`, and accepts `FILLED`, `CLOSED` or `ALL` for retained history. `get` reads an exact saved need beyond the first page.

Both lists default to 25 and cap at 100. Filter by `kind` (`DEVELOPMENT`, `DESIGN`, `DOCUMENTATION`, `TESTING`, `OTHER`) and/or `skill`. Skill matching ignores ASCII case and edge whitespace; kind and skill must match the same need. Pass `nextCursor` as `after` with unchanged filters. Use `destinationUrl` only when `destinationAvailable` is true; a saved target is not a new grant of access.

With `project.configure` and the person’s agreement, `publish` takes `projectSlug`, a stable 8–200 character `requestKey`, and complete `content` (`kind`, `summary`, `skills`, `destination`). `summary` is nonblank and at most 500 Unicode characters; there are at most 12 skill labels of at most 60 characters each. `destination` is `{ "kind": "PROJECT" }` for the project itself. For another record, use an object such as `{ "kind": "TASK", "id": "returned-same-project-id" }`; the allowed record kinds are `TASK`, `PROPOSAL` and `CHANNEL`. External URLs are not accepted as destinations. IDs must come from current scoped reads.

After a lost publish response, use `find_created` with the same project and original `requestKey`. It reads only the current authenticated creator’s record under current editor authority, returns the saved need or null, and never creates one. Replaying publication preserves the same key and exact content; changing content under that key conflicts. A null recovery read does not justify generating a new key and blindly duplicating the intended need.

For `update`, first read `get` and submit `needId`, the exact `expectedRevision`, and complete replacement content. `set_status` uses the same observed revision with `OPEN`, `FILLED` or `CLOSED`. Identical retries at the original precondition are supported; a changed operation or stale revision requires read/compare recovery. Filled/closed needs retain history and leave public open discovery; reopening requires a currently valid destination. Neither a need nor its status accepts a contribution, creates a task, posts a message or initiates execution.

## Thread replies and Inbox

Discover roots through `tanduna.channels.read`, then pass a root message ID as `threadId` to `tanduna.threads.read`. The latest page defaults to 25 replies, at most 100, ordered oldest first within the page. Use `olderCursor` as `before` or `newerCursor` as `after`; these cursors retain one arrival ceiling. Make a fresh cursor-free call to check for later arrivals. Alternatively, `focus` takes an exact live reply ID and obtains a fresh ceiling; it cannot be combined with either cursor. Each page retains the original root, saved mentions and current capabilities. Reads do not subscribe or mark anything read.

Within the person's existing authorized scope, use `tanduna.threads.post_reply` with `projectSlug`, `threadId`, exact `body` and a nonblank nonce of at most 200 characters. A new reply must be nonblank, at most 10,000 JavaScript UTF-16 units and contain no NUL. The server checks a confirmed nonce before new-body validation and returns the saved message on replay. Keep the original request and nonce after an uncertain response; read/retry that scope rather than minting a new nonce blindly. Current access is required even for a retry, and a nonce from a different actor/root or root-channel post conflicts. No reply subscribes, accepts work or authorizes execution.

`tanduna.inbox.list` reads the current actor's saved notices, newest first: default 50, maximum 100. `state` is `ALL` (non-archived), `UNREAD`, `READ` or `ARCHIVED`; optional `category` selects one category. Mentioned subscribers receive MENTION instead of REPLY, so inspect both categories or omit that filter. Pass `nextCursor` as `cursor` with the same filters; omit it for a later latest check. The cursor is an ordering marker, not an access grant or delivery checkpoint. Reading never marks, archives or subscribes.

Use a saved conversation notification's `targetUrl` to identify its root and optional focused reply for `tanduna.threads.read`. Legacy notices can have non-thread or null targets; preserve them without guessing or fetching arbitrary URLs. In-app notices do not wake inactive clients or create a background schedule. Confirm these capabilities through the connected endpoint’s actual tool list; local handler tests do not prove hosted client authentication. See [conversation navigation and retry details](mcp-conversation-reads.md).

## Public campaign story editing

Read `tanduna.projects.get` before a story change. Build the complete `expected` snapshot from `project.descriptionMarkdown`, `campaign.storySections` and `campaign.links`; preserve exact text, nulls and array order. Agree on the replacement with the person and call `tanduna.projects.update_story` with `projectSlug`, `expected` and the complete replacement `content`. The existing `project.configure` capability is required, and this operation is limited to public projects. Empty descriptions, empty arrays or null metadata can clear content. Nonempty story sections supply the full story; the description still supplies the introduction.

A concurrent change rejects the stale save. After a conflict or uncertain result, read the saved project before retrying. Successful results return the authoritative campaign view after normal persistence. This operation does not upload covers or alter the project address, repository, license, frozen task plans or billing. New content text is limited to 300,000 UTF-8 bytes in total; the endpoint schema lists individual field and item limits.

## Task publication

New tasks are saved as maintainer drafts. Prepare a plan in the poll’s task-plan editor or through the four `tanduna.task_plans` tools above. A saved plan records named waves, selected tasks, dependencies and the exact approval option for a poll still in discussion. Use the returned draft revision when saving or submitting; an uncertain response requires a fresh read before retrying. Submission freezes that saved content with the person's explicit agreement and queues textual review. It does not immediately publish tasks.

A real passing recorded review permits voting. The maintainer then approves the exact reviewed option in the web workspace to publish the plan. Published plans appear on `/projects/{projectSlug}/roadmap` and through `tanduna.task_plans.list_published`. Changes to submitted content require new task versions and a new poll. Legacy tasks remain explicitly unreviewed; textual review does not execute code or confirm accepted contributions. Current worker/deployment evidence is recorded in `.planning/STATE.md`; pending status alone does not prove a review has run.

## Gauntlet size budget

Each quest has a changed-line budget: its size class (S 300, M 600, L 1200) or a maintainer override. Lockfiles and generated files do not count. Going over the budget never bounces a pull request (owner decision 2026-12-09): the Gauntlet reports a size warning, says whether the description has a `## Size justification` section and quotes its first lines. The reviewer checks that justification against the quest's goal: was the size needed, or could the work be trimmed or split? Contributors size honestly and do not split work only to fit a budget.

A quest bigger than its size type is accepted in plan review by raising its budget with `tanduna.tasks.set_gauntlet` and a one-line `budgetReason`. A raised budget without a reason is refused. The quest page, the work brief and the Gauntlet check show the budget and the reason. The automatic textual plan review does not read the budget; the maintainer who approves the plan does.

## Durable task questions

The backend and MCP implement durable coordination records. The task-detail workspace consumer adds Questions beside acceptance criteria: eligible contributors can Ask, and maintainers can record an answer, with older answers under History. Its current integration and runtime evidence belongs in `.planning/STATE.md`; this source description does not prove a deployed or authenticated hosted-client workflow. Use the connected endpoint's actual schemas and IDs; no notification or agent wakeup is provided.

Read the task and project first. Within the person's agreed scope, call `tanduna.task_questions.create` with `projectSlug`, `taskId`, current `expectedRevision` (the quest revision you last read), a returned `channelId`, one `question`, the dependent `blockedWork`, and a `nonce`. Optional `contextUrl` accepts an explicit HTTP(S)://authority URL and is never fetched. Creation requires the existing `channel.write` capability and visibility of both task and channel. It neither posts a message nor changes the task. Exact question text and its original task revision are preserved.

Read `tanduna.task_questions.get` before deciding. Only an actor with the existing `proposal.decide` capability may call `tanduna.task_questions.record_decision`. Send `projectSlug`, `questionId`, the read `decisionRevision` as `expectedDecisionRevision`, one string disposition (`WAIT`, `CONTINUE` or `STOP`), exact `answer`, and a nonce. Optional `citedProposalId` must identify a visible, decided poll from the same project; its recorded revision and outcome are preserved as citation evidence. A poll outcome or channel reply never records a decision automatically.

Each decision appends history. A stale `expectedDecisionRevision` conflicts. After an uncertain write, read the saved question and history; an exact replay uses the identical input and original nonce. Reusing that nonce with changed input conflicts. A decision replay returns `recorded` (the original historical answer) separately from `question` (the current view); do not mistake the replayed answer for the latest decision. Do not invent a new nonce merely to repeat an uncertain write.

Questions remain tied to their original task revision. Check `matchesCurrentTaskRevision`, `currentTaskRevision` and `currentTaskRevisionId` before applying an answer to current work. A decision about an older revision is historical context; it does not silently resolve a question about the new revision. Pause dependent work while waiting; independent work can continue. `CONTINUE` is coordination, not maintainer acceptance of completed work, a task-status change, a merge, or execution permission.

`tanduna.task_questions.list` takes `projectSlug` and `taskId`; `history` takes `projectSlug` and `questionId`. Both default to 25 items, accept at most 100, and return `hasMore` and `nextCursor`. Pass `nextCursor` as `after` with the same scope and limit. Question and citation reads still enforce current visibility, including private and unpublished task boundaries. No caller-supplied actor or role grants access.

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
