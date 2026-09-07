import { getProjectPricingPhase, type PlanKey, type ProjectVisibility } from '@multiplayer/domain';

const LEMON_SQUEEZY_CHECKOUTS_URL = 'https://api.lemonsqueezy.com/v1/checkouts';
const DEFAULT_TIMEOUT_MS = 10_000;

export type PrivateProjectPlanKey = Extract<PlanKey, 'project_boost' | 'project_scale'>;
export type LemonSqueezyProviderId = string | number;

export interface MockCheckoutInput {
  planKey: PlanKey;
  subjectType: 'user' | 'project' | 'organization';
  subjectId: string;
  visibility?: ProjectVisibility;
}

export interface PrivateProjectCheckoutInput {
  planKey: PrivateProjectPlanKey;
  subjectType: 'project';
  subjectId: string;
  visibility: ProjectVisibility;
}

export interface MockCheckoutResult {
  url: string;
  planKey: PlanKey;
  priceUsdCents: number;
}

export interface ProviderCheckoutPreview {
  totalUsdCents: number;
  currency: 'USD';
}

export interface LiveCheckoutResult {
  url: string;
  planKey: PrivateProjectPlanKey;
  preview?: ProviderCheckoutPreview;
}

export interface CheckoutFetchResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export interface CheckoutFetchInit {
  method: 'POST';
  headers: Record<string, string>;
  body: string;
  signal: AbortSignal;
}

export type CheckoutFetch = (
  url: string,
  init: CheckoutFetchInit,
) => Promise<CheckoutFetchResponse>;

export interface LemonSqueezyCheckoutConfiguration {
  storeId: LemonSqueezyProviderId;
  apiKey: string;
  variantIds: Partial<Record<PrivateProjectPlanKey, LemonSqueezyProviderId>>;
  returnUrl: string;
  testMode: boolean;
  fetch?: CheckoutFetch;
  timeoutMs?: number;
}

export type CheckoutErrorCode =
  | 'BETA_CHECKOUT_DISABLED'
  | 'INVALID_SCOPE'
  | 'INVALID_INPUT'
  | 'MISSING_CONFIGURATION'
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'PROVIDER_ERROR'
  | 'INVALID_RESPONSE';

export class CheckoutError extends Error {
  readonly code: CheckoutErrorCode;
  readonly retryable: boolean;
  readonly providerStatus?: number;

  constructor(
    code: CheckoutErrorCode,
    message: string,
    options: { retryable?: boolean; providerStatus?: number; cause?: unknown } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'CheckoutError';
    this.code = code;
    this.retryable = options.retryable ?? false;
    if (options.providerStatus !== undefined) {
      this.providerStatus = options.providerStatus;
    }
  }
}

