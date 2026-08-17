<!-- generated-by: gsd-doc-writer -->
# ADR 0007 — Entitlement Monetization, Not Seats

- **Status:** Accepted
- **Date:** 2026-08-16

## Context

Charging per seat would tax community growth and violate "joining is free." Selling raw inference would require custody of model credentials. Selling withdrawable credits would create an investment/money-transmitter product.

## Decision

Monetize **parallel capacity and advanced operation**:

- Free personal: 3 owned active projects, 3 external Active Builder projects, 1 Personal Runner
- Builder Plus (provisional $9/mo)
- Free / Boost ($15) / Scale ($39) project plans
- Capacity Pass ($10 / 30 days, +10 slots)
- Organizations may sponsor builder slots so invitees do not pay
- Project Treasury is a non-withdrawable `BUILD_CREDIT` ledger

Limits and prices live in `plans` / `plan_entitlements`. `resolveEntitlements` is a pure function. Lemon Squeezy is the first `BillingProvider`; `BILLING_MODE=mock` is required.

Never charge to follow, join, read, chat, vote, or accept an invitation. Downgrade does not delete data.

No equity, tokens, yield, tradable balances, or cash withdrawal.

## Consequences

- Quota meters and transactional Build Slot checks are product-critical.
- Sponsorship and Jam grants must stack correctly (property tests).
- Copy must never call sponsorship an investment.
- Seat-based UI (paywalls on members lists) is a bug.
