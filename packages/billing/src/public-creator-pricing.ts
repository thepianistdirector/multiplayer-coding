export type PublicCreatorPlan = 'FREE' | 'CREATOR';

export type PublicCreatorPricingErrorCode = 'INVALID_INPUT' | 'ARITHMETIC_OVERFLOW';

export class PublicCreatorPricingError extends Error {
  readonly code: PublicCreatorPricingErrorCode;

  constructor(code: PublicCreatorPricingErrorCode, message: string) {
    super(message);
    this.name = 'PublicCreatorPricingError';
    this.code = code;
  }
}

export interface PublicCreatorPricingCatalog {
  currency: 'USD';
  billingInterval: 'MONTH';
  countBasis: 'CALLER_SUPPLIED_ACTIVE_PUBLISHED_CAMPAIGNS';
  plans: {
    FREE: {
      accountMonthlyUsdMinorUnits: 0;
      includedActivePublishedCampaigns: 1;
      additionalCampaignCapacityAvailable: false;
    };
    CREATOR: {
      accountMonthlyUsdMinorUnits: 2_500;
      includedActivePublishedCampaigns: 3;
      additionalActivePublishedCampaignMonthlyUsdMinorUnits: 1_000;
    };
  };
  chargeBasis: 'CREATOR_ACCOUNT_PUBLICATION_CAPACITY_ONLY';
  participantOrSeatFeesIncluded: false;
  inferenceIncluded: false;
  hostingCreditIncluded: false;
}

export interface PublicCreatorPublicationQuoteInput {
  currentPlan: PublicCreatorPlan;
  activePublishedCampaignCount: number;
  prospectivePublishingCount: number;
}

export interface PublicCreatorPricingLineItem {
  kind: 'ACCOUNT_MONTHLY' | 'ADDITIONAL_ACTIVE_PUBLISHED_CAMPAIGNS';
  quantity: number;
  unitAmountUsdMinorUnits: number;
  amountUsdMinorUnits: number;
}

export type PublicCreatorPublicationRequirement =
  | {
      kind: 'NONE';
    }
  | {
      kind: 'UPGRADE_TO_CREATOR_REQUIRED';
      fromPlan: 'FREE';
      toPlan: 'CREATOR';
    }
  | {
      kind: 'ADDITIONAL_CAMPAIGN_CAPACITY_REQUIRED';
      additionalActivePublishedCampaignCount: number;
    };

export interface PublicCreatorPublicationQuote {
  quoteOnly: true;
  currency: 'USD';
  billingInterval: 'MONTH';
  currentPlan: PublicCreatorPlan;
  pricedPlan: PublicCreatorPlan;
  activePublishedCampaignCount: number;
  prospectivePublishingCount: number;
  projectedActivePublishedCampaignCount: number;
  includedActivePublishedCampaignCount: number;
  additionalActivePublishedCampaignCount: number;
  lineItems: PublicCreatorPricingLineItem[];
  monthlyTotalUsdMinorUnits: number;
  requirement: PublicCreatorPublicationRequirement;
}

const FREE_INCLUDED_CAMPAIGNS = 1;
const CREATOR_INCLUDED_CAMPAIGNS = 3;
const CREATOR_ACCOUNT_MONTHLY_USD_MINOR_UNITS = 2_500;
const ADDITIONAL_CAMPAIGN_MONTHLY_USD_MINOR_UNITS = 1_000;

export function getPublicCreatorPricingCatalog(): PublicCreatorPricingCatalog {
  return {
    currency: 'USD',
    billingInterval: 'MONTH',
    countBasis: 'CALLER_SUPPLIED_ACTIVE_PUBLISHED_CAMPAIGNS',
    plans: {
      FREE: {
        accountMonthlyUsdMinorUnits: 0,
        includedActivePublishedCampaigns: FREE_INCLUDED_CAMPAIGNS,
        additionalCampaignCapacityAvailable: false,
      },
      CREATOR: {
        accountMonthlyUsdMinorUnits: CREATOR_ACCOUNT_MONTHLY_USD_MINOR_UNITS,
        includedActivePublishedCampaigns: CREATOR_INCLUDED_CAMPAIGNS,
        additionalActivePublishedCampaignMonthlyUsdMinorUnits:
          ADDITIONAL_CAMPAIGN_MONTHLY_USD_MINOR_UNITS,
      },
    },
    chargeBasis: 'CREATOR_ACCOUNT_PUBLICATION_CAPACITY_ONLY',
    participantOrSeatFeesIncluded: false,
    inferenceIncluded: false,
    hostingCreditIncluded: false,
  };
}

function assertCount(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new PublicCreatorPricingError(
      'INVALID_INPUT',
      `${name} must be a non-negative safe integer.`,
    );
  }
}

function addCounts(left: number, right: number): number {
  const total = left + right;
  if (!Number.isSafeInteger(total)) {
    throw new PublicCreatorPricingError(
      'ARITHMETIC_OVERFLOW',
      'The projected active published campaign count exceeds safe integer bounds.',
    );
  }
  return total;
}

