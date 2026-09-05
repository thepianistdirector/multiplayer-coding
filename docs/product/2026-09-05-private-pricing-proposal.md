# Private beta pricing proposal

**PAUSED by Lucas's later 2026-09-05 direction.** Preserve this hypothesis and its unintegrated preview candidate. Do not implement or market it. The current priority and creator pricing are in [Public crowdfunding direction](./2026-09-05-public-crowdfunding-direction.md).

Lucas proposed this model on 2026-09-05, requested a product/economic assessment, and then confirmed the hosted-budget and participation adjustments below. It supersedes the earlier $29-per-project/no-seat research alternatives. It is not a configured catalog or an approval to charge customers. Monthly billing for the $25 account was included in the confirmed native questions.

## Owner proposal

| Dimension | Proposed rule |
| --- | --- |
| Paid account | $25/month; create one private project and participate actively in unlimited other private projects. The unlimited participation adjustment is confirmed. |
| Passive sponsors | Invite any number of people to contribute inference to a private project. Sponsorship alone does not require paid active participation. |
| Active collaborators | Three free active invitations per owned private project. Beyond those, the collaborator buys a $25 account or the project pays $5/month for that collaborator. Active participation includes voting, reviewing agent work and working on tasks. |
| Inference coordination fee | $10 per $3,000 of API-equivalent inference value, including API- or subscription-supplied inference. A sponsor may prepay the fee on the full promised contribution; otherwise the maintainer pays only for the portion actually consumed. |
| Hosted execution | Two concurrent tasks plus $5/month of hosting credit; additional runtime is paid. This bounded budget replaces the initial unlimited 24/7 inclusion proposal. An extra concurrent slot is proposed at $10/month, separate from consumed runtime. Contributors may use their own devices. |
| Open source | Tanduna platform services remain free; contributors supply inference and runtime. This proposal does not silently add charges to public open-source participation. |

No separate fee per completed task was specified. Initial owned private-project allowance is one; additional owned-project pricing is not defined. The billing period, reusable collaborator-slot semantics, taxes, exact API-price snapshot/rounding, unused prepaid contribution policy, and hosting-credit rollover still need operational definitions before charging customers.

The owner's clarification deliberately chooses API-equivalent value for the coordination fee, including subscription-supplied work. This differs from the actual provider-charge estimate used to compare poll options. Neither field may silently substitute for the other. A promised contribution is not measured consumption. The sponsor-prepaid and maintainer-on-consumption paths must be mutually exclusive for the covered contribution amount, with explicit handling of increases or uncovered consumption.

## Assessment

The private collaboration offer is a plausible beta hypothesis. Assuming the owner plus three active collaborators are included, a four-person project costs $25/month; a ten-person project costs $55/month when the owner sponsors six additional collaborators. These are arithmetic examples, not validated willingness to pay or margins.

The proposed inference fee is 1/300 of the billing basis, approximately 0.333%. At $300 of eligible consumption it would accrue $1; at $3,000, $10; at $30,000, $100. Proportional accrual avoids a $10 price cliff and monthly aggregation avoids treating every contribution as a separate small checkout. A sponsor-paid fee must replace the corresponding project-paid fee, never duplicate it. These mechanics are recommendations pending the owner decision.

The economic concern is unbounded hosted runtime. Vercel's current `iad1` Sandbox rates are $0.128 per active vCPU-hour and $0.0212 per provisioned GB-hour. Default environments have two vCPUs and four GB. Two such environments running 730 hours consume about $123.81 of memory, or $161.18 including 10% active CPU utilization. This is usage before other costs; shared account credits do not recur per customer. Source accessed 2026-09-05: [Vercel Sandbox pricing](https://vercel.com/docs/sandbox/pricing).

That scenario does not prove a lower-cost runtime architecture is impossible. It does show that the proposed $25 base and $10 extra slot cannot promise unlimited default-size Vercel runtime at those rates. A concurrency allowance limits how many tasks run at once; a runtime budget limits how much hosting is included. A hosted worker's CPU, memory and duration must be defined before a slot has an interpretable cost.

## Confirmed choices and remaining recommendations

- Keep the $25/month account, one owned private project, three included active collaborators and $5 sponsored extra collaborators as the beta hypothesis.
- Confirmed: paying subscribers may actively participate in unlimited private projects.
- Confirmed: include two hosted concurrent slots plus $5/month hosting credit; charge additional runtime separately. Keep the proposed extra-slot price separate from consumed runtime.
- Confirmed valuation direction: the fee uses API-equivalent value, including subscription-supplied inference. A sponsor may prepay against the full pledged value; otherwise the maintainer is charged against actual consumption. A versioned rate source and attributable measured token categories are still required before calculation can be billed.
- Keep passive sponsorship easy and let sponsors cover the applicable coordination and hosting charges explicitly.
- Keep model inference, Tanduna platform fees and hosted runtime as distinct invoice/projection lines. Do not add an unspecified per-completed-task fee.

The three native questions are answered. Their decisions are recorded above. Remaining settlement, price-snapshot and unused-prepayment rules must be resolved before those billing paths become chargeable. No runtime has been provisioned and no provider configuration has changed.

## Roadmap consequences

T081 records the confirmed catalog hypothesis. T144 implements a pure local preview of that model. T146 separately defines the operational settlement terms before chargeable billing or provider catalog configuration. T082 and dependent billing/UI tasks must use this hybrid model rather than the earlier no-seat alternatives. Implementation needs distinct account/project allowances, included and sponsored active participation, sponsor/project fee allocation (T147), and hosted concurrency versus runtime-budget projections (T148). Actual usage and hosted execution remain dependent on the existing deferred runner/accounting work. The no-cyber instruction and external-action boundaries remain in force.
