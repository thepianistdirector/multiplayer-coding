import { describe, expect, it, vi } from 'vitest';
import { createBillingAdapter } from '../src/index.js';
import { createLemonSqueezyCheckout } from '../src/checkout.js';
import {
  getPublicCreatorPricingCatalog,
  quotePublicCreatorPublication,
} from '../src/public-creator-pricing.js';

describe('deployment beta project pricing', () => {
  it('quotes unlimited zero-cost publication for either account plan, retaining count validation', () => {
    for (const currentPlan of ['FREE', 'CREATOR'] as const) {
      expect(
        quotePublicCreatorPublication({
          currentPlan,
          activePublishedCampaignCount: 10000,
          prospectivePublishingCount: 10000,
        }),
      ).toMatchObject({
        monthlyTotalUsdMinorUnits: 0,
        includedActivePublishedCampaignCount: null,
        lineItems: [],
        requirement: { kind: 'NONE' },
      });
    }
    const catalog = getPublicCreatorPricingCatalog();
    expect(catalog.plans.FREE.includedActivePublishedCampaigns).toBeNull();
    expect(catalog.plans.CREATOR).toEqual({
      accountMonthlyUsdMinorUnits: 0,
      includedActivePublishedCampaigns: null,
      additionalActivePublishedCampaignMonthlyUsdMinorUnits: 0,
    });
    expect(() =>
      quotePublicCreatorPublication({
        currentPlan: 'FREE',
        activePublishedCampaignCount: -1,
        prospectivePublishingCount: 0,
      }),
    ).toThrow();
    expect(() =>
      quotePublicCreatorPublication({
        currentPlan: 'FREE',
        activePublishedCampaignCount: Number.MAX_SAFE_INTEGER,
        prospectivePublishingCount: 1,
      }),
    ).toThrow();
  });
  it('blocks direct and adapter checkout before any configured provider request; future quotes confer no authority', async () => {
    const fetch = vi.fn(async () => {
      throw new Error('Provider must never be called');
    });
    const checkout = {
      storeId: 42,
      apiKey: 'synthetic-unusable',
      variantIds: { project_boost: 12 },
      returnUrl: 'https://local.invalid/return',
      testMode: true,
      fetch,
    };
    const input = {
      planKey: 'project_boost' as const,
      subjectType: 'project' as const,
      subjectId: 'private-fixture',
      visibility: 'PRIVATE' as const,
    };
    expect(
      quotePublicCreatorPublication({
        phase: 'AFTER_BETA',
        currentPlan: 'FREE',
        activePublishedCampaignCount: 10,
        prospectivePublishingCount: 1,
      }).monthlyTotalUsdMinorUnits,
    ).toBeGreaterThan(0);
    await expect(createLemonSqueezyCheckout(checkout, input)).rejects.toMatchObject({
      code: 'BETA_CHECKOUT_DISABLED',
      retryable: false,
    });
    await expect(
      createBillingAdapter({ mode: 'live', checkout }).createCheckout(input),
    ).rejects.toMatchObject({ code: 'BETA_CHECKOUT_DISABLED' });
    await expect(createLemonSqueezyCheckout(undefined, input)).rejects.toMatchObject({
      code: 'BETA_CHECKOUT_DISABLED',
    });
    expect(() => createBillingAdapter().createCheckout(input)).toThrow(/free during beta/);
    expect(fetch).not.toHaveBeenCalled();
  });
});
