# Provider charge estimate contract

**Status:** Accepted local estimate contract after independent Astra review and root scenario inspection. Domain, persistence and UI implementation remain pending in T049–T051. This document does not call a provider, establish a rate, or approve a customer price.

## Product meaning

`estimatedProviderCharge` is the proposal author's expected charge from the named AI provider, model, or provider service for implementing one poll option. It excludes Tanduna platform fees by definition.

It is:

- an optional, author-entered estimate attached to one proposal option;
- a range in one ISO 4217 currency, stored as integer minor units;
- supported by a named provider or service basis and source date;
- editable through the existing pre-vote proposal-analysis workflow; and
- frozen when voting opens, alongside token, developer-time, risk, and recommendation analysis.

It is not:

- measured usage or an invoice;
- a transfer, pledge, reservation, or balance of provider credits;
- a Tanduna price;
- an automatic conversion from estimated tokens; or
- a promise of completion, elapsed time, or execution.

Proposal options remain alternatives. Tanduna must not sum their estimates into a roadmap total or present an estimate as accepted spending unless a separate saved decision supports that claim.

## Proposed domain shape

```ts
/** Uppercase alphabetic code validated against a repository-owned ISO 4217 snapshot. */
export type IsoCurrencyCode = string;

export interface PollProviderChargeEstimate {
  currency: IsoCurrencyCode;
  minMinorUnits: number;
  maxMinorUnits: number;
  /** Null is allowed only for an explicit 0..0 estimate with no billable provider. */
  provider: string | null;
  /** Exact model, API, subscription, or provider service described by the author. */
  modelOrService: string;
  /** Human-readable calculation assumptions; Tanduna does not execute the calculation. */
  basis: string;
  /** Human-readable source locator: pricing page, quote, invoice, or local worksheet. */
  source: string;
  /** Calendar date for the source or author review, in canonical YYYY-MM-DD form. */
  sourceAsOfDate: string;
  /** Required literal; false is invalid because the product definition excludes this fee. */
  excludesTandunaFees: true;
  /** Other exclusions, always present; [] means no other exclusions were recorded. */
  exclusions: string[];
}

export interface PollOptionInput {
  // existing fields...
  estimatedProviderCharge?: PollProviderChargeEstimate | null;
}

export interface PollOptionAnalysisInput {
  // existing fields...
  estimatedProviderCharge: PollProviderChargeEstimate | null;
}
```

`estimatedProviderCharge` should also appear with the same shape in `ProposalOptionSummary`. The creation input remains backward-compatible through the optional property; normalization turns omission into `null`. The analysis-update input requires the property for every option, just as it requires the existing token and developer estimates.

## Normalization and validation

Apply these rules in the domain normalizer before either backend writes:

1. The entire estimate is either `null` or a complete object. Missing subfields never imply zero.
2. `currency` is an uppercase, alphabetic ISO 4217 code validated against a versioned repository-owned list. Regex validation alone is insufficient. Currency exponents are used only for formatting; amounts remain integers.
3. `minMinorUnits` and `maxMinorUnits` are non-negative safe integers and `minMinorUnits <= maxMinorUnits`.
4. `null` means **not estimated**. `{ minMinorUnits: 0, maxMinorUnits: 0, ... }` means the author explicitly estimated no provider charge. A `0..0` object still requires basis, source, source date, and exclusions.
5. `modelOrService`, `basis`, `source`, and `sourceAsOfDate` are trimmed, non-empty strings.
6. `provider` is trimmed and non-empty when present. It is required whenever `maxMinorUnits > 0`; it may be `null` only for a `0..0` estimate whose basis explains why no billable provider applies.
7. `sourceAsOfDate` is a real canonical calendar date (`YYYY-MM-DD`) no later than the server's save date. It records source freshness; it is not a generated timestamp.
8. `excludesTandunaFees` must be the literal `true`. `exclusions` is always an array; entries are trimmed, non-empty, and de-duplicated without changing their first-seen order.
9. All non-null provider-charge estimates within one proposal use the same currency. Tanduna does not convert currencies. Providers, models, and services may differ by option.
10. Validation is all-or-nothing across the saved option set. An invalid estimate rejects the complete creation or analysis update.

Do not add provider rates, token prices, exchange rates, or calculated charge fields to this contract. An author may describe an external calculation in `basis` and locate it with `source`, but Tanduna stores the entered range without recomputing it. Changing an existing token estimate must not change a provider-charge estimate, and changing a charge estimate must not change token or developer-time estimates.

## Authoring and freeze lifecycle

Use the existing proposal lifecycle rather than adding a permission or approval gate:

