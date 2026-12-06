# Public creator pricing preview

This module expresses the owner-confirmed public campaign publication catalog as pure, local quote arithmetic. It does not subscribe an account, reserve campaign capacity, charge money, call a provider, or change project state.

## Beta policy and after-beta catalog

The current deployment phase is `BETA`: default catalog and publication quotes allow unlimited projects, use `null` for included-count capacity, charge zero and require no upgrade. Input count validation still applies. The explicit `AFTER_BETA` quote/catalog option is a pure future-price preview; it does not change creation policy or authorize checkout.

The table below retains the existing **after-beta** arithmetic. Public projects created during beta retain their existing free-after-beta promise; private projects are free during beta without a new grandfathering promise. See the [owner beta decision](./2026-09-06-unlimited-beta.md).

All amounts are exact integer USD minor units per month.

| Plan or capacity | Active published campaign capacity | Monthly amount |
| --- | ---: | ---: |
| Free | 1 | $0 |
| Creator account | 3 included | $25 |
| Additional creator capacity | 1 beyond the included 3 | $10 each |

The $25 Creator account amount appears once in a quote. Four active published campaigns quote as $25 + $10 = $35 per month. Ten quote as $25 + 7 × $10 = $95 per month.

These are creator publication amounts. Participant and seat fees are outside this catalog and produce no line item. Inference and hosting credits are not included. The module does not carry over private-project collaborator, runtime, hosting, or inference pricing.

## Input and result contract

`quotePublicCreatorPublication` accepts:

- `phase`: optional `BETA` or `AFTER_BETA`, defaulting to the deployment phase;
- `currentPlan`: `FREE` or `CREATOR`;
- `activePublishedCampaignCount`: the caller's current count of active published campaigns;
- `prospectivePublishingCount`: the number of additional campaigns being considered for publication.

Both counts must be non-negative safe integers. Their sum and every cent amount must remain within JavaScript safe-integer bounds. Zero is valid. Negative, fractional, non-finite, unsafe, or overflowing values are rejected.

The result is explicitly `quoteOnly`. It reports the projected count, the plan used for pricing, exact monthly line items, and one publication requirement. During beta this is always `NONE`, with no line items and zero monthly total. In an explicit after-beta preview:

- `NONE` when current capacity covers the projected count;
- `UPGRADE_TO_CREATOR_REQUIRED` when a Free account would exceed one active published campaign;
- `ADDITIONAL_CAMPAIGN_CAPACITY_REQUIRED` when a Creator account would exceed its three included campaigns.

A Free account over its limit, including an account whose caller now identifies its current plan as Free after a downgrade, receives a Creator price preview and an explicit upgrade requirement. The function does not change `currentPlan`, archive any campaign, or decide how an over-limit account is resolved. A Creator quote above three includes a separate additional-capacity line item and requirement; it does not silently authorize or bill that capacity.

`getPublicCreatorPricingCatalog` returns the typed catalog and its charge boundary. Current beta checkout is blocked before provider dispatch, including direct configured live-adapter calls. A future quote cannot override that deployment policy. Ending beta requires a coordinated owner-approved deployment, database phase migration and copy update; no request parameter or actor-settable GUC controls creation policy.

## Publication-state integration still required

The input count is deliberately caller-supplied. The current generic `Project` `ACTIVE` state is not a campaign publication-state model and cannot distinguish published, draft, and archived campaigns for this limit. A future authoritative publication-state integration must define and persist those states, calculate the creator's active published count, and update it atomically with publication or archival actions.

The product decision says archiving frees a slot. This calculator reflects that decision only after the caller supplies a lower authoritative active-published count. It does not archive a campaign, infer draft/archive state, recycle a slot from today's project status, or resolve concurrent publication attempts.

## Source and limits

Source decision: [`docs/product/2026-09-05-public-crowdfunding-direction.md`](./2026-09-05-public-crowdfunding-direction.md), dated 2026-09-05.

This is local preview arithmetic. Catalog activation, persistence, publication-state accounting, checkout, payment-provider configuration, billing lifecycle behavior, and rendered product UI remain outside this module and are not proven by its tests.
