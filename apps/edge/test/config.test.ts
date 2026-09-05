import { describe, expect, it } from 'vitest';
import { handleApi } from '../src/api.ts';
import type { AuthEnv } from '../src/auth.ts';
import {
  assertEdgeConfig,
  DEFAULT_WRANGLER_SIGNING_PUBLIC_KEY,
  DEFAULT_WRANGLER_SIGNING_SEED,
  isDefaultOrEmptySigningPublicKey,
  isDefaultOrEmptySigningSeed,
} from '../src/config.ts';
import { platformHeaders, sampleManifest, testCtx, testEnv } from './helpers.ts';

const SECOND_SIGNING_SEED = '4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb';
const SECOND_SIGNING_PUBLIC_KEY =
  '3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c';

describe('production signing seed and platform token', () => {
  it('treats the wrangler.toml default and empty seeds as non-productive', () => {
    expect(isDefaultOrEmptySigningSeed(DEFAULT_WRANGLER_SIGNING_SEED)).toBe(true);
    expect(isDefaultOrEmptySigningSeed(DEFAULT_WRANGLER_SIGNING_SEED.toUpperCase())).toBe(true);
    expect(isDefaultOrEmptySigningSeed('')).toBe(true);
    expect(isDefaultOrEmptySigningSeed(undefined)).toBe(true);
    expect(isDefaultOrEmptySigningSeed('aa'.repeat(32))).toBe(false);
  });

  it('treats the wrangler.toml default and empty public keys as non-productive', () => {
    expect(isDefaultOrEmptySigningPublicKey(DEFAULT_WRANGLER_SIGNING_PUBLIC_KEY)).toBe(true);
    expect(isDefaultOrEmptySigningPublicKey(DEFAULT_WRANGLER_SIGNING_PUBLIC_KEY.toUpperCase())).toBe(
      true,
    );
    expect(isDefaultOrEmptySigningPublicKey('')).toBe(true);
    expect(isDefaultOrEmptySigningPublicKey(undefined)).toBe(true);
    expect(isDefaultOrEmptySigningPublicKey(SECOND_SIGNING_PUBLIC_KEY)).toBe(false);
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
        MOCK_PLATFORM_SEED_HEX: SECOND_SIGNING_SEED,
        MOCK_PLATFORM_PUBLIC_KEY_HEX: SECOND_SIGNING_PUBLIC_KEY,
      }),
    ).not.toThrow();
  });

  it('rejects production when the public key is missing or still the default', () => {
    expect(() =>
      assertEdgeConfig({
        ENVIRONMENT: 'production',
        PLATFORM_API_TOKEN: 'prod-platform-token',
        MOCK_PLATFORM_SEED_HEX: SECOND_SIGNING_SEED,
      }),
    ).toThrow(/signing public key/i);
    expect(() =>
      assertEdgeConfig({
        ENVIRONMENT: 'production',
        PLATFORM_API_TOKEN: 'prod-platform-token',
        MOCK_PLATFORM_SEED_HEX: SECOND_SIGNING_SEED,
        MOCK_PLATFORM_PUBLIC_KEY_HEX: DEFAULT_WRANGLER_SIGNING_PUBLIC_KEY,
      }),
    ).toThrow(/signing public key/i);
  });

  it('rejects malformed signing keys before any request handling', () => {
    for (const malformed of ['', 'a'.repeat(63), 'g'.repeat(64), `${'a'.repeat(64)} `]) {
      expect(() =>
        assertEdgeConfig({
          ENVIRONMENT: 'development',
          MOCK_PLATFORM_SEED_HEX: malformed,
          MOCK_PLATFORM_PUBLIC_KEY_HEX: DEFAULT_WRANGLER_SIGNING_PUBLIC_KEY,
        }),
      ).toThrow(/signing seed/i);
      expect(() =>
        assertEdgeConfig({
          ENVIRONMENT: 'development',
          MOCK_PLATFORM_SEED_HEX: DEFAULT_WRANGLER_SIGNING_SEED,
          MOCK_PLATFORM_PUBLIC_KEY_HEX: malformed,
        }),
      ).toThrow(/signing public key/i);
    }
  });

  it('allows the default seed outside production', () => {
    expect(() =>
      assertEdgeConfig({
        ENVIRONMENT: 'development',
        MOCK_PLATFORM_SEED_HEX: DEFAULT_WRANGLER_SIGNING_SEED,
      }),
    ).not.toThrow();
  });

  it('rejects requests in production when signing keys are default, missing, or malformed', async () => {
    const productionBase = {
      ENVIRONMENT: 'production',
      PLATFORM_API_TOKEN: 'prod-platform-token',
    } as const;
    const configurations: AuthEnv[] = [
      {
        ...productionBase,
        MOCK_PLATFORM_SEED_HEX: DEFAULT_WRANGLER_SIGNING_SEED,
        MOCK_PLATFORM_PUBLIC_KEY_HEX: DEFAULT_WRANGLER_SIGNING_PUBLIC_KEY,
      },
      {
        ...productionBase,
        MOCK_PLATFORM_SEED_HEX: SECOND_SIGNING_SEED,
      },
      {
        ...productionBase,
        MOCK_PLATFORM_SEED_HEX: SECOND_SIGNING_SEED,
        MOCK_PLATFORM_PUBLIC_KEY_HEX: 'g'.repeat(64),
      },
      {
        ...productionBase,
        MOCK_PLATFORM_SEED_HEX: 'a'.repeat(63),
        MOCK_PLATFORM_PUBLIC_KEY_HEX: SECOND_SIGNING_PUBLIC_KEY,
      },
    ];

    for (const configuration of configurations) {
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
        testCtx({ env: configuration }),
      );
      expect(response.status).toBe(503);
    }
  });
});