- At creation, an actor already allowed to call `createProposal` may supply the optional estimate for each structured option.
- While the proposal remains `DISCUSSION` and `voteOpenedAt` is null, the proposal author may edit analysis through the current author path and a project maintainer may edit through the existing `proposal.decide` path.
- `updateProposalAnalysis` continues to require every saved option in the same key order and the caller's `expectedRevision`. The charge estimate is written atomically with token estimates, developer estimates, risks, and the nullable advisory.
- A successful save increments `Proposal.revision`. A stale revision returns the existing conflict result and persists nothing.
- When voting opens, the charge estimate freezes under the same row lock and state check as the rest of the proposal analysis.
- The generated poll-analysis adapter does not populate, update, or infer this field. A generated token estimate is not a provider-charge estimate.

This is consistent with `docs/product/proposal-analysis-updates.md`: the proposal author retains the existing `proposal.create` capability path, while other authorized maintainers use `proposal.decide`. No new role or capability is needed.

## Persistence contract

Add nullable fields to the proposal-option record, with legacy rows left `null`:

```text
estimated_provider_charge_currency                 text
estimated_provider_charge_min_minor_units          bigint
estimated_provider_charge_max_minor_units          bigint
estimated_provider_charge_provider                 text
estimated_provider_charge_model_or_service         text
estimated_provider_charge_basis                    text
estimated_provider_charge_source                   text
estimated_provider_charge_source_as_of_date        date
estimated_provider_charge_excludes_tanduna_fees    boolean
estimated_provider_charge_exclusions               jsonb
```

The database consistency check should allow only these two states:

- all ten columns are null; or
- currency, both amounts, model or service, basis, source, source date, the exclusion flag, and the exclusions array are non-null; the currency has the normalized three-letter form; both amounts are within `0..9007199254740991`; max is at least min; `exclusions` is a JSON array; `excludes_tanduna_fees` is true; and `provider` is non-null unless both amounts are zero.

Domain normalization remains responsible for ISO membership, string/date rules, cross-option single-currency consistency, and exclusion normalization. The PostgreSQL transaction and file-backed mutation should map the normalized object identically. Serialization must preserve `0`, never coerce it to null through truthiness.

## Read and display semantics

- `null`: show **Provider charge not estimated**. Do not show `0`, a progress bar, or an empty currency value.
- Exact `0..0`: show **Estimated provider charge: $0.00** (or the appropriate currency format), followed by the zero-charge basis and source.
- Exact non-zero `min == max`: show one formatted amount.
- Range: show both formatted endpoints and the ISO code where the symbol could be ambiguous, for example **USD $12.50–$18.40**.
- Always show **Excludes Tanduna platform fees** and each additional exclusion near the estimate details.
- Show the provider, model or service, basis, source, and as-of date. A local worksheet is a valid source and must not be presented as provider-published pricing.
- Label the value as an estimate. Do not label it spent, funded, pledged, reserved, billed, saved, or measured.
- Compare poll alternatives side by side without adding their ranges together.

Use an ISO-aware currency formatter with the currency's normal exponent. Never divide every currency by 100: USD uses two minor digits, while other ISO currencies may use zero or three. Formatting must not mutate the stored integer values.

## Illustrative contract scenarios

These are local test fixtures for semantics. They are not provider quotes or rate claims.

### 1. Exact non-zero amount

```ts
const flatEstimate: PollProviderChargeEstimate = {
  currency: 'USD',
  minMinorUnits: 1_250,
  maxMinorUnits: 1_250,
  provider: 'Example AI Provider',
  modelOrService: 'Example coding-model API',
  basis: 'Author-entered exact scenario from the cited worksheet; Tanduna performed no token conversion.',
  source: 'Local worksheet cost-model-v3, Option A',
  sourceAsOfDate: '2026-09-04',
  excludesTandunaFees: true,
  exclusions: ['Taxes', 'Currency conversion', 'Hosted runtime'],
};
```

Expected read model: one amount, **USD $12.50**, estimated. Do not render it as `$12.50–$12.50`.

### 2. Ranged non-zero amount

```ts
const estimatedProviderCharge: PollProviderChargeEstimate = {
  currency: 'USD',
  minMinorUnits: 1_250,
  maxMinorUnits: 1_840,
  provider: 'Example AI Provider',
  modelOrService: 'Example coding-model API',
  basis:
    'Author-entered aggregate scenario based on the request mix in the cited worksheet; Tanduna performed no token conversion.',
  source: 'Local worksheet cost-model-v3, Option A',
  sourceAsOfDate: '2026-09-04',
  excludesTandunaFees: true,
  exclusions: ['Taxes', 'Currency conversion', 'Hosted runtime'],
};
```

Expected read model: USD $12.50–$18.40, estimated; local author source; Tanduna fees and the three listed items excluded.

### 3. Unknown charge

```ts
const estimatedProviderCharge = null;
```

Expected read model: **Provider charge not estimated**. No implicit currency, amount, rate, provider, or zero.

### 4. Explicit zero

