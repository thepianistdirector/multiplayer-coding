import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { DomainError, type EntitlementGrant, type PlanKey } from '@multiplayer/domain';
import { capacityPassExpiry, grantFromPlan, PLAN_DEFINITIONS } from '@multiplayer/domain';
import {
  createLemonSqueezyCheckout,
  assertCheckoutEnabled,
  type LemonSqueezyCheckoutConfiguration,
  type LiveCheckoutResult,
  type MockCheckoutInput,
  type MockCheckoutResult,
  type PrivateProjectCheckoutInput,
} from './checkout.js';

export {
  CheckoutError,
  type CheckoutErrorCode,
  type CheckoutFetch,
  type CheckoutFetchInit,
  type CheckoutFetchResponse,
  type LemonSqueezyCheckoutConfiguration,
  type LemonSqueezyProviderId,
  type LiveCheckoutResult,
  type MockCheckoutInput,
  type MockCheckoutResult,
  type PrivateProjectCheckoutInput,
  type PrivateProjectPlanKey,
  type ProviderCheckoutPreview,
} from './checkout.js';

export interface BillingEvent {
  id: string;
  deliveryId: string;
  type: 'subscription_created' | 'subscription_cancelled' | 'order_created';
  planKey: PlanKey;
  subjectType: 'user' | 'project' | 'organization';
  subjectId: string;
  variantId: string | null;
}

interface BillingAdapterBase {
  verifyWebhook(signature: string, rawBody: string): boolean;
  mapWebhook(rawBody: string): BillingEvent;
}

export interface MockBillingAdapter extends BillingAdapterBase {
  mode: 'mock';
  createCheckout(input: MockCheckoutInput): MockCheckoutResult;
}

export interface LiveBillingAdapter extends BillingAdapterBase {
  mode: 'live';
  createCheckout(input: PrivateProjectCheckoutInput): Promise<LiveCheckoutResult>;
}

export type BillingAdapter = MockBillingAdapter | LiveBillingAdapter;

export interface MockBillingAdapterOptions {
  mode?: 'mock';
  webhookSecret?: string;
}

export interface LiveBillingAdapterOptions {
  mode: 'live';
  webhookSecret?: string;
  checkout: LemonSqueezyCheckoutConfiguration;
}

export type BillingAdapterOptions = MockBillingAdapterOptions | LiveBillingAdapterOptions;

export function billingDeliveryId(rawBody: string): string {
  return createHash('sha256').update(rawBody).digest('hex');
}

export function billingGrantPrefix(subscriptionId: string): string {
  return `bill_${subscriptionId}_`;
}

export function createBillingAdapter(): MockBillingAdapter;
export function createBillingAdapter(options: MockBillingAdapterOptions): MockBillingAdapter;
export function createBillingAdapter(options: LiveBillingAdapterOptions): LiveBillingAdapter;
export function createBillingAdapter(options: BillingAdapterOptions = {}): BillingAdapter {
  const secret = options.webhookSecret;
  const base: BillingAdapterBase = {
    verifyWebhook(signature, rawBody) {
      if (!secret?.trim()) return false;
      const digest = createHmac('sha256', secret).update(rawBody).digest('hex');
      const left = Buffer.from(digest);
      const right = Buffer.from(signature);
      if (left.length !== right.length) return false;
      return timingSafeEqual(left, right);
    },
    mapWebhook(rawBody) {
      const parsed = webhookRecord(parseWebhookJson(rawBody), 'payload');
      const meta = webhookRecord(parsed.meta, 'meta');
      const customData = webhookRecord(meta.custom_data, 'meta.custom_data');
      const data = webhookRecord(parsed.data, 'data');
      const attributes = data.attributes === undefined
        ? {}
        : webhookRecord(data.attributes, 'data.attributes');
      const dataId = requiredWebhookString(data.id, 'data.id');
      const type = mapEventName(requiredWebhookString(meta.event_name, 'meta.event_name'));
      const planKey = planKeyFromWebhook(customData.plan_key);
      const subjectType = subjectTypeFromWebhook(customData.subject_type);
      const subjectId = requiredWebhookString(customData.subject_id, 'meta.custom_data.subject_id');
      const variantId = optionalWebhookIdentifier(attributes.variant_id, 'data.attributes.variant_id');
      return {
        id: dataId,
        deliveryId: billingDeliveryId(rawBody),
        type,
        planKey,
        subjectType,
        subjectId,
        variantId,
      };
    },
  };

  if (options.mode === 'live') {
    return {
      ...base,
      mode: 'live',
      createCheckout(input) {
        return createLemonSqueezyCheckout(options.checkout, input);
      },
    };
  }

  return {
    ...base,
    mode: 'mock',
    createCheckout(input) {
      assertCheckoutEnabled();
      const plan = PLAN_DEFINITIONS[input.planKey];
      return {
        url: `/app/settings/billing?mockCheckout=${input.planKey}&subject=${input.subjectId}`,
        planKey: input.planKey,
        priceUsdCents: plan.priceUsdCents,
      };
    },
  };
}

