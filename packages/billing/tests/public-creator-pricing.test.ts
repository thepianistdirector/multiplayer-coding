import { describe, expect, it } from 'vitest';
import {
  PublicCreatorPricingError,
  getPublicCreatorPricingCatalog,
  quotePublicCreatorPublication as quote,
} from '../src/public-creator-pricing.js';

describe('public creator pricing catalog', () => {
  it('describes creator-account publication capacity without participant or inference fees', () => {
    expect(getPublicCreatorPricingCatalog('AFTER_BETA')).toEqual({
      currency: 'USD',
      billingInterval: 'MONTH',
      countBasis: 'CALLER_SUPPLIED_ACTIVE_PUBLISHED_CAMPAIGNS',
      plans: {
        FREE: {
          accountMonthlyUsdMinorUnits: 0,
          includedActivePublishedCampaigns: 1,
          additionalCampaignCapacityAvailable: false,
        },
        CREATOR: {
          accountMonthlyUsdMinorUnits: 2_500,
          includedActivePublishedCampaigns: 3,
          additionalActivePublishedCampaignMonthlyUsdMinorUnits: 1_000,
        },
      },
      chargeBasis: 'CREATOR_ACCOUNT_PUBLICATION_CAPACITY_ONLY',
      participantOrSeatFeesIncluded: false,
      inferenceIncluded: false,
      hostingCreditIncluded: false,
    });
  });
});