export async function createLemonSqueezyCheckout(
  configuration: LemonSqueezyCheckoutConfiguration | undefined,
  input: PrivateProjectCheckoutInput,
): Promise<LiveCheckoutResult> {
  assertCheckoutEnabled();
  assertPrivateProjectCheckout(input);
  const resolved = resolveConfiguration(configuration, input.planKey);

  const requestBody = {
    data: {
      type: 'checkouts',
      attributes: {
        checkout_data: {
          custom: {
            plan_key: input.planKey,
            subject_type: input.subjectType,
            subject_id: input.subjectId,
          },
        },
        product_options: {
          redirect_url: resolved.returnUrl,
          enabled_variants: [resolved.enabledVariantId],
        },
        preview: true,
        test_mode: resolved.testMode,
      },
      relationships: {
        store: { data: { type: 'stores', id: resolved.storeId } },
        variant: { data: { type: 'variants', id: resolved.variantId } },
      },
    },
  };

  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, resolved.timeoutMs);

  let response: CheckoutFetchResponse;
  try {
    response = await resolved.fetchCheckout(LEMON_SQUEEZY_CHECKOUTS_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.api+json',
        'Content-Type': 'application/vnd.api+json',
        Authorization: `Bearer ${resolved.apiKey}`,
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timeout);
    if (timedOut || isAbortError(error)) {
      throw new CheckoutError('TIMEOUT', 'Lemon Squeezy checkout request timed out', {
        retryable: true,
        cause: error,
      });
    }
    throw new CheckoutError('NETWORK_ERROR', 'Lemon Squeezy checkout request failed', {
      retryable: true,
      cause: error,
    });
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch (error) {
    if (timedOut || isAbortError(error)) {
      throw new CheckoutError('TIMEOUT', 'Lemon Squeezy checkout request timed out', {
        retryable: true,
        cause: error,
      });
    }
    if (!response.ok) {
      throw new CheckoutError('PROVIDER_ERROR', 'Lemon Squeezy rejected the checkout request', {
        providerStatus: response.status,
        retryable: isRetryableProviderStatus(response.status),
        cause: error,
      });
    }
    throw new CheckoutError('INVALID_RESPONSE', 'Lemon Squeezy returned malformed JSON', {
      cause: error,
    });
  } finally {
    clearTimeout(timeout);
  }

  if (timedOut) {
    throw new CheckoutError('TIMEOUT', 'Lemon Squeezy checkout request timed out', {
      retryable: true,
    });
  }

  if (!response.ok) {
    throw new CheckoutError('PROVIDER_ERROR', providerErrorMessage(payload), {
      providerStatus: response.status,
      retryable: isRetryableProviderStatus(response.status),
    });
  }

  return parseCheckoutResponse(payload, input.planKey);
}

function assertPrivateProjectCheckout(input: PrivateProjectCheckoutInput): void {
  if (input.subjectType !== 'project' || input.visibility !== 'PRIVATE') {
    throw new CheckoutError(
      'INVALID_SCOPE',
      'Live checkout is available only for explicitly private projects',
    );
  }
  if (input.planKey !== 'project_boost' && input.planKey !== 'project_scale') {
    throw new CheckoutError(
      'INVALID_SCOPE',
      'This plan is not available for private project checkout',
    );
  }
  if (typeof input.subjectId !== 'string' || !input.subjectId.trim()) {
    throw new CheckoutError('INVALID_INPUT', 'Private project checkout requires a project ID');
  }
}

interface ResolvedCheckoutConfiguration {
  storeId: string;
  apiKey: string;
  variantId: string;
  enabledVariantId: number;
  returnUrl: string;
  testMode: boolean;
  fetchCheckout: CheckoutFetch;
  timeoutMs: number;
}

function resolveConfiguration(
  configuration: LemonSqueezyCheckoutConfiguration | undefined,
  planKey: PrivateProjectPlanKey,
): ResolvedCheckoutConfiguration {
  if (!isRecord(configuration)) {
    throw missingConfiguration('Lemon Squeezy checkout configuration is required');
  }

  const storeId = normalizeProviderId(configuration.storeId);
  const apiKey = normalizeRequiredString(configuration.apiKey);
  const returnUrl = normalizeAbsoluteHttpUrl(configuration.returnUrl);
  if (!storeId || !apiKey || !returnUrl) {
    throw missingConfiguration('Lemon Squeezy store, API key, and return URL are required');
  }
  if (typeof configuration.testMode !== 'boolean') {
    throw missingConfiguration('Lemon Squeezy test mode must be explicitly configured');
  }
  if (!isRecord(configuration.variantIds)) {
    throw missingConfiguration('Lemon Squeezy variant mappings are required');
  }

  const variant = normalizeVariantId(configuration.variantIds[planKey]);
  if (!variant) {
    throw missingConfiguration(`Lemon Squeezy checkout is not configured for ${planKey}`);
  }

  const configuredFetch = configuration.fetch;
  if (configuredFetch !== undefined && typeof configuredFetch !== 'function') {
    throw missingConfiguration('Checkout fetch implementation must be a function');
  }
  const fetchCheckout =
    (configuredFetch as CheckoutFetch | undefined) ??
    (globalThis.fetch as CheckoutFetch | undefined);
  if (!fetchCheckout) {
    throw missingConfiguration('A checkout fetch implementation is required');
  }

  const timeoutMs = configuration.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    throw missingConfiguration('Checkout timeout must be a positive integer');
  }

  return {
    storeId,
    apiKey,
    variantId: variant.relationshipId,
    enabledVariantId: variant.enabledId,
    returnUrl,
    testMode: configuration.testMode,
    fetchCheckout,
    timeoutMs,
  };
}

