# Auditor 12 — Billing / entitlements / Treasury

**Area:** Billing / entitlements / Treasury  
**Overall:** Core quota math is real; Phase 7 is not complete. Domain plan numbers match the spec tables. `resolveEffectiveEntitlements` is a pure function but is not the specified `resolveEntitlements`. Lemon Squeezy is a local HMAC + checkout-URL stub. Downgrade, archive, portal, grace, failed payment, reconcile, entitlement property tests, and Treasury admin-audit are missing. No forbidden money features are implemented.

## BILL-01

Specified: `resolveEntitlements(subject, activeGrants, planDefinitions, now)` — pure, deterministic, returns limits plus which grants produced them.

Code: `resolveEffectiveEntitlements(grants, now)` — no subject, no plan table, no per-key attribution. Pure and deterministic. Non-additive sources use `Math.max`; `capacity_pass` / `build_jam` / `promotional` add.

**BILL-01: PARTIAL.**

## Limit matrix (BILL-02)

Source: `packages/domain/src/plans.ts`. UI does not read this table.

| Limit | Spec | Code | Enforced? |
| --- | --- | --- | --- |
| Free owned active projects | 3 | 3 | Yes |
| Free external Active Builder | 3 | 3 | Yes (`grantBuilder`; invite bypass) |
| Free Personal Runners | 1 | 1 | **No** — `assertPersonalRunnerQuota` never called |
| Builder Plus $9 / 20 / 20 / 5 | match | match | Data; runners not enforced |
| Free Project slots / runs / repos | 5 / 2 / 3 | match | Slots yes; runs/repos no |
| Boost $15 / 20 slots / 20 sponsored | match | match | Slots + sponsored yes |
| Scale $39 / 100 slots / project_runner | match | match | Slots + runner flag yes. **Missing from pricing page** |
| Capacity Pass $10 / 30d / +10 | match | match | Yes when grant applied. **Missing from pricing page** |

**BILL-02: MOSTLY MATCH on the table; enforcement is slots + owned projects + unsponsored builders + Scale project-runner only.**

## Scenario D / PROJ-04 / PROJ-06 / SLOT-02

| Check | Result |
| --- | --- |
| Free max 3 owned; 4th blocked | PASS |
| Archived do not count | UNIMPLEMENTED — filter exists, no `archiveProject` |
| Social joins beyond 3 stay FREE | PASS |
| 4th unsponsored builder blocked | PASS with hole: `acceptInvite` as BUILDER skips quota |
| Sponsored 4th does not consume personal quota | PASS |
| Free 5 slots; 6th blocked | PASS |
| Capacity Pass +10 / 30d | PASS (single pass). Stacking untested |
| Sponsor *buys* a Capacity Pass | FAIL — test injects a grant |
| 4th project blocked with archive/upgrade UI | FAIL in UI — `resolution` array unused |

## BILL-03 downgrade — FAIL

`applyPlan` only appends grants. `subscription_cancelled` returns `[]`; existing grants stay forever. No expire/revoke, no grace, no resolution UI.

## BILL-04 / BILL-05

Entire package is one file (~90 lines). Interface is `BillingAdapter`, not `BillingProvider`.

| Required | Present? |
| --- | --- |
| Checkout | URL only → `/app/settings/billing?mockCheckout=`. Page ignores query |
| Capacity Pass via webhook | `order_created` → +10 / 30d |
| Portal / grace / failed payment / `subscription_updated` | No |
| HMAC verify | Yes |
| Idempotent delivery persist | No — replay re-stacks +10 |
| Reconcile | Docs only |
| Live LS HTTP/SDK | No |
| Spec path `/api/webhooks/lemonsqueezy` | Actual `/api/v1/billing/webhook` |

`BILLING_MODE` parsed; runtime always mock. **BILL-04 FAIL. BILL-05 PARTIAL.**

## Treasury TRES-01..03

Append-only in-memory ledger + SQL tables unused at runtime. Integer micro-units. No negative unless… always refuses negative. No withdrawal endpoint. UI is one line “Non-withdrawable.” Org treasury is a heading.

`creditTreasury` requires `reason` parameter. **`this.audit` is not called.** No admin-only gate, no `treasury.manage` check.

`assertNoWithdrawal` only matches exact strings `withdraw` / `cash_out` / `payout`.

**TRES-01 PARTIAL. TRES-02 PASS on language + no withdraw. TRES-03 FAIL.**

## Forbidden money features

None present: no equity, tokens, yield, tradable balances, cash withdrawal, securities marketplace.

## Property tests

No entitlement property tests. `properties.test.ts` covers pledge invalidation, tautological ledger sum, negative treasury, private search, terminal runs. Entitlement coverage is four example tests.

## Schema vs runtime

SQL has `entitlement_grants`, `credit_accounts`, `credit_ledger_entries`. Missing billing_accounts, customers, subscriptions, plans, passes, quota_usage, webhook deliveries, sponsorships.

## Web UI

| Surface | State |
| --- | --- |
| `/pricing` | Hard-coded 3 cards. Omits Scale + Pass |
| `/app/settings/billing` | Stub; ignores `mockCheckout` |
| Project/org billing | Stubs |
| `/admin/billing` | Heading |
| Project treasury | Balance + one sentence |
| Org treasury | Heading |
| Quota meters | None |

## Requirement scorecard

| ID | Verdict |
| --- | --- |
| BILL-01 | PARTIAL |
| BILL-02 | PARTIAL |
| BILL-03 | FAIL |
| BILL-04 | FAIL |
| BILL-05 | PARTIAL |
| TRES-01 | PARTIAL |
| TRES-02 | PASS (language) |
| TRES-03 | FAIL |
| PROJ-04 | PARTIAL |
| PROJ-06 | PARTIAL |
| SLOT-02 | PASS at server |

## Gaps for plan

1. Reshape to specified `resolveEntitlements` with per-key explanation.
2. Drive `/pricing` from plan rows; add Scale + Pass.
3. Implement archive + 4th-project resolution UI.
4. Implement downgrade: expire grants, do not delete data, grace/overage.
5. Close `acceptInvite` BUILDER quota hole.
6. Enforce runners/runs/repos/attachment meters + show them.
7. Capacity Pass stacking + clock-boundary tests.
8. Lemon Squeezy live + mock same state machine; honor `BILLING_MODE`; idempotent deliveries; mock checkout completion.
9. Webhook replay must be a no-op.
10. Treasury: audit + `treasury.manage` + tighten `assertNoWithdrawal`.
11. Sponsorship product (non-equity copy only).
12. Property tests for §39.6.
13. SQL billing/treasury/sponsorship tables.
14. Do not add withdraw/payout/equity/yield/tradable balances.
