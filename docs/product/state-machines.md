<!-- generated-by: gsd-doc-writer -->
# State Machines

Domain transitions are pure functions in `packages/domain/src/state-machines.ts`. UI and API handlers must call these functions inside a transaction. Arbitrary status string writes are forbidden.

Illegal transitions throw `DomainError` with code `INVALID_STATE`.

## Project status

`DRAFT → ACTIVE → PAUSED → ARCHIVED` (and `ACTIVE ↔ PAUSED`). Archived projects do not consume owner quota. Draft public projects are not discoverable.

## Proposal

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> DISCUSSION
    DRAFT --> CANCELLED
    DISCUSSION --> VOTING
    DISCUSSION --> CANCELLED
    DISCUSSION --> SUPERSEDED
    VOTING --> DECIDED_APPROVED
    VOTING --> DECIDED_REJECTED
    VOTING --> DEFERRED
    VOTING --> CANCELLED
    DECIDED_APPROVED --> IMPLEMENTING
    DECIDED_APPROVED --> SUPERSEDED
    DECIDED_REJECTED --> SUPERSEDED
    DEFERRED --> DISCUSSION
    DEFERRED --> VOTING
    DEFERRED --> CANCELLED
    IMPLEMENTING --> DELIVERED
    IMPLEMENTING --> SUPERSEDED
    DELIVERED --> [*]
    SUPERSEDED --> [*]
    CANCELLED --> [*]
```

Closing a vote persists the result projection and the exact proposal revision. Votes never start a run or merge.

## Task

```mermaid
stateDiagram-v2
    [*] --> BACKLOG
    BACKLOG --> READY
    BACKLOG --> CANCELLED
    READY --> CLAIMED
    READY --> BACKLOG
    READY --> CANCELLED
    CLAIMED --> IN_PROGRESS
    CLAIMED --> READY
    CLAIMED --> CANCELLED
    IN_PROGRESS --> BLOCKED
    IN_PROGRESS --> IN_REVIEW
    IN_PROGRESS --> DONE
    IN_PROGRESS --> CANCELLED
    BLOCKED --> IN_PROGRESS
    BLOCKED --> READY
    BLOCKED --> CANCELLED
    IN_REVIEW --> DONE
    IN_REVIEW --> IN_PROGRESS
    IN_REVIEW --> CANCELLED
    DONE --> [*]
    CANCELLED --> [*]
```

`DONE` requires evidence appropriate to the task or an authorized manual completion reason.

Changing an execution-relevant field increments `task_revision`, recalculates `task_revision_hash`, and invalidates pending pledges and unused leases. Execution-relevant fields:

- title or normalized goal
- body
- acceptance criteria
- repository
- base SHA
- allowed / prohibited paths
- required commands / tests
- network policy
- secret scope
- maximum execution permissions
- expected artifact type

## Build Slot

```mermaid
stateDiagram-v2
    [*] --> QUEUED
    QUEUED --> ACTIVE
    QUEUED --> CANCELLED
    ACTIVE --> PAUSED
    ACTIVE --> BLOCKED
    ACTIVE --> IN_REVIEW
    ACTIVE --> COMPLETED
    ACTIVE --> CANCELLED
    PAUSED --> ACTIVE
    PAUSED --> CANCELLED
    BLOCKED --> ACTIVE
    BLOCKED --> CANCELLED
    IN_REVIEW --> COMPLETED
    IN_REVIEW --> ACTIVE
    IN_REVIEW --> CANCELLED
    COMPLETED --> [*]
    CANCELLED --> [*]