describe('public creator publication quote', () => {
  it('keeps zero or one active published campaign within the free plan', () => {
    for (const prospectivePublishingCount of [0, 1]) {
      expect(
        quotePublicCreatorPublication({
          currentPlan: 'FREE',
          activePublishedCampaignCount: 0,
          prospectivePublishingCount,
        }),
      ).toMatchObject({
        pricedPlan: 'FREE',
        projectedActivePublishedCampaignCount: prospectivePublishingCount,
        monthlyTotalUsdMinorUnits: 0,
        requirement: { kind: 'NONE' },
      });
    }
  });

  it('quotes an explicit creator upgrade before a second free-plan publication', () => {
    const quote = quotePublicCreatorPublication({
      currentPlan: 'FREE',
      activePublishedCampaignCount: 1,
      prospectivePublishingCount: 1,
    });

    expect(quote).toMatchObject({
      quoteOnly: true,
      currentPlan: 'FREE',
      pricedPlan: 'CREATOR',
      projectedActivePublishedCampaignCount: 2,
      additionalActivePublishedCampaignCount: 0,
      monthlyTotalUsdMinorUnits: 2_500,
      requirement: {
        kind: 'UPGRADE_TO_CREATOR_REQUIRED',
        fromPlan: 'FREE',
        toPlan: 'CREATOR',
      },
    });
    expect(quote.lineItems).toEqual([
      {
        kind: 'ACCOUNT_MONTHLY',
        quantity: 1,
        unitAmountUsdMinorUnits: 2_500,
        amountUsdMinorUnits: 2_500,
      },
    ]);
  });

  it('quotes the creator account once for up to three active published campaigns', () => {
    const quote = quotePublicCreatorPublication({
      currentPlan: 'CREATOR',
      activePublishedCampaignCount: 2,
      prospectivePublishingCount: 1,
    });

    expect(quote).toMatchObject({
      projectedActivePublishedCampaignCount: 3,
      includedActivePublishedCampaignCount: 3,
      additionalActivePublishedCampaignCount: 0,
      monthlyTotalUsdMinorUnits: 2_500,
      requirement: { kind: 'NONE' },
    });
    expect(quote.lineItems).toHaveLength(1);
    expect(quote.lineItems[0]).toMatchObject({ kind: 'ACCOUNT_MONTHLY', quantity: 1 });
  });

  it.each([
    [4, 3_500, 1, 1_000],
    [10, 9_500, 7, 7_000],
  ] as const)(
    'quotes %i active published campaigns as an account line plus exact extra capacity',
    (projectedCount, expectedTotal, expectedExtraCount, expectedExtraAmount) => {
      const quote = quotePublicCreatorPublication({
        currentPlan: 'CREATOR',
        activePublishedCampaignCount: 0,
        prospectivePublishingCount: projectedCount,
      });

      expect(quote).toMatchObject({
        monthlyTotalUsdMinorUnits: expectedTotal,
        additionalActivePublishedCampaignCount: expectedExtraCount,
        requirement: {
          kind: 'ADDITIONAL_CAMPAIGN_CAPACITY_REQUIRED',
          additionalActivePublishedCampaignCount: expectedExtraCount,
        },
      });
      expect(quote.lineItems).toEqual([
        {
          kind: 'ACCOUNT_MONTHLY',
          quantity: 1,
          unitAmountUsdMinorUnits: 2_500,
          amountUsdMinorUnits: 2_500,
        },
        {
          kind: 'ADDITIONAL_ACTIVE_PUBLISHED_CAMPAIGNS',
          quantity: expectedExtraCount,
          unitAmountUsdMinorUnits: 1_000,
          amountUsdMinorUnits: expectedExtraAmount,
        },
      ]);
    },
  );

  it('quotes a downgraded or otherwise over-limit free account without changing its plan', () => {
    expect(
      quotePublicCreatorPublication({
        currentPlan: 'FREE',
        activePublishedCampaignCount: 4,
        prospectivePublishingCount: 0,
      }),
    ).toMatchObject({
      currentPlan: 'FREE',
      pricedPlan: 'CREATOR',
      projectedActivePublishedCampaignCount: 4,
      monthlyTotalUsdMinorUnits: 3_500,
      requirement: { kind: 'UPGRADE_TO_CREATOR_REQUIRED' },
    });
  });

  it('does not add collaborator, seat, inference, or hosting-credit amounts to quotes', () => {
    const quote = quotePublicCreatorPublication({
      currentPlan: 'CREATOR',
      activePublishedCampaignCount: 3,
      prospectivePublishingCount: 1,
    });

    expect(quote.monthlyTotalUsdMinorUnits).toBe(3_500);
    expect(quote.lineItems.map((item) => item.kind)).toEqual([
      'ACCOUNT_MONTHLY',
      'ADDITIONAL_ACTIVE_PUBLISHED_CAMPAIGNS',
    ]);
    expect(quote).not.toHaveProperty('inferenceFeeUsdMinorUnits');
    expect(quote).not.toHaveProperty('collaboratorCount');
    expect(quote).not.toHaveProperty('participantMonthlyUsdMinorUnits');
  });

  it.each([
    ['negative', -1, 0],
    ['fractional', 0.5, 0],
    ['unsafe', Number.MAX_SAFE_INTEGER + 1, 0],
  ] as const)('rejects a %s active published campaign count', (_label, active, prospective) => {
    expect(() =>
      quotePublicCreatorPublication({
        currentPlan: 'FREE',
        activePublishedCampaignCount: active,
        prospectivePublishingCount: prospective,
      }),
    ).toThrowError(PublicCreatorPricingError);
  });

  it.each([-1, 0.25, Number.POSITIVE_INFINITY])(
    'rejects invalid prospective publishing count %s',
    (prospectivePublishingCount) => {
      expect(() =>
        quotePublicCreatorPublication({
          currentPlan: 'CREATOR',
          activePublishedCampaignCount: 0,
          prospectivePublishingCount,
        }),
      ).toThrowError(PublicCreatorPricingError);
    },
  );

  it('rejects a safe count sum that would overflow the exact monthly cent total', () => {
    expect(() =>
      quotePublicCreatorPublication({
        currentPlan: 'CREATOR',
        activePublishedCampaignCount: Number.MAX_SAFE_INTEGER,
        prospectivePublishingCount: 0,
      }),
    ).toThrowError(expect.objectContaining({ code: 'ARITHMETIC_OVERFLOW' }));
  });
});

function quotePublicCreatorPublication(input: Parameters<typeof quote>[0]) {
  return quote({ ...input, phase: 'AFTER_BETA' });
}
