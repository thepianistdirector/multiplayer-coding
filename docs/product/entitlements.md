<!-- generated-by: gsd-doc-writer -->
# Entitlements, Limits, and Pricing

All limits and prices are configurable data in `plans` / `plan_entitlements` / `entitlement_grants`. Do not hard-code plan names in UI conditionals. Clients never send a trusted plan name; the server resolves entitlements.

Provisional USD prices below are defaults for seed data and can change without a schema migration.

## Personal plans

### Free personal account

- Create up to **3** active owned projects
- Be an **Active Builder** in up to **3** external projects
- Follow and participate socially in public projects without a practical project-count limit
- Accept invitations to private projects without paying
- A paid project or Organization may sponsor the user's builder slot; sponsored participation does not consume the user's external-builder quota
- Archived projects do not consume ownership quota
- **1** registered Personal Runner

### Builder Plus — provisional USD 9/month

- Up to **20** active owned projects
- Active Builder in up to **20** external projects
- Up to **5** Personal Runners
- Extended personal execution history
- Advanced contribution analytics
- Custom profile sections

## Project plans

### Free Project

- Unlimited members under fair-use and anti-abuse rules
- Unlimited social channels under fair-use rules
- Unlimited backlog tasks, proposals, and polls
- **5** Active Build Slots
- **2** concurrent local runs
- Up to **3** connected repositories
- **2 GB** attachment quota
- **25 MB** maximum individual attachment
- **30-day** normalized run-event retention
- **7-day** raw log/artifact retention
- Public, unlisted, or private visibility is allowed

### Project Boost — provisional USD 15/month

- **20** Active Build Slots
- **5** concurrent local runs
- **10** connected repositories
- **10 GB** attachments
- **90-day** detailed run-event retention
- **30-day** raw artifact retention
- **20** sponsored external-builder slots
- Project analytics
- Custom project domain support can be feature-flagged

### Project Scale — provisional USD 39/month

- **100** Active Build Slots
- **20** concurrent local runs
- **50** connected repositories or fair-use unlimited after validation
- **50 GB** attachments
- **365-day** detailed run-event retention
- **90-day** raw artifact retention
- **100** sponsored external-builder slots
- Organization policy controls
- Project Runner registration
- Audit export
- Advanced role templates
- Priority Build Jam capacity

## Capacity Pass — provisional USD 10 for 30 days

- Adds **10** Active Build Slots to one project for 30 days
- Not a recurring subscription
- A member or sponsor may purchase it and assign it to the project

## Quota definitions

An **Active Build Slot** is a parallel workstream, not a count of atomic tasks. It includes a primary task or approved proposal, a repository and base revision, a branch/worktree, participating humans and agents, sub-tasks, checks and preview, and a PR or final artifact.

A Build Slot consumes quota only in `ACTIVE`, `PAUSED`, or `IN_REVIEW`. `QUEUED`, `BACKLOG` (tasks), `COMPLETED`, `CANCELLED`, and archived work do not consume active capacity. Constant: `QUOTA_CONSUMING_SLOT_STATES` in `packages/domain/src/types.ts`.

## Grant sources and precedence

Entitlement grants may originate from:

- a personal plan
- a project plan
- an Organization
- a Build Jam sponsor
- a promotional grant
- a Capacity Pass

Effective entitlements are computed by a pure function:

```ts
resolveEntitlements(subject, activeGrants, planDefinitions, now)
```

The function returns feature/limit values and an explanation of which grants produced them. Test stacking, expiry, downgrade, Capacity Pass overlap, sponsored builder slots, Build Jam grants, Organization coverage, archived projects, grace periods, and clock boundaries.

Invariants (property-tested):

- Community membership is not blocked by Builder quota
- Only active builder participation consumes personal external-builder entitlement
- A project-sponsored builder grant bypasses the personal count for that project
- An accepted private invitation never demands personal payment
- Plan downgrade does not delete data
- Archived projects do not consume owner quota
- Active capacity cannot exceed effective entitlement without an explicit grace/overage state

## Downgrade behavior

Do not lock users out of reading their data after a downgrade. Prevent new over-quota actions and provide a resolution flow (archive a project, wait for a slot to complete, apply a Capacity Pass, upgrade, or accept sponsorship).

## Treasury

The Project Treasury is not a bank account.

- Unit: `BUILD_CREDIT` in integer micro-units
- Append-only `credit_ledger_entries`; derived balance
- No negative balance unless an administrative adjustment explicitly allows it
- **No withdrawal endpoint**
- MVP spending: Project Boost/Scale, Capacity Passes, Build Jam temporary capacity; future managed-compute credits appear only if feature-enabled

Sponsorship may fund a Capacity Pass, project plan months, promotional Build Credits, or a Build Jam, with optional attribution. Do not call sponsorship an investment.

## Usage meters

Expose honest meters:

- owned active projects
- external Active Builder projects
- sponsored slots
- Active Build Slots
- concurrent local runs
- repositories
- attachment storage
- retention tier
- Build Jam temporary grants

Do not manufacture token usage for a ChatGPT-authenticated Codex run when the provider does not expose an authoritative amount. Show wall-clock duration, attempts, events, and provider-reported usage only when reliably available.

## Billing provider

Lemon Squeezy is the first `BillingProvider`. `BILLING_MODE=mock` must exercise subscriptions, Capacity Pass assignment, failed payment, cancellation/grace, and webhook reconciliation without paid credentials.

See [Billing architecture](../architecture/billing.md) and [ADR 0007](../adr/0007-entitlement-monetization.md).
