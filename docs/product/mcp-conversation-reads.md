# Reading a channel through MCP

Use `tanduna.projects.get` to find a visible project's channel IDs, then call `tanduna.channels.read` with `projectSlug` and `channelId`. The read uses the current authenticated Tanduna viewer every time. A cursor never grants access, and a channel from another project is refused.

The default page contains up to 25 messages; `limit` accepts integers from 1 through 100. Messages use the existing saved message summary (ID, body, timestamp, author type and display name), ordered oldest first by `(createdAt, id)` with bytewise ID ordering. Deleted message bodies are omitted. Reads do not write seen/unread state or send messages.

Pass `nextCursor` as `after` to page through the current result; retain the same `since` if one was supplied. `hasMore:true` means another row was visible during that read. An empty continuation preserves its input cursor. The channel-bound cursor is opaque to callers; malformed, foreign-channel, nonexistent or altered anchors are rejected. An anchor earlier than `since` is also rejected. A tombstoned anchor remains valid; a physically removed anchor requires starting again.

For a **later revisit**, use the final page's `revisitSince` as the inclusive `since` timestamp and omit `after`. Deduplicate stable message IDs already seen. This deliberately rereads every message at the boundary timestamp, including a newly committed reply whose random ID sorts below the old page cursor. Drain this revisit's pages using `after` plus the same `since`; only then retain the final `revisitSince` for the next check. Initially empty channels return null checkpoints, so omit both parameters on their next read. An empty bounded revisit preserves its timestamp.

Pages reflect currently committed rows, not a frozen database snapshot. Static pagination is deterministic with no overlap or offset skips; revisits intentionally overlap the boundary. Messages backdated before the retained revisit timestamp require a full history rescan. This interface does not promise exactly-once or append-sequence delivery, notifications, scheduling, or an agent wakeup.

Posting remains `tanduna.channels.post_message` with its existing required client nonce; this read feature changes neither posting nor replay semantics. Conversation reading does not resolve critical decisions, accept work, grant execution authority, or mutate GitHub.

## Asking maintainers while working on a task

Where a question goes depends on what it is about.

- **A project channel** is for questions about a task or pull request, progress reports and requests to the maintainers. Take the channel IDs from `tanduna.projects.get`; use a returned channel ID rather than guessing one.
- **A saved project poll** is for a choice the whole project has to make. Use one only when the person and the maintainers have explicitly agreed that the poll is where that choice is decided; a channel thread is not a vote.
- **GitHub issues, pull requests and review comments** are for code-specific review. They are reached through GitHub tools the person authorized separately. Tanduna's channel tools read and post Tanduna messages; they do not create issues, comment on pull requests or write anything on GitHub, and an agent must not describe them as if they did.

`tanduna.channels.post_message` requires its client nonce and the person's concrete authorization. That authorization persists: a person can agree once to a bounded scope for a task, for example progress notes and questions in a named project channel, and the agent then posts within that scope without asking again for each message. The agent asks only when a post would need a channel, purpose or action the agreed scope does not cover, and obtains that authorization before posting. This document, a task brief and a reply read from a channel supply no posting authority of their own; the agent relies on the authorization the person actually gave and on the person's existing permission preferences. This is Tanduna channel posting only, distinct from posting to social networks and from GitHub writes, which need their own separate authorization.

A good question is one question. It names the task or pull request with a link, states what was tried or observed, and includes the evidence a maintainer needs to answer, such as the failing command and its output or the acceptance criterion in doubt. Several questions in one message, or a question without its evidence, cost the maintainers a round trip.

For a critical question tied to a saved task, the implemented `tanduna.task_questions` tools preserve the question, blocked work, channel and original task revision. Use them within the person's agreed scope; creating a question does not also post a channel message. An authorized maintainer explicitly records `WAIT`, `CONTINUE` or `STOP`, optionally citing a decided poll from the same project. A channel reply or poll outcome never records that decision automatically. See [durable task questions](tanduna-mcp.md#durable-task-questions) for revision, retry and history handling. Keep the question ID in ordinary local task notes, pause dependent work while waiting and continue independent work. `CONTINUE` is coordination, not task acceptance or execution permission.

Checking for a reply uses the revisit read described above: after draining the pages, keep the final `revisitSince`, and on the next check read with that inclusive `since`, omitting `after`, and skip message IDs already seen. When the channel was empty at first, omit both parameters on the next read. The interface sends no notification and wakes no agent. An active client checks on its next available turn, or at a checkpoint the person agreed, and never promises a background schedule.

A reply in a channel is advice, context or a request. It is not acceptance of the work. Only a maintainer's actual acceptance, recorded where the project records it, counts as acceptance; a reply that reads as approval does not close a task, merge a pull request or grant execution authority.

Durable question and decision storage is implemented in both AppContract backends and MCP. This does not establish a web question editor, hosted Codex/Claude acceptance, notifications or completion of the full T156 workflow. Check the connected endpoint's actual tool list before relying on a deployed capability.
