<!-- generated-by: gsd-doc-writer -->
# ADR 0003 — Supabase Realtime and a Separate Runner Gateway

- **Status:** Accepted
- **Date:** 2026-08-16

## Context

Chat/presence is frequent but small. Runner output is high-frequency, bursty, and long-lived. Putting both on one transport either overpays for idle sockets or drops runner fidelity.

## Decision

Split realtime:

1. **Chat and project presence** — Supabase Realtime Broadcast/Presence with Postgres-backed messages and RLS-authorized channels.
2. **Runner pairing, heartbeats, leases, Build Room fanout** — Cloudflare Worker + Durable Objects with hibernating WebSockets. One DO per active run or bounded Build Room partition.

Normalized milestone events persist in Postgres. Raw log chunks go to object storage.

Batch runner events every 100 ms or 20 events; flush status transitions immediately.

`RealtimeTransport` and the gateway protocol are versioned so chat can later move to Durable Objects **only if** measured limits require it.

## Consequences

- Two connection stacks to operate and authenticate (session JWT vs runner device credential).
- Idle Build Rooms do not pay continuously (hibernation).
- Clients must reconcile chat by nonce and runner events by sequence + durable backfill.
- Load tests must document when (if ever) to move chat.
