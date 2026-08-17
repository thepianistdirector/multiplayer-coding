import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertProductionConfig, loadConfig } from '../src/index.js';

const productionSecrets = {
  APP_ENV: 'production',
  NEXT_PUBLIC_APP_URL: 'https://multiplayer.example',
  APP_ENCRYPTION_KEY: 'prod-encryption-key',
  AUDIT_HASH_KEY: 'prod-audit-hash-key',
  INTERNAL_API_SECRET: 'prod-internal-api-secret',
  LOCAL_SESSION_SECRET: 'rotated-session-secret-32-bytes-min',
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('assertProductionConfig', () => {
  it('throws unsupported in production for GITHUB_MODE=live', () => {
    const env = { ...productionSecrets, GITHUB_MODE: 'live' };
    expect(() => assertProductionConfig(loadConfig(env), env)).toThrow(
      /unsupported: GITHUB_MODE=live/,
    );
  });

  it('throws unsupported in production for BILLING_MODE=live', () => {
    const env = { ...productionSecrets, BILLING_MODE: 'live' };
    expect(() => assertProductionConfig(loadConfig(env), env)).toThrow(
      /unsupported: BILLING_MODE=live/,
    );
  });

  it('throws unsupported in production for STORAGE_MODE=r2', () => {
    const env = { ...productionSecrets, STORAGE_MODE: 'r2' };
    expect(() => assertProductionConfig(loadConfig(env), env)).toThrow(
      /unsupported: STORAGE_MODE=r2/,
    );
  });

  it('warns in development for unimplemented live modes and does not throw', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const env = { GITHUB_MODE: 'live', BILLING_MODE: 'live', STORAGE_MODE: 'r2' };
    expect(() => assertProductionConfig(loadConfig(env), env)).not.toThrow();
    expect(warn).toHaveBeenCalledWith(
      'unsupported: GITHUB_MODE=live, BILLING_MODE=live, STORAGE_MODE=r2 is not implemented',
    );
  });

  it('throws when production secrets are missing', () => {
    const env = {
      APP_ENV: 'production',
      LOCAL_SESSION_SECRET: 'rotated-session-secret-32-bytes-min',
    };
    expect(() => assertProductionConfig(loadConfig(env), env)).toThrow(
      /Missing required production environment/,
    );
  });

  it('throws when the production session secret is still a dev default', () => {
    const env = {
      ...productionSecrets,
      LOCAL_SESSION_SECRET: 'dev-only-change-me-to-32-bytes-min!!',
    };
    expect(() => assertProductionConfig(loadConfig(env), env)).toThrow(
      /LOCAL_SESSION_SECRET must be rotated/,
    );
  });

  it('accepts production mock modes with required secrets', () => {
    expect(() =>
      assertProductionConfig(loadConfig(productionSecrets), productionSecrets),
    ).not.toThrow();
  });
});
