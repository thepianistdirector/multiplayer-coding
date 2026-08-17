<!-- generated-by: gsd-doc-writer -->
# Billing Architecture

Joining is free. MULTIPLAYER sells **capacity**, not seats. Lemon Squeezy is the first `BillingProvider`. `BILLING_MODE=mock` must exercise the same state machine without paid credentials.

```mermaid
flowchart TD
    User[Owner or sponsor] --> UI[Billing UI]
    UI --> Engine[resolveEntitlements]
    Engine --> Grants[(entitlement_grants)]
    Engine --> Plans[(plans / plan_entitlements)]
    UI --> Provider[BillingProvider]
    Provider --> LS[Lemon Squeezy or mock]
    LS -->|signed webhook| Hook["POST /api/webhooks/lemonsqueezy"]
    Hook --> Deliveries[billing_webhook_deliveries]
    Deliveries --> Grants
    Grants --> Quotas[quota_usage]
    Quotas --> Slots[Build Slot activation]
    Treasury[project_treasuries] --> Ledger[credit_ledger_entries]
```

## Provider responsibilities

Support:

- Builder Plus subscription
- Project Boost subscription
- Project Scale subscription
- one-time Capacity Pass
- sponsor purchase assigned to a project
- customer portal
- cancellation and grace period
- plan changes
- failed payment state
- webhook reconciliation
- admin repair tools

Store provider IDs and webhook deliveries in the `private` schema. Webhooks are signature-verified, idempotent, and reconciled against provider state.

## Entitlement engine

Pure deterministic domain function:

```ts
resolveEntitlements(subject, activeGrants, planDefinitions, now)
```

Returns feature/limit values and an explanation of which grants produced them.

Never trust a plan name from the client. Limits and prices are rows, not conditionals.

Grant sources: personal plan, project plan, Organization, Build Jam sponsor, promotional grant, Capacity Pass.

Invariants and default numbers: [entitlements](../product/entitlements.md).

## Quota enforcement

Meters (owned projects, external Active Builder projects, Active Build Slots, concurrent runs, repositories, attachments) are checked server-side and, for Build Slots, inside the same transaction as the state change.

Community membership is never blocked by Builder quota. Sponsored builder grants bypass the personal count for that project. Private invitations never require personal payment. Downgrade does not delete data; it blocks new over-quota actions and offers a resolution flow.

## Treasury

Not a bank account.

- Append-only ledger, integer micro-units, unit `BUILD_CREDIT`
- Derived balance
- No withdrawal endpoint
- Administrative adjustment requires reason + audit event
- Display: balance, sponsor allocations, capacity grants, bounty commitments, activity, expirations, spending categories, administrators

MVP spending: Project Boost/Scale, Capacity Passes, Build Jam temporary capacity. Future managed-compute credits render as unavailable unless feature-enabled.

Sponsorship language is non-equity.

## Mock mode

When `BILLING_MODE=mock`:

- checkout URLs resolve to a local confirmation page
- webhooks are signed with the local secret and posted to the same handler
- Capacity Pass assignment and grace/failed-payment states are injectable
- no Lemon Squeezy network calls

## Error and webhook endpoints

```text
POST /api/webhooks/lemonsqueezy
```

Idempotency keys required for billing webhooks and sponsorship purchase allocation.

See [ADR 0007](../adr/0007-entitlement-monetization.md) and [webhook reconciliation](../operations/webhook-reconciliation.md).
