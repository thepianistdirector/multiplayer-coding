import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertProductionConfig, loadConfig } from '../src/index.js';

const productionSecrets = {
  APP_ENV: 'production',
  NEXT_PUBLIC_APP_URL: 'https://multiplayer.example',
  APP_ENCRYPTION_KEY: 'prod-encryption-key',
  AUDIT_HASH_KEY: 'prod-audit-hash-key',
  INTERNAL_API_SECRET: 'prod-internal-api-secret',
  LOCAL_SESSION_SECRET: 'rotated-session-secret-32-bytes-min',
  DATABASE_URL: 'postgres://postgres:postgres@localhost:54322/multiplayer',
  AUTH_MODE: 'clerk',
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: 'pk_live_Y2xlcmsudGFuZHVuYS5jb20k',
  CLERK_SECRET_KEY: 'sk_live_secret',
  CLERK_WEBHOOK_SIGNING_SECRET: 'whsec_secret',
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

  it('throws unsupported in production for STORAGE_MODE=r2', () => {
    const env = { ...productionSecrets, STORAGE_MODE: 'r2' };
    expect(() => assertProductionConfig(loadConfig(env), env)).toThrow(
      /unsupported: STORAGE_MODE=r2/,
    );
  });

  it('warns in development for unimplemented live modes and does not throw', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const env = {
      GITHUB_MODE: 'live',
      STORAGE_MODE: 'r2',
    };
    expect(() => assertProductionConfig(loadConfig(env), env)).not.toThrow();
    expect(warn).toHaveBeenCalledWith(
      'unsupported: GITHUB_MODE=live, STORAGE_MODE=r2 is not implemented',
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

  it('accepts a complete production configuration', () => {
    expect(() =>
      assertProductionConfig(loadConfig(productionSecrets), productionSecrets),
    ).not.toThrow();
  });

  it('refuses to boot production without Clerk', () => {
    for (const authMode of [undefined, 'local', 'mock']) {
      const env: Record<string, string | undefined> = { ...productionSecrets, AUTH_MODE: authMode };
      expect(() => assertProductionConfig(loadConfig(env), env)).toThrow(
        /Production requires AUTH_MODE=clerk/,
      );
    }
  });

  it('throws when production is missing DATABASE_URL', () => {
    const env: Record<string, string> = { ...productionSecrets };
    delete env.DATABASE_URL;
    expect(() => assertProductionConfig(loadConfig(env), env)).toThrow(
      /Production requires DATABASE_URL/,
    );
  });

  it('accepts Cloudflare Hyperdrive bindings in place of DATABASE_URL in production', () => {
    const env = { ...productionSecrets, DATABASE_HYPERDRIVE: '1' };
    delete (env as { DATABASE_URL?: string }).DATABASE_URL;
    expect(() => assertProductionConfig(loadConfig(env), env)).not.toThrow();
  });

  it('runs production on Clerk only with its keys and webhook secret', () => {
    const env = { ...productionSecrets, DATABASE_HYPERDRIVE: '1' };
    expect(loadConfig(env).authMode).toBe('clerk');
    expect(() => assertProductionConfig(loadConfig(env), env)).not.toThrow();
    for (const key of [
      'NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY',
      'CLERK_SECRET_KEY',
      'CLERK_WEBHOOK_SIGNING_SECRET',
    ] as const) {
      const partial: Record<string, string> = { ...env };
      delete partial[key];
      expect(() => assertProductionConfig(loadConfig(partial), partial)).toThrow(
        `AUTH_MODE=clerk requires ${key}`,
      );
    }
  });
});
