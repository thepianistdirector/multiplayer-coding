// Explicit future deployment fixture: beta blocking is covered separately.
import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  assertBuildSlotQuota,
  DomainError,
  grantFromPlan,
  resolveEffectiveEntitlements,
} from '@multiplayer/domain';
import {
  applyBillingEvent,
  billingDeliveryId,
  billingGrantPrefix,
  createBillingAdapter,
  entitlementsFromBillingEvent,
  revokeBillingGrants,
  type BillingEvent,
} from '../src/index.js';

function billingEvent(
  over: Partial<BillingEvent> & Pick<BillingEvent, 'id' | 'type'>,
): BillingEvent {
  return {
    deliveryId: over.deliveryId ?? `delivery_${over.id}_${over.type}`,
    planKey: 'project_boost',
    subjectType: 'project',
    subjectId: 'neon',
    variantId: 'var_boost',
    ...over,
  };
}

describe('Lemon Squeezy billing adapter', () => {
  it('verifies a fixture, rejects a forged signature, and applies Capacity Pass entitlements', () => {
    const adapter = createBillingAdapter({ webhookSecret: 'ls' });
    const body = JSON.stringify({
      meta: {
        event_name: 'order_created',
        custom_data: { plan_key: 'capacity_pass', subject_type: 'project', subject_id: 'neon' },
      },
      data: { id: 'ord_1', attributes: { variant_id: 'var_pass' } },
    });
    const sig = createHmac('sha256', 'ls').update(body).digest('hex');
    expect(adapter.verifyWebhook(sig, body)).toBe(true);
    expect(adapter.verifyWebhook('nope', body)).toBe(false);
    const event = adapter.mapWebhook(body);
    expect(event.planKey).toBe('capacity_pass');
    expect(event.subjectId).toBe('neon');
    expect(event.type).toBe('order_created');
    expect(event.id).toBe('ord_1');
    expect(event.deliveryId).toBe(billingDeliveryId(body));

    const now = 1_700_000_000_000;
    const base = grantFromPlan({
      id: 'pf',
      source: 'project_plan',
      planKey: 'project_free',
      subjectType: 'project',
      subjectId: 'neon',
      startsAt: 0,
      expiresAt: null,
    });
    const before = resolveEffectiveEntitlements(base, now);
    expect(before.numeric.active_build_slots).toBe(5);
    expect(() => assertBuildSlotQuota({ activeQuotaConsumingSlots: 5, effective: before })).toThrow(
      /Active Build Slot/,
    );

    const applied = [...base, ...entitlementsFromBillingEvent(event, now)];
    const after = resolveEffectiveEntitlements(applied, now);
    expect(after.numeric.active_build_slots).toBe(15);
    assertBuildSlotQuota({ activeQuotaConsumingSlots: 5, effective: after });

    const checkout = adapter.createCheckout({
      planKey: 'project_boost',
      subjectType: 'project',
      subjectId: 'neon',
    });
    expect(checkout.priceUsdCents).toBe(1500);
  });

  it('rejects a payload without data.id as INVALID_INPUT', () => {
    const adapter = createBillingAdapter({ webhookSecret: 'ls' });
    const body = JSON.stringify({
      meta: {
        event_name: 'subscription_created',
        custom_data: { plan_key: 'project_boost', subject_type: 'project', subject_id: 'neon' },
      },
      data: { attributes: { variant_id: 'var_boost' } },
    });
    expect(() => adapter.mapWebhook(body)).toThrow(DomainError);
    try {
      adapter.mapWebhook(body);
      throw new Error('expected INVALID_INPUT');
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe('INVALID_INPUT');
    }
  });

  it.each([
    ['malformed JSON', '{'],
    [
      'an unknown event',
      JSON.stringify({
        meta: {
          event_name: 'subscription_resumed',
          custom_data: { plan_key: 'project_boost', subject_type: 'project', subject_id: 'neon' },
        },
        data: { id: 'sub_1' },
      }),
    ],
    [
      'an unknown plan',
      JSON.stringify({
        meta: {
          event_name: 'subscription_created',
          custom_data: { plan_key: 'unlimited', subject_type: 'project', subject_id: 'neon' },
        },
        data: { id: 'sub_1' },
      }),
    ],
    [
      'an invalid subject type',
      JSON.stringify({
        meta: {
          event_name: 'subscription_created',
          custom_data: { plan_key: 'project_boost', subject_type: 'account', subject_id: 'neon' },
        },
        data: { id: 'sub_1' },
      }),
    ],
    [
      'an empty subject id',
      JSON.stringify({
        meta: {
          event_name: 'subscription_created',
          custom_data: { plan_key: 'project_boost', subject_type: 'project', subject_id: ' ' },
        },
        data: { id: 'sub_1' },
      }),
    ],
  ])('rejects %s instead of manufacturing entitlement authority', (_case, body) => {
    const adapter = createBillingAdapter({ webhookSecret: 'ls' });
    expect(() => adapter.mapWebhook(body)).toThrow(DomainError);
    try {
      adapter.mapWebhook(body);
      throw new Error('expected INVALID_INPUT');
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe('INVALID_INPUT');
    }
  });

  it('accepts a numeric provider variant id without weakening custom authority checks', () => {
    const adapter = createBillingAdapter({ webhookSecret: 'ls' });
    const body = JSON.stringify({
      meta: {
        event_name: 'subscription_created',
        custom_data: { plan_key: 'project_boost', subject_type: 'project', subject_id: 'neon' },
      },
      data: { id: 'sub_1', attributes: { variant_id: 12345 } },
    });
    expect(adapter.mapWebhook(body).variantId).toBe('12345');
  });

  it('replays of the same delivery do not stack another Capacity Pass', () => {
    const now = 1_700_000_000_000;
    const event = billingEvent({
      id: 'ord_1',
      deliveryId: 'del_ord_1',
      type: 'order_created',
      planKey: 'capacity_pass',
      variantId: 'var_pass',
    });
    const first = applyBillingEvent([], event, now, new Set());
    expect(first.duplicate).toBe(false);
    expect(first.grants.filter((grant) => grant.id.startsWith('bill_')).length).toBeGreaterThan(0);
    const replay = applyBillingEvent(first.grants, event, now, new Set([event.deliveryId]));
    expect(replay.duplicate).toBe(true);
    expect(replay.grants).toEqual(first.grants);
    const stacked = resolveEffectiveEntitlements(replay.grants, now);
    const once = resolveEffectiveEntitlements(first.grants, now);
    expect(stacked.numeric.active_build_slots).toBe(once.numeric.active_build_slots);
  });

  it('subscription_cancelled expires only that subscription bill_* grants', () => {
    const now = 1_700_000_000_000;
    const base = grantFromPlan({
      id: 'pf',
      source: 'project_plan',
      planKey: 'project_free',
      subjectType: 'project',
      subjectId: 'neon',
      startsAt: 0,
      expiresAt: null,
    });
    const created = billingEvent({
      id: 'sub_1',
      deliveryId: 'del_sub_1_created',
      type: 'subscription_created',
    });
    const pass = billingEvent({
      id: 'ord_1',
      deliveryId: 'del_ord_1',
      type: 'order_created',
      planKey: 'capacity_pass',
      variantId: 'var_pass',
    });
    const withSub = [
      ...base,
      ...entitlementsFromBillingEvent(created, now),
      ...entitlementsFromBillingEvent(pass, now),
    ];
    expect(resolveEffectiveEntitlements(withSub, now).numeric.active_build_slots).toBe(30);

    const cancel = billingEvent({
      id: 'sub_1',
      deliveryId: 'del_sub_1_cancelled',
      type: 'subscription_cancelled',
    });
    const after = revokeBillingGrants(withSub, cancel, now);
    expect(after.length).toBe(withSub.length);
    expect(
      after
        .filter((grant) => grant.id.startsWith(billingGrantPrefix('sub_1')))
        .every((grant) => grant.expiresAt === now),
    ).toBe(true);
    expect(
      after
        .filter((grant) => grant.id.startsWith(billingGrantPrefix('ord_1')))
        .every((grant) => grant.expiresAt !== now),
    ).toBe(true);
    expect(resolveEffectiveEntitlements(after, now).numeric.active_build_slots).toBe(15);
  });

  it('created then cancelled with the same data.id is not a duplicate and expires that sub', () => {
    const now = 1_700_000_000_000;
    const created = billingEvent({
      id: 'sub_shared',
      deliveryId: 'del_created',
      type: 'subscription_created',
    });
    const cancelled = billingEvent({
      id: 'sub_shared',
      deliveryId: 'del_cancelled',
      type: 'subscription_cancelled',
    });
    const first = applyBillingEvent([], created, now, new Set());
    expect(first.duplicate).toBe(false);
    expect(
      first.grants.some((grant) => grant.id.startsWith(billingGrantPrefix('sub_shared'))),
    ).toBe(true);
    const second = applyBillingEvent(first.grants, cancelled, now, new Set([created.deliveryId]));
    expect(second.duplicate).toBe(false);
    expect(
      second.grants
        .filter((grant) => grant.id.startsWith(billingGrantPrefix('sub_shared')))
        .every((grant) => grant.expiresAt === now),
    ).toBe(true);
    expect(resolveEffectiveEntitlements(second.grants, now).numeric.active_build_slots ?? 0).toBe(
      0,
    );
  });
});

vi.mock('@multiplayer/domain', async (original) => ({
  ...(await original<typeof import('@multiplayer/domain')>()),
  getProjectPricingPhase: () => 'AFTER_BETA',
}));