function creatorLineItems(projectedCount: number): {
  additionalCount: number;
  lineItems: PublicCreatorPricingLineItem[];
  total: number;
} {
  const additionalCount = Math.max(0, projectedCount - CREATOR_INCLUDED_CAMPAIGNS);
  const additionalAmount = additionalCount * ADDITIONAL_CAMPAIGN_MONTHLY_USD_MINOR_UNITS;
  const total = CREATOR_ACCOUNT_MONTHLY_USD_MINOR_UNITS + additionalAmount;

  if (!Number.isSafeInteger(additionalAmount) || !Number.isSafeInteger(total)) {
    throw new PublicCreatorPricingError(
      'ARITHMETIC_OVERFLOW',
      'The monthly quote exceeds safe integer bounds.',
    );
  }

  const lineItems: PublicCreatorPricingLineItem[] = [
    {
      kind: 'ACCOUNT_MONTHLY',
      quantity: 1,
      unitAmountUsdMinorUnits: CREATOR_ACCOUNT_MONTHLY_USD_MINOR_UNITS,
      amountUsdMinorUnits: CREATOR_ACCOUNT_MONTHLY_USD_MINOR_UNITS,
    },
  ];

  if (additionalCount > 0) {
    lineItems.push({
      kind: 'ADDITIONAL_ACTIVE_PUBLISHED_CAMPAIGNS',
      quantity: additionalCount,
      unitAmountUsdMinorUnits: ADDITIONAL_CAMPAIGN_MONTHLY_USD_MINOR_UNITS,
      amountUsdMinorUnits: additionalAmount,
    });
  }

  return { additionalCount, lineItems, total };
}

export function quotePublicCreatorPublication(
  input: PublicCreatorPublicationQuoteInput,
): PublicCreatorPublicationQuote {
  if (input.currentPlan !== 'FREE' && input.currentPlan !== 'CREATOR') {
    throw new PublicCreatorPricingError(
      'INVALID_INPUT',
      'currentPlan must be FREE or CREATOR.',
    );
  }
  assertCount('activePublishedCampaignCount', input.activePublishedCampaignCount);
  assertCount('prospectivePublishingCount', input.prospectivePublishingCount);

  const projectedCount = addCounts(
    input.activePublishedCampaignCount,
    input.prospectivePublishingCount,
  );

  if (input.currentPlan === 'FREE' && projectedCount <= FREE_INCLUDED_CAMPAIGNS) {
    return {
      quoteOnly: true,
      currency: 'USD',
      billingInterval: 'MONTH',
      currentPlan: 'FREE',
      pricedPlan: 'FREE',
      activePublishedCampaignCount: input.activePublishedCampaignCount,
      prospectivePublishingCount: input.prospectivePublishingCount,
      projectedActivePublishedCampaignCount: projectedCount,
      includedActivePublishedCampaignCount: FREE_INCLUDED_CAMPAIGNS,
      additionalActivePublishedCampaignCount: 0,
      lineItems: [
        {
          kind: 'ACCOUNT_MONTHLY',
          quantity: 1,
          unitAmountUsdMinorUnits: 0,
          amountUsdMinorUnits: 0,
        },
      ],
      monthlyTotalUsdMinorUnits: 0,
      requirement: { kind: 'NONE' },
    };
  }

  const creatorQuote = creatorLineItems(projectedCount);

  if (input.currentPlan === 'FREE') {
    return {
      quoteOnly: true,
      currency: 'USD',
      billingInterval: 'MONTH',
      currentPlan: 'FREE',
      pricedPlan: 'CREATOR',
      activePublishedCampaignCount: input.activePublishedCampaignCount,
      prospectivePublishingCount: input.prospectivePublishingCount,
      projectedActivePublishedCampaignCount: projectedCount,
      includedActivePublishedCampaignCount: CREATOR_INCLUDED_CAMPAIGNS,
      additionalActivePublishedCampaignCount: creatorQuote.additionalCount,
      lineItems: creatorQuote.lineItems,
      monthlyTotalUsdMinorUnits: creatorQuote.total,
      requirement: {
        kind: 'UPGRADE_TO_CREATOR_REQUIRED',
        fromPlan: 'FREE',
        toPlan: 'CREATOR',
      },
    };
  }

  return {
    quoteOnly: true,
    currency: 'USD',
    billingInterval: 'MONTH',
    currentPlan: 'CREATOR',
    pricedPlan: 'CREATOR',
    activePublishedCampaignCount: input.activePublishedCampaignCount,
    prospectivePublishingCount: input.prospectivePublishingCount,
    projectedActivePublishedCampaignCount: projectedCount,
    includedActivePublishedCampaignCount: CREATOR_INCLUDED_CAMPAIGNS,
    additionalActivePublishedCampaignCount: creatorQuote.additionalCount,
    lineItems: creatorQuote.lineItems,
    monthlyTotalUsdMinorUnits: creatorQuote.total,
    requirement:
      creatorQuote.additionalCount === 0
        ? { kind: 'NONE' }
        : {
            kind: 'ADDITIONAL_CAMPAIGN_CAPACITY_REQUIRED',
            additionalActivePublishedCampaignCount: creatorQuote.additionalCount,
          },
  };
}