```

Quota-consuming states: `ACTIVE`, `PAUSED`, `IN_REVIEW`. Quota check and state update occur in one transaction or advisory lock.

## Pledge

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> OFFERED
    DRAFT --> REVOKED
    OFFERED --> ACCEPTED
    OFFERED --> REJECTED
    OFFERED --> REVOKED
    OFFERED --> EXPIRED
    OFFERED --> INVALIDATED
    ACCEPTED --> LEASED
    ACCEPTED --> REVOKED
    ACCEPTED --> EXPIRED
    ACCEPTED --> INVALIDATED
    LEASED --> RUNNING
    LEASED --> EXPIRED
    LEASED --> INVALIDATED
    LEASED --> FAILED
    RUNNING --> COMPLETED
    RUNNING --> FAILED
    RUNNING --> BLOCKED
    RUNNING --> REVOKED
    BLOCKED --> RUNNING
    BLOCKED --> FAILED
    BLOCKED --> REVOKED
    REJECTED --> [*]
    REVOKED --> [*]
    EXPIRED --> [*]
    INVALIDATED --> [*]
    COMPLETED --> [*]
    FAILED --> [*]
```

Terminal pledge statuses: `REJECTED`, `REVOKED`, `EXPIRED`, `INVALIDATED`, `COMPLETED`, `FAILED`.

## Run (platform)

```mermaid
stateDiagram-v2
    [*] --> QUEUED
    QUEUED --> LEASED
    QUEUED --> CANCELLED
    LEASED --> STARTING
    LEASED --> CANCELLED
    LEASED --> TIMED_OUT
    STARTING --> RUNNING
    STARTING --> FAILED
    STARTING --> CANCELLED
    STARTING --> BLOCKED_POLICY
    STARTING --> BLOCKED_INPUT
    RUNNING --> PAUSED
    RUNNING --> BLOCKED_PROVIDER_LIMIT
    RUNNING --> BLOCKED_POLICY
    RUNNING --> BLOCKED_INPUT
    RUNNING --> COMPLETED
    RUNNING --> FAILED
    RUNNING --> CANCELLED
    RUNNING --> TIMED_OUT
    RUNNING --> LOST
    PAUSED --> RUNNING
    PAUSED --> CANCELLED
    PAUSED --> TIMED_OUT
    BLOCKED_PROVIDER_LIMIT --> RUNNING
    BLOCKED_PROVIDER_LIMIT --> CANCELLED
    BLOCKED_PROVIDER_LIMIT --> FAILED
    BLOCKED_POLICY --> CANCELLED
    BLOCKED_POLICY --> FAILED
    BLOCKED_INPUT --> RUNNING
    BLOCKED_INPUT --> CANCELLED
    BLOCKED_INPUT --> FAILED
    COMPLETED --> [*]
    FAILED --> [*]
    CANCELLED --> [*]
    TIMED_OUT --> [*]
    LOST --> [*]
```

Terminal run statuses: `COMPLETED`, `FAILED`, `CANCELLED`, `TIMED_OUT`, `LOST`. A late event cannot revive a terminal run. `isTerminalRun` is the guard.

Provider usage exhaustion sets `BLOCKED_PROVIDER_LIMIT`, preserves the checkpoint, and never bypasses the provider.

## Runner (platform presence)

`PAIRING | ONLINE | BUSY | DEGRADED | OFFLINE | REVOKED | UPDATE_REQUIRED`

Ownership: `PERSONAL | PROJECT`.

## Runner (local daemon)

Persistent local machine in `runner-core` with crash recovery:

`UNPAIRED → PAIRING → IDLE → LEASE_RECEIVED → VALIDATING → PREPARING_WORKSPACE → RUNNING ↔ CHECKPOINTING → PUSHING_RESULT → WAITING_REVIEW`

Also: `PAUSED`, `BLOCKED_PROVIDER_LIMIT`, `CANCELLING`, `COMPLETED`, `FAILED`, `REVOKED`.

Non-secret run state persists in a local embedded database. Sensitive local metadata is encrypted. Default work happens in an isolated worktree, never the user's primary working tree.

## Auto-start conditions

Auto-start occurs only if all of the following are true:

- pledge explicitly enabled auto-start
- exact task hash still matches
- maintainer acceptance is valid
- user and runner are not revoked
- runner policy permits the project/task
- project has an available Build Slot and run concurrency
- no required manual approval remains
- runner is online or comes online before lease expiry

Otherwise the UI shows a precise blocked state.

## Membership kinds

`COMMUNITY` versus `ACTIVE_BUILDER`. Only the latter consumes personal external-builder entitlement unless a sponsorship grant covers that project.
