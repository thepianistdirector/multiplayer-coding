import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertProductionConfig, loadConfig } from '../src/index.js';

const productionSecrets = {
  APP_ENV: 'production',
  NEXT_PUBLIC_APP_URL: 'https://multiplayer.example',
  APP_ENCRYPTION_KEY: 'prod-encryption-key',
  AUDIT_HASH_KEY: 'prod-audit-hash-key',
  INTERNAL_API_SECRET: 'prod-internal-api-secret',
  LOCAL_SESSION_SECRET: 'rotated-session-secret-32-bytes-min',
  PERSISTENCE_MODE: 'postgres',
  DATABASE_URL: 'postgres://postgres:postgres@localhost:54322/multiplayer',
  // Production refuses the mock GitHub provider, so every production fixture has
  // to select the live one. The mock provider treats `mock-code:<login>` as proof
  // of identity, which in production is a session for anyone who names a login.
  AUTH_GITHUB_MODE: 'live',
  GITHUB_OAUTH_CLIENT_ID: 'prod-oauth-client-id',
  GITHUB_OAUTH_CLIENT_SECRET: 'prod-oauth-client-secret',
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

  it('throws unsupported in production for AUTH_EMAIL_MODE=live', () => {
    const env = { ...productionSecrets, AUTH_EMAIL_MODE: 'live' };
    expect(() => assertProductionConfig(loadConfig(env), env)).toThrow(
      /unsupported: AUTH_EMAIL_MODE=live/,
    );
  });

  it('warns in development for unimplemented live modes and does not throw', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const env = {
      GITHUB_MODE: 'live',
      BILLING_MODE: 'live',
      STORAGE_MODE: 'r2',
      AUTH_MODE: 'supabase',
      AUTH_EMAIL_MODE: 'live',
    };
    expect(() => assertProductionConfig(loadConfig(env), env)).not.toThrow();
    expect(warn).toHaveBeenCalledWith(
      'unsupported: GITHUB_MODE=live, BILLING_MODE=live, STORAGE_MODE=r2, AUTH_EMAIL_MODE=live is not implemented',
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

  it('refuses to boot production while email delivery is a no-op', () => {
    expect(() => assertProductionConfig(loadConfig(productionSecrets), productionSecrets)).toThrow(
      /Production requires AUTH_EMAIL_MODE=live/,
    );
  });

  it('refuses the mock GitHub identity provider in production', () => {
    const env = { ...productionSecrets, AUTH_GITHUB_MODE: 'mock' };
    expect(() => assertProductionConfig(loadConfig(env), env)).toThrow(
      /Production requires AUTH_GITHUB_MODE=live/,
    );
  });

  it('throws for mock email in production', () => {
    const env = { ...productionSecrets, AUTH_EMAIL_MODE: 'mock' };
    expect(() => assertProductionConfig(loadConfig(env), env)).toThrow(
      /Production requires AUTH_EMAIL_MODE=live/,
    );
  });

  it('throws when production is not postgres', () => {
    const env = { ...productionSecrets, PERSISTENCE_MODE: 'file' };
    delete (env as { DATABASE_URL?: string }).DATABASE_URL;
    expect(() => assertProductionConfig(loadConfig(env), env)).toThrow(
      /Production requires PERSISTENCE_MODE=postgres and DATABASE_URL/,
    );
  });

  it('throws when production postgres is missing DATABASE_URL', () => {
    const env = { ...productionSecrets, PERSISTENCE_MODE: 'postgres' };
    delete (env as { DATABASE_URL?: string }).DATABASE_URL;
    expect(() => assertProductionConfig(loadConfig(env), env)).toThrow(
      /Production requires PERSISTENCE_MODE=postgres and DATABASE_URL/,
    );
  });

  it('accepts Cloudflare Hyperdrive bindings in place of DATABASE_URL in production', () => {
    const env = {
      ...productionSecrets,
      AUTH_MODE: 'supabase',
      NEXT_PUBLIC_SUPABASE_URL: 'https://auth.example',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'publishable',
      PERSISTENCE_MODE: 'postgres',
      DATABASE_HYPERDRIVE: '1',
    };
    delete (env as { DATABASE_URL?: string }).DATABASE_URL;
    expect(() => assertProductionConfig(loadConfig(env), env)).not.toThrow();
    const files = { ...env, PERSISTENCE_MODE: 'file' };
    expect(() => assertProductionConfig(loadConfig(files), files)).toThrow(
      /Production requires PERSISTENCE_MODE=postgres/,
    );
  });

  it('runs production on Clerk only with its keys and webhook secret', () => {
    const env = {
      ...productionSecrets,
      AUTH_MODE: 'clerk',
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: 'pk_live_Y2xlcmsudGFuZHVuYS5jb20k',
      CLERK_SECRET_KEY: 'sk_live_secret',
      CLERK_WEBHOOK_SIGNING_SECRET: 'whsec_secret',
      PERSISTENCE_MODE: 'postgres',
      DATABASE_HYPERDRIVE: '1',
    };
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

  it('selects postgres when DATABASE_URL is set and PERSISTENCE_MODE is unset', () => {
    expect(
      loadConfig({ DATABASE_URL: 'postgres://postgres:postgres@localhost:54322/multiplayer' })
        .persistenceMode,
    ).toBe('postgres');
  });

  it('keeps file mode when PERSISTENCE_MODE=file even if DATABASE_URL is set', () => {
    expect(
      loadConfig({
        PERSISTENCE_MODE: 'file',
        DATABASE_URL: 'postgres://postgres:postgres@localhost:54322/multiplayer',
      }).persistenceMode,
    ).toBe('file');
  });

  it('throws in production when AUTH_GITHUB_MODE=live is missing OAuth secrets', () => {
    const env = { ...productionSecrets, AUTH_GITHUB_MODE: 'live' };
    delete (env as { GITHUB_OAUTH_CLIENT_ID?: string }).GITHUB_OAUTH_CLIENT_ID;
    delete (env as { GITHUB_OAUTH_CLIENT_SECRET?: string }).GITHUB_OAUTH_CLIENT_SECRET;
    expect(() => assertProductionConfig(loadConfig(env), env)).toThrow(
      /AUTH_GITHUB_MODE=live requires GITHUB_OAUTH_CLIENT_ID and GITHUB_OAUTH_CLIENT_SECRET/,
    );
  });

  it('warns in development when AUTH_GITHUB_MODE=live is missing OAuth secrets', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const env = { AUTH_GITHUB_MODE: 'live' };
    expect(() => assertProductionConfig(loadConfig(env), env)).not.toThrow();
    expect(warn).toHaveBeenCalledWith(
      'AUTH_GITHUB_MODE=live requires GITHUB_OAUTH_CLIENT_ID and GITHUB_OAUTH_CLIENT_SECRET',
    );
  });

  it('accepts live GitHub credentials before failing on the unconfigured email boundary', () => {
    const env = {
      ...productionSecrets,
      AUTH_GITHUB_MODE: 'live',
      GITHUB_OAUTH_CLIENT_ID: 'client-id',
      GITHUB_OAUTH_CLIENT_SECRET: 'client-secret',
    };
    expect(() => assertProductionConfig(loadConfig(env), env)).toThrow(
      /Production requires AUTH_EMAIL_MODE=live/,
    );
    expect(loadConfig(env).authGitHubMode).toBe('live');
  });

  it('parses AUTH_REDIRECT_ALLOWLIST as a CSV of origins', () => {
    expect(
      loadConfig({ AUTH_REDIRECT_ALLOWLIST: 'https://app.example, https://other.example' })
        .authRedirectAllowlist,
    ).toEqual(['https://app.example', 'https://other.example']);
  });
});
