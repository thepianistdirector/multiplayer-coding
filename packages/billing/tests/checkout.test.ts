// Explicit future deployment fixture: beta blocking is covered separately.
import { describe, expect, it, vi } from 'vitest';
import {
  CheckoutError,
  createBillingAdapter,
  type CheckoutFetch,
  type CheckoutFetchInit,
  type LiveBillingAdapterOptions,
  type PrivateProjectCheckoutInput,
} from '../src/index.js';

const checkoutDocument = {
  data: {
    type: 'checkouts',
    id: '123456',
    attributes: {
      url: '  https://multiplayer-test.lemonsqueezy.com/buy/fixture-checkout  ',
      preview: {
        currency: 'EUR',
        subtotal_usd: 3_900,
        tax_usd: 0,
        total_usd: 3_900,
      },
    },
  },
};

function response(payload: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return payload;
    },
  };
}

function liveAdapter(fetchCheckout: CheckoutFetch, testMode = false) {
  return createBillingAdapter({
    mode: 'live',
    checkout: {
      storeId: 42_042,
      apiKey: 'test_api_key',
      variantIds: {
        project_boost: 10_015,
        project_scale: 10_039,
      },
      returnUrl: 'https://multiplayer.example.test/projects/neon/settings/billing',
      testMode,
      fetch: fetchCheckout,
      timeoutMs: 50,
    },
  });
}

function privateProjectInput(
  over: Partial<PrivateProjectCheckoutInput> = {},
): PrivateProjectCheckoutInput {
  return {
    planKey: 'project_scale',
    subjectType: 'project',
    subjectId: 'project_neon',
    visibility: 'PRIVATE',
    ...over,
  };
}