```ts
const estimatedProviderCharge: PollProviderChargeEstimate = {
  currency: 'USD',
  minMinorUnits: 0,
  maxMinorUnits: 0,
  provider: null,
  modelOrService: 'Manual implementation only; no billable AI provider service',
  basis: 'The author expects this option to use developer time without an external AI charge.',
  source: 'Proposal author planning note, Option C',
  sourceAsOfDate: '2026-09-04',
  excludesTandunaFees: true,
  exclusions: ['Developer time'],
};
```

Expected read model: **Estimated provider charge: USD $0.00**, with its explicit basis. It remains distinct from unknown and from zero developer time.

### 5. Stale source remains explicit

```ts
const estimatedProviderCharge: PollProviderChargeEstimate = {
  currency: 'USD',
  minMinorUnits: 900,
  maxMinorUnits: 1_300,
  provider: 'Example AI Provider',
  modelOrService: 'Example coding-model API',
  basis: 'Author-entered range retained for comparison; Tanduna did not refresh its inputs.',
  source: 'Local worksheet cost-model-v1, Option B',
  sourceAsOfDate: '2025-01-15',
  excludesTandunaFees: true,
  exclusions: ['Taxes'],
};
```

Expected behavior when saved on 2026-09-05: accept the real past date and display **Source as of 2025-01-15**. Do not silently refresh, reject, convert, or relabel the estimate as current. This contract sets no arbitrary expiry threshold; readers judge freshness from the visible date and authors or maintainers may revise it before voting opens.

### 6. Two currencies in one proposal are rejected

```ts
const optionA = { estimatedProviderCharge: { ...flatEstimate, currency: 'USD' } };
const optionB = { estimatedProviderCharge: { ...flatEstimate, currency: 'EUR' } };
```

Expected behavior: reject the complete proposal creation or analysis update with a field-level same-currency error. Persist neither option change and perform no exchange-rate lookup or conversion. The author may enter both options in one chosen currency using an externally prepared worksheet and describe that aggregation in `basis` and `source`.

## Source integration pointers

| Source | Existing convention to extend |
| --- | --- |
| `packages/domain/src/governance.ts` | `PollTokenEstimate`, `PollDeveloperEstimate`, `PollOptionInput`, `PollOptionAnalysisInput`, normalization, safe-integer ranges, null-versus-zero behavior |
| `packages/server/src/models.ts` | File-backed `ProposalOption` storage fields and clone/default helpers |
| `packages/server/src/query-types.ts` | `ProposalOptionSummary` read contract |
| `packages/db/src/schema.ts` | Drizzle proposal-option columns |
| `packages/db/migrations/0029_structured_polls.sql` and `0030_poll_developer_estimates.sql` | Complete-null versus complete-range database constraints and legacy-null migration pattern |
| `packages/server/src/app.ts` | Creation and file-backed atomic analysis update |
| `packages/server/src/pg/governance.ts` | PostgreSQL mapping, creation, row-locked update, revision conflict, vote freeze, and scoped query mapping |
| `packages/server/src/contract.ts` | Existing `createProposal` and `updateProposalAnalysis` public methods; no new method required |
| `apps/web/lib/poll-form.ts` | Structured proposal creation parsing and field validation |
| `apps/web/lib/proposal-analysis-form.ts` | Complete-option analysis update parsing, draft retention, and explicit unknown/zero controls |
| `packages/server/src/poll-analysis.ts` | Generated analysis boundary; must continue to avoid token-to-money conversion and leave charge estimates author-entered |
| `docs/product/2026-09-04-capacity-direction.md` | Binding meaning: provider charges excluding Tanduna fees; author/maintainer pre-vote editing |
| `docs/product/proposal-analysis-updates.md` | Existing permissions, revision control, atomicity, and vote-open freeze |

## Focused engineering evidence expected later

The implementation should add focused domain, file-backed server, PostgreSQL, and web-form tests covering:

- unknown versus explicit zero through create, read, update, persistence round-trip, and reload;
- safe-integer range boundaries, max below min, incomplete objects, bogus ISO codes, flat provider/model/service fields, future-date rejection, stale-source display, and exclusions;
- same-currency enforcement across a proposal without conversion;
- author and existing maintainer edits before voting, stale revision rejection, and freeze after voting opens;
- atomic rejection with no partial option changes;
- query parity between file-backed and PostgreSQL implementations;
- currency formatting for two-, zero-, and three-minor-digit ISO currencies; and
- mutation evidence that token changes never calculate or overwrite charge values.

No materially unresolved product choice blocks this contract. A source date may be old but remains explicit; the contract introduces no arbitrary expiry policy. Tax, currency-conversion, developer-time, and runtime treatment are recorded per estimate through explicit exclusions. Any future measured provider cost should use a separate provenance-bearing field rather than changing this estimate's meaning.

