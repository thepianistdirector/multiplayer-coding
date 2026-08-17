import { describe, expect, it } from 'vitest';
import { handleApi } from '../src/api.ts';
import { assertEdgeConfig, DEFAULT_WRANGLER_SIGNING_SEED, isDefaultOrEmptySigningSeed } from '../src/config.ts';
import { platformHeaders, sampleManifest, testCtx, testEnv } from './helpers.ts';

describe('production signing seed and platform token', () => {
  it('treats the wrangler.toml default and empty seeds as non-productive', () => {
    expect(isDefaultOrEmptySigningSeed(DEFAULT_WRANGLER_SIGNING_SEED)).toBe(true);
    expect(isDefaultOrEmptySigningSeed('')).toBe(true);
    expect(isDefaultOrEmptySigningSeed(undefined)).toBe(true);
    expect(isDefaultOrEmptySigningSeed('aa'.repeat(32))).toBe(false);
  });

  it('throws when ENVIRONMENT is production and the signing seed is the default', () => {
    expect(() =>
      assertEdgeConfig({
        ENVIRONMENT: 'production',
        PLATFORM_API_TOKEN: 'prod-platform-token',
        MOCK_PLATFORM_SEED_HEX: DEFAULT_WRANGLER_SIGNING_SEED,
      }),
    ).toThrow(/signing seed/i);
  });

  it('throws when ENVIRONMENT is production and the signing seed is empty', () => {
    expect(() =>
      assertEdgeConfig({
        ENVIRONMENT: 'production',
        PLATFORM_API_TOKEN: 'prod-platform-token',
      }),
    ).toThrow(/signing seed/i);
  });

  it('throws when ENVIRONMENT is production and PLATFORM_API_TOKEN is missing or the dev placeholder', () => {
    expect(() =>
      assertEdgeConfig({
        ENVIRONMENT: 'production',
        MOCK_PLATFORM_SEED_HEX: 'ab'.repeat(32),
      }),
    ).toThrow(/PLATFORM_API_TOKEN/i);
    expect(() =>
      assertEdgeConfig({
        ENVIRONMENT: 'production',
        PLATFORM_API_TOKEN: 'dev-only-not-for-production',
        MOCK_PLATFORM_SEED_HEX: 'ab'.repeat(32),
      }),
    ).toThrow(/PLATFORM_API_TOKEN/i);
  });

  it('allows production when both the token and a non-default seed are set', () => {
    expect(() =>
      assertEdgeConfig({
        ENVIRONMENT: 'production',
        PLATFORM_API_TOKEN: 'prod-platform-token',
        MOCK_PLATFORM_SEED_HEX: 'ab'.repeat(32),
      }),
    ).not.toThrow();
  });

  it('allows the default seed outside production', () => {
    expect(() =>
      assertEdgeConfig({
        ENVIRONMENT: 'development',
        MOCK_PLATFORM_SEED_HEX: DEFAULT_WRANGLER_SIGNING_SEED,
      }),
    ).not.toThrow();
  });

  it('rejects requests in production when the worker is misconfigured', async () => {
    const response = await handleApi(
      new Request('http://edge/v1/leases', {
        method: 'POST',
        headers: platformHeaders(),
        body: JSON.stringify({
          runnerId: 'runner-1',
          pledgeId: 'p',
          runId: 'r',
          manifest: sampleManifest(),
        }),
      }),
      testCtx({
        env: testEnv({
          ENVIRONMENT: 'production',
          PLATFORM_API_TOKEN: 'prod-platform-token',
          MOCK_PLATFORM_SEED_HEX: DEFAULT_WRANGLER_SIGNING_SEED,
        }),
      }),
    );
    expect(response.status).toBe(503);
  });
});
