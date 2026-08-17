<!-- generated-by: gsd-doc-writer -->
# Realtime Architecture

Two realtime planes exist on purpose.

1. **Chat and project presence** — Supabase Realtime Broadcast/Presence plus Postgres-backed messages.
2. **Runner and Build Room** — Cloudflare Worker + Durable Objects, hibernating WebSockets, batched high-frequency events.

Do not put runner stdout through Supabase Realtime. Do not put ordinary chat through Durable Objects in v1.

```mermaid
flowchart LR
    subgraph ChatPlane
      Client[Web client] -->|optimistic nonce| API[Next.js mutation]
      API --> PG[(Postgres messages + outbox)]
      PG --> RT[Supabase Realtime]
      RT --> Client
    end
    subgraph RunnerPlane
      Runner[Local runner] -->|outbound WSS| GW[Edge gateway DO]
      Viewer[Build Room viewer] -->|JWT WSS| GW
      GW -->|normalized milestones| PG2[(Postgres run_events)]
      GW -->|raw chunks| R2[R2 or local store]
    end
```

## Chat and presence

Message flow:

1. Client creates an optimistic message with UUID and client nonce.
2. Server validates membership, content, rate limits, and attachment references.
3. A transaction inserts the message and outbox notification records.
4. The confirmed message is broadcast to authorized subscribers.
5. Clients reconcile by nonce/ID.

Requirements:

- ordered delivery reconciliation
- deduplication
- reconnect and backfill from durable rows
- unread state
- typing indicators with expiry
- online presence with a privacy setting
- batched reactions and read-state updates
- virtualized history
- offline composer draft persistence
- no private-channel subscription without RLS authorization

`RealtimeTransport` wraps this so a later Durable Object room can replace Supabase if measured limits require it.

## Runner and Build Room gateway

One Durable Object instance per active execution run or bounded Build Room partition.

Responsibilities:

- validate a Supabase JWT or short-lived runner token before upgrade
- pair devices
- maintain outbound runner connections
- track heartbeats
- deliver leases and cancellations
- receive batched run events
- fan out live events to authorized viewers
- hibernate WebSockets while idle
- keep minimal durable connection metadata
- persist normalized milestone events to Postgres
- upload raw log chunks to R2
- never persist provider credentials

Batching default: every **100 ms** or **20** logical events, whichever comes first. Critical status transitions flush immediately.

Sequence numbers and acknowledgements let the runner resume after reconnect without duplicating durable events.

## Event envelope

```ts
type EventEnvelope<TType extends string, TPayload> = {
  protocolVersion: number;
  eventId: string;
  type: TType;
  projectId: string;
  runId?: string;
  runnerId?: string;
  sequence?: number;
  occurredAt: string;
  traceId: string;
  payload: TPayload;
};
```

Discriminated unions for all event types. Unknown future events are ignored safely, not crash clients.

## Durable versus raw events

Persist in Postgres:

- run accepted
- lease issued / claimed
- run started
- phase changed
- checkpoint
- file / command / test summary
- provider limit
- policy denial
- branch / commit / PR created
- completion / failure / cancellation

Store high-volume raw stdout/stderr/event streams as compressed chunk objects in R2 (or `STORAGE_MODE=local`), with metadata rows and retention policies.

Never display or store hidden model reasoning. Display actions, tool calls, command results, diffs, summaries, tests, and explicit agent messages intended for the user.

## Background jobs and outbox

State mutation and outbox record share one Postgres transaction. An idempotent worker drains jobs on a schedule suitable for Vercel Cron, Supabase scheduled execution, or a lightweight process.

Jobs: notifications, email digests, GitHub reconciliation, search-vector refresh if not trigger-based, trending score, artifact cleanup, retention cleanup, Build Jam entitlement expiry, reputation projection, webhook side effects.

Retry with exponential jitter, dead-letter state, admin retry UI, per-job trace IDs. `JobQueue` allows Cloudflare Queues later.

## Performance targets

| Path | Target |
|------|--------|
| Message send acknowledgement | p95 ≤ 750 ms regional |
| Realtime message fanout | p95 ≤ 1 s |
| Runner milestone to viewer | p95 ≤ 1.5 s |
| Channel navigation after warm-up | perceived ≤ 300 ms |

Batch presence and runner events. Do not broadcast full task/project objects when an ID/version change is enough. Reconnect with jitter. Backfill from durable state. Apply per-room and per-user rate limits.

See [ADR 0003](../adr/0003-realtime-and-runner-gateway.md).