describe('Lemon Squeezy checkout creation', () => {
  it('keeps mock checkout creation synchronous for existing callers', () => {
    const adapter = createBillingAdapter();
    const checkout = adapter.createCheckout({
      planKey: 'project_boost',
      subjectType: 'project',
      subjectId: 'project_neon',
    });

    expect(checkout).toEqual({
      url: '/app/settings/billing?mockCheckout=project_boost&subject=project_neon',
      planKey: 'project_boost',
      priceUsdCents: 1_500,
    });
  });

  it('posts the configured private project checkout and returns normalized URL and USD preview total', async () => {
    const fetchCheckout: CheckoutFetch = vi.fn(async () => response(checkoutDocument));
    const adapter = liveAdapter(fetchCheckout);

    const checkout = await adapter.createCheckout(privateProjectInput());

    expect(checkout).toEqual({
      url: 'https://multiplayer-test.lemonsqueezy.com/buy/fixture-checkout',
      planKey: 'project_scale',
      preview: { totalUsdCents: 3_900, currency: 'USD' },
    });
    expect(fetchCheckout).toHaveBeenCalledOnce();
    const [url, request] = vi.mocked(fetchCheckout).mock.calls[0]!;
    expect(url).toBe('https://api.lemonsqueezy.com/v1/checkouts');
    expect(request.method).toBe('POST');
    expect(request.headers).toEqual({
      Accept: 'application/vnd.api+json',
      'Content-Type': 'application/vnd.api+json',
      Authorization: 'Bearer test_api_key',
    });
    expect(JSON.parse(request.body)).toEqual({
      data: {
        type: 'checkouts',
        attributes: {
          checkout_data: {
            custom: {
              plan_key: 'project_scale',
              subject_type: 'project',
              subject_id: 'project_neon',
            },
          },
          product_options: {
            redirect_url: 'https://multiplayer.example.test/projects/neon/settings/billing',
            enabled_variants: [10_039],
          },
          preview: true,
          test_mode: false,
        },
        relationships: {
          store: { data: { type: 'stores', id: '42042' } },
          variant: { data: { type: 'variants', id: '10039' } },
        },
      },
    });
    expect(request.body).not.toContain('custom_price');
  });

  it('sends test_mode exactly and omits local price data when the provider omits its preview', async () => {
    const fetchCheckout: CheckoutFetch = vi.fn(async () =>
      response({
        data: {
          type: 'checkouts',
          attributes: { url: 'https://store.example.test/checkout/test_1' },
        },
      }),
    );
    const adapter = liveAdapter(fetchCheckout, true);

    const checkout = await adapter.createCheckout(
      privateProjectInput({ planKey: 'project_boost' }),
    );

    expect(checkout).toEqual({
      url: 'https://store.example.test/checkout/test_1',
      planKey: 'project_boost',
    });
    const [, request] = vi.mocked(fetchCheckout).mock.calls[0]!;
    expect(JSON.parse(request.body).data.attributes.test_mode).toBe(true);
    expect(checkout).not.toHaveProperty('priceUsdCents');
    expect(checkout).not.toHaveProperty('preview');
  });

  it.each(['PUBLIC', 'UNLISTED'] as const)(
    'rejects %s project checkout before calling the provider',
    async (visibility) => {
      const fetchCheckout: CheckoutFetch = vi.fn(async () => response(checkoutDocument));
      const adapter = liveAdapter(fetchCheckout);

      await expect(
        adapter.createCheckout(privateProjectInput({ visibility })),
      ).rejects.toMatchObject({ code: 'INVALID_SCOPE', retryable: false });
      expect(fetchCheckout).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['builder_plus', 'user'],
    ['project_free', 'project'],
    ['capacity_pass', 'project'],
  ] as const)(
    'rejects the %s plan outside private project checkout scope',
    async (planKey, subjectType) => {
      const fetchCheckout: CheckoutFetch = vi.fn(async () => response(checkoutDocument));
      const adapter = liveAdapter(fetchCheckout);
      const input = {
        planKey,
        subjectType,
        subjectId: 'subject_1',
        visibility: 'PRIVATE',
      } as unknown as PrivateProjectCheckoutInput;

      await expect(adapter.createCheckout(input)).rejects.toMatchObject({ code: 'INVALID_SCOPE' });
      expect(fetchCheckout).not.toHaveBeenCalled();
    },
  );

  it('reports a missing variant mapping before calling the provider', async () => {
    const fetchCheckout: CheckoutFetch = vi.fn(async () => response(checkoutDocument));
    const adapter = createBillingAdapter({
      mode: 'live',
      checkout: {
        storeId: 42_042,
        apiKey: 'test_api_key',
        variantIds: { project_boost: 10_015 },
        returnUrl: 'https://multiplayer.example.test/projects/neon/settings/billing',
        testMode: true,
        fetch: fetchCheckout,
      },
    });

    await expect(adapter.createCheckout(privateProjectInput())).rejects.toMatchObject({
      code: 'MISSING_CONFIGURATION',
      retryable: false,
    });
    expect(fetchCheckout).not.toHaveBeenCalled();
  });

  it('normalizes an environment-style variant ID for enabled_variants', async () => {
    const fetchCheckout: CheckoutFetch = vi.fn(async () => response(checkoutDocument));
    const adapter = createBillingAdapter({
      mode: 'live',
      checkout: {
        storeId: '42042',
        apiKey: 'test_api_key',
        variantIds: { project_boost: '10015' },
        returnUrl: 'https://multiplayer.example.test/projects/neon/settings/billing',
        testMode: true,
        fetch: fetchCheckout,
      },
    });

    await adapter.createCheckout(privateProjectInput({ planKey: 'project_boost' }));

    const [, request] = vi.mocked(fetchCheckout).mock.calls[0]!;
    const body = JSON.parse(request.body);
    expect(body.data.attributes.product_options.enabled_variants).toEqual([10_015]);
    expect(body.data.relationships.variant.data.id).toBe('10015');
  });

  it('rejects a nonnumeric variant ID before calling the provider', async () => {
    const fetchCheckout: CheckoutFetch = vi.fn(async () => response(checkoutDocument));
    const adapter = createBillingAdapter({
      mode: 'live',
      checkout: {
        storeId: '42042',
        apiKey: 'test_api_key',
        variantIds: { project_boost: 'variant_10015' },
        returnUrl: 'https://multiplayer.example.test/projects/neon/settings/billing',
        testMode: false,
        fetch: fetchCheckout,
      },
    });

    await expect(
      adapter.createCheckout(privateProjectInput({ planKey: 'project_boost' })),
    ).rejects.toMatchObject({ code: 'MISSING_CONFIGURATION', retryable: false });
    expect(fetchCheckout).not.toHaveBeenCalled();
  });

  it('reports absent and malformed runtime configuration before calling the provider', async () => {
    const fetchCheckout: CheckoutFetch = vi.fn(async () => response(checkoutDocument));
    const validConfiguration = {
      storeId: 42_042,
      apiKey: 'test_api_key',
      variantIds: { project_scale: 10_039 },
      returnUrl: 'https://multiplayer.example.test/projects/neon/settings/billing',
      testMode: false,
      fetch: fetchCheckout,
    };
    const invalidConfigurations: unknown[] = [
      undefined,
      { ...validConfiguration, testMode: undefined },
      { ...validConfiguration, testMode: 'false' },
      { ...validConfiguration, apiKey: '   ' },
      { ...validConfiguration, storeId: '' },
      { ...validConfiguration, returnUrl: '/projects/neon/settings/billing' },
      { ...validConfiguration, variantIds: undefined },
    ];

    for (const checkout of invalidConfigurations) {
      const adapter = createBillingAdapter({
        mode: 'live',
        checkout,
      } as LiveBillingAdapterOptions);
      await expect(adapter.createCheckout(privateProjectInput())).rejects.toMatchObject({
        code: 'MISSING_CONFIGURATION',
        retryable: false,
      });
    }
    expect(fetchCheckout).not.toHaveBeenCalled();
  });

  it.each(['', '   '])(
    'rejects a blank project ID before calling the provider',
    async (subjectId) => {
      const fetchCheckout: CheckoutFetch = vi.fn(async () => response(checkoutDocument));
      const adapter = liveAdapter(fetchCheckout);

      await expect(
        adapter.createCheckout(privateProjectInput({ subjectId })),
      ).rejects.toMatchObject({
        code: 'INVALID_INPUT',
        retryable: false,
      });
      expect(fetchCheckout).not.toHaveBeenCalled();
    },
  );

  it('rejects a provider success document without a usable absolute checkout URL', async () => {
    const fetchCheckout: CheckoutFetch = vi.fn(async () =>
      response(
        {
          data: {
            type: 'checkouts',
            attributes: { url: 'not a URL' },
          },
        },
        201,
      ),
    );
    const adapter = liveAdapter(fetchCheckout);

    await expect(adapter.createCheckout(privateProjectInput())).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      retryable: false,
    });
    expect(fetchCheckout).toHaveBeenCalledOnce();
  });

  it('distinguishes network, provider, and malformed response failures', async () => {
    const networkAdapter = liveAdapter(async () => {
      throw new Error('connection reset');
    });
    await expect(networkAdapter.createCheckout(privateProjectInput())).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      retryable: true,
    });

    const providerAdapter = liveAdapter(async () =>
      response({ errors: [{ detail: 'The variant is unavailable.' }] }, 422),
    );
    await expect(providerAdapter.createCheckout(privateProjectInput())).rejects.toMatchObject({
      code: 'PROVIDER_ERROR',
      providerStatus: 422,
      retryable: false,
      message: 'The variant is unavailable.',
    });

    const malformedAdapter = liveAdapter(async () =>
      response({ data: { type: 'checkouts', attributes: {} } }),
    );
    await expect(malformedAdapter.createCheckout(privateProjectInput())).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      retryable: false,
    });
  });

  it('aborts a checkout that exceeds its configured timeout', async () => {
    const fetchCheckout: CheckoutFetch = (_url, request: CheckoutFetchInit) =>
      new Promise((_resolve, reject) => {
        request.signal.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      });
    const adapter = createBillingAdapter({
      mode: 'live',
      checkout: {
        storeId: 42_042,
        apiKey: 'test_api_key',
        variantIds: { project_scale: 10_039 },
        returnUrl: 'https://multiplayer.example.test/projects/neon/settings/billing',
        testMode: true,
        fetch: fetchCheckout,
        timeoutMs: 5,
      },
    });

    const checkout = adapter.createCheckout(privateProjectInput());
    await expect(checkout).rejects.toBeInstanceOf(CheckoutError);
    await expect(checkout).rejects.toMatchObject({
      code: 'TIMEOUT',
      retryable: true,
    });
  });
});

vi.mock('@multiplayer/domain', async (original) => ({
  ...(await original<typeof import('@multiplayer/domain')>()),
  getProjectPricingPhase: () => 'AFTER_BETA',
}));