function missingConfiguration(message: string): CheckoutError {
  return new CheckoutError('MISSING_CONFIGURATION', message);
}

function normalizeProviderId(value: unknown): string | null {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? String(value) : null;
  }
  if (typeof value === 'string' && value.trim()) return value.trim();
  return null;
}

function normalizeVariantId(value: unknown): { relationshipId: string; enabledId: number } | null {
  const numeric =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\d+$/.test(value.trim())
        ? Number(value.trim())
        : Number.NaN;
  if (!Number.isSafeInteger(numeric) || numeric <= 0) return null;
  return { relationshipId: String(numeric), enabledId: numeric };
}

function normalizeRequiredString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function normalizeAbsoluteHttpUrl(value: unknown): string | null {
  const normalized = normalizeRequiredString(value);
  if (!normalized) return null;
  try {
    const url = new URL(normalized);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function isRetryableProviderStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

function providerErrorMessage(payload: unknown): string {
  if (!isRecord(payload) || !Array.isArray(payload.errors)) {
    return 'Lemon Squeezy rejected the checkout request';
  }
  const error = payload.errors.find(
    (candidate) => isRecord(candidate) && typeof candidate.detail === 'string',
  );
  return isRecord(error) && typeof error.detail === 'string'
    ? error.detail
    : 'Lemon Squeezy rejected the checkout request';
}

function parseCheckoutResponse(
  payload: unknown,
  planKey: PrivateProjectPlanKey,
): LiveCheckoutResult {
  if (!isRecord(payload) || !isRecord(payload.data) || payload.data.type !== 'checkouts') {
    throw new CheckoutError(
      'INVALID_RESPONSE',
      'Lemon Squeezy returned an invalid checkout document',
    );
  }
  const attributes = payload.data.attributes;
  if (!isRecord(attributes)) {
    throw new CheckoutError('INVALID_RESPONSE', 'Lemon Squeezy response is missing a checkout URL');
  }

  const checkoutUrl = normalizeAbsoluteHttpUrl(attributes.url);
  if (!checkoutUrl) {
    throw new CheckoutError('INVALID_RESPONSE', 'Lemon Squeezy returned an invalid checkout URL');
  }

  const result: LiveCheckoutResult = { url: checkoutUrl, planKey };
  if (attributes.preview === undefined || attributes.preview === null) return result;
  if (!isRecord(attributes.preview)) {
    throw new CheckoutError(
      'INVALID_RESPONSE',
      'Lemon Squeezy returned an invalid checkout preview',
    );
  }

  const totalUsd = attributes.preview.total_usd;
  if (!Number.isSafeInteger(totalUsd) || (totalUsd as number) < 0) {
    throw new CheckoutError(
      'INVALID_RESPONSE',
      'Lemon Squeezy checkout preview is missing total_usd',
    );
  }
  const preview: ProviderCheckoutPreview = { totalUsdCents: totalUsd as number, currency: 'USD' };
  result.preview = preview;
  return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** A future pricing quote is not authorization to dispatch a checkout. */
export function assertCheckoutEnabled(): void {
  if (getProjectPricingPhase() === 'BETA') {
    throw new CheckoutError(
      'BETA_CHECKOUT_DISABLED',
      'Project creation is free during beta; checkout is disabled.',
    );
  }
}