function invalidWebhook(message: string): never {
  throw new DomainError('INVALID_INPUT', `Billing webhook ${message}`);
}

function parseWebhookJson(rawBody: string): unknown {
  try {
    return JSON.parse(rawBody) as unknown;
  } catch {
    return invalidWebhook('is not valid JSON');
  }
}

function webhookRecord(value: unknown, name: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return invalidWebhook(`has invalid ${name}`);
  }
  return value as Record<string, unknown>;
}

function requiredWebhookString(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    return invalidWebhook(`is missing ${name}`);
  }
  return value.trim();
}

function optionalWebhookIdentifier(value: unknown, name: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return String(value);
  if (typeof value === 'string' && value.trim() !== '') return value.trim();
  return invalidWebhook(`has invalid ${name}`);
}

function planKeyFromWebhook(value: unknown): PlanKey {
  const key = requiredWebhookString(value, 'meta.custom_data.plan_key');
  if (!Object.hasOwn(PLAN_DEFINITIONS, key)) {
    return invalidWebhook('has invalid meta.custom_data.plan_key');
  }
  return key as PlanKey;
}

function subjectTypeFromWebhook(value: unknown): BillingEvent['subjectType'] {
  if (value === 'user' || value === 'project' || value === 'organization') return value;
  return invalidWebhook('has invalid meta.custom_data.subject_type');
}

function mapEventName(name: string): BillingEvent['type'] {
  if (
    name === 'subscription_created' ||
    name === 'subscription_cancelled' ||
    name === 'order_created'
  ) {
    return name;
  }
  return invalidWebhook('has unsupported meta.event_name');
}

export function entitlementsFromBillingEvent(event: BillingEvent, at: number): EntitlementGrant[] {
  if (event.type === 'subscription_cancelled') return [];
  if (event.planKey === 'personal_free' || event.planKey === 'project_free') return [];
  const source =
    event.planKey === 'capacity_pass'
      ? 'capacity_pass'
      : event.subjectType === 'user'
        ? 'personal_plan'
        : event.subjectType === 'organization'
          ? 'organization'
          : 'project_plan';
  return grantFromPlan({
    id: `${billingGrantPrefix(event.id)}${event.planKey}`,
    source,
    planKey: event.planKey,
    subjectType: event.subjectType,
    subjectId: event.subjectId,
    startsAt: at,
    expiresAt: event.planKey === 'capacity_pass' ? capacityPassExpiry(at) : null,
  }).map((grant) => ({ ...grant, id: `${billingGrantPrefix(event.id)}${grant.key}` }));
}

export function isBillingGrant(grant: EntitlementGrant): boolean {
  return grant.id.startsWith('bill_');
}

export function isGrantForSubscription(grant: EntitlementGrant, subscriptionId: string): boolean {
  return grant.id.startsWith(billingGrantPrefix(subscriptionId));
}

export function revokeBillingGrants(
  grants: readonly EntitlementGrant[],
  event: BillingEvent,
  at: number,
): EntitlementGrant[] {
  if (event.type !== 'subscription_cancelled') return [...grants];
  return grants.map((grant) => {
    if (!isGrantForSubscription(grant, event.id)) return grant;
    if (grant.subjectType !== event.subjectType || grant.subjectId !== event.subjectId) {
      return grant;
    }
    return { ...grant, expiresAt: at };
  });
}

export function applyBillingEvent(
  grants: readonly EntitlementGrant[],
  event: BillingEvent,
  at: number,
  seenDeliveryIds: ReadonlySet<string>,
): { grants: EntitlementGrant[]; duplicate: boolean } {
  if (seenDeliveryIds.has(event.deliveryId)) {
    return { grants: [...grants], duplicate: true };
  }
  if (event.type === 'subscription_cancelled') {
    return { grants: revokeBillingGrants(grants, event, at), duplicate: false };
  }
  return { grants: [...grants, ...entitlementsFromBillingEvent(event, at)], duplicate: false };
}
