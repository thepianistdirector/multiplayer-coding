# Auditor 07 — Chat / shell / realtime / inbox

**Area:** Chat / shell / realtime / inbox basics  
**Overall:** Desktop scaffold plus a file-backed post API, not the CHAT-01..05 / §15 / §29.4 product. Domain types and docs describe a full Discord-like plane. Working UX is a four-column CSS frame, a plaintext composer, and an in-process pub/sub that the browser never joins. Edge Durable Objects stay runner-only, which is correct.

`docs/implementation-status.md` marks Phase 2 done. `.planning/REQUIREMENTS.md` still has CHAT-01..05 and NOTF-01 pending. The requirements file is the accurate one.

## Domain types vs working UX

| Spec / type | Working UX / API |
| --- | --- |
| `AuthorType` HUMAN \| AGENT \| SYSTEM | `postMessage` always writes HUMAN |
| `channel.read` / `channel.write` | Write enforced. Read never asserted |
| `channel_permissions` / private channels | No type, no table, no ACL |
| Message nonce, `deletedAt` | Fields exist. Client never sends nonce. `deletedAt` always null |
| Threads, reactions, mentions, attachments | Absent from models, SQL, APIs, UI |
| `has_channel_access` RLS | Not in SQL. No channels/messages tables |
| Inbox categories (NOTF-01) | Flat `{title, body, read}`. `read` never toggled |
| Presence / typing | In-process Map. Web never calls it |

## Shell completeness

Four-column desktop on `/p/[projectSlug]/*` only: rail 56px, project nav 240px, main, context rail 288px (members + role). Not the §29.4 channel surface.

Missing CHAT-01: ⌘/Ctrl+K, ⌘/Ctrl+P, shortcut help. Root layout is html/body only. `/app` has rail + main, no four columns.

CHAT-05: no bottom nav, no channel-list sheet, thread route is a title stub, no tablet drawer. Rails hide via Tailwind breakpoints only.

## Message pipeline

What works: project seeds `general`, `current-build`, `proposals`, `releases`. Channel page lists messages and posts via server action. `postMessage` checks `channel.write`, dedupes `(nonce, channelId)`, persists to file store, publishes `message.created`. React renders body as text (XSS-safe, not markdown).

No `/api/v1/messages`. No `getScopedChannel`. No server tests call `postMessage`.

CHAT-02 missing: threads, reactions, mentions, attachments, presence UI, typing, agent/system treatments, header controls, virtualization, unread divider, optimistic send, moderation.

CHAT-03: server defaults nonce if client omits it. No tombstones, edits, sanitizer, keyset API. `db.outbox` unused. Publish is fire-and-forget.

## CHAT-04 — highest-severity gap in scope

1. No chat tables, no chat RLS.
2. No private-channel model.
3. Read IDOR: channel page ignores `projectSlug`, loads by raw `channelId`. `/p/neon-colony/channels/<aster-channel-id>` shows private messages.
4. Realtime `subscribe` adds a callback with no JWT/RLS.
5. Write is project-scoped, not channel-ACL-scoped.
6. `channel.read` unused on read paths. Billing-admin-must-not-read-private-chat is unenforceable.

## Realtime: mock vs live

`packages/realtime`: `createInProcessRealtime()` only. No supabase-js. Default adapter always in-process. Web does not depend on `@multiplayer/realtime`. Channel page never subscribes.

Docs say v1 is Supabase Broadcast/Presence. Code does not match.

Durable Objects (`PAIRING_HUB`, `RUNNER_GATEWAY`, `RUN_ROOM`) are runner-only. Correct per §15.2 / ADR 0003. Gap is the missing Supabase chat plane, not chat-on-DO.

## Inbox (NOTF-01)

`inbox(userId)` returns notifications newest-first. Pages: `/app/inbox` and home slice.

Emitted: invitation, builder granted, builder requested, pledge offered, draft PR opened.

No filters, no kind field, no mark read, no archive, no mute. `@multiplayer/notifications` is an unused `InboxItem` interface. Scenario A only asserts `inbox('usr_alice').length > 0`.

## Gaps for plan

1. **P0 CHAT-04:** SQL channels/messages + `has_channel_access` + `getScopedChannel` + tests mirroring `getScopedTask`.
2. **P0 CHAT-03:** Client UUID + nonce, tombstones, edits, markdown sanitizer, keyset, rate limits, transactional outbox, AGENT/SYSTEM write paths, `postMessage` tests.
3. **P0 Realtime adapter split:** `createSupabaseRealtime()` behind existing interface; keep in-process for tests. Do not put chat on `RUN_ROOM`.
4. **P1 CHAT-02:** Threads, reactions, mentions, attachments, typing, presence, virtualized list.
5. **P1 CHAT-01 / CHAT-05:** Palette, switcher, mobile bottom nav, sheets, drawers.
6. **P1 NOTF-01:** Category kinds, emit mention/reply, filters, unread, archive.
7. **P2 Honesty:** Uncheck Phase 2 chat/inbox/responsive claims.
