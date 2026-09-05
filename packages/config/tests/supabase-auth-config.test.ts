import { describe, expect, it } from 'vitest';
import { assertProductionConfig, loadConfig, unsupportedLiveModes } from '../src/index.js';

const production = {
  APP_ENV: 'production',
  AUTH_MODE: 'supabase',
  NEXT_PUBLIC_APP_URL: 'https://tanduna.example',
  NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'publishable-key',
  APP_ENCRYPTION_KEY: 'encryption-key',
  AUDIT_HASH_KEY: 'audit-key',
  INTERNAL_API_SECRET: 'internal-key',
  LOCAL_SESSION_SECRET: 'rotated-session-secret-32-bytes-min',
  PERSISTENCE_MODE: 'postgres',
  DATABASE_URL: 'postgres://localhost/tanduna',
};

describe('Supabase Auth configuration', () => {
  it('accepts the implemented production mode without local provider credentials', () => {
    const config = loadConfig(production);
    expect(unsupportedLiveModes(config)).not.toContain('AUTH_MODE=supabase');
    expect(() => assertProductionConfig(config, production)).not.toThrow();
  });

  it('requires both public Supabase connection values in production', () => {
    const missingKey = { ...production, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '' };
    expect(() => assertProductionConfig(loadConfig(missingKey), missingKey)).toThrow(
      /NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY/,
    );
  });
});
