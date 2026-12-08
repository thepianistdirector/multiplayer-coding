import { createAnalyticsAdapter } from '@multiplayer/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getApp, type AnalyticsRuntimeApp, type AppRuntimeFactories } from '../lib/app-instance';

/*
 * On Cloudflare Workers the database connection strings are Hyperdrive bindings, objects that
 * never appear in process.env. The runtime copies them in before it opens the Postgres store.
 */

const bindings = vi.hoisted(() => ({ env: {} as Record<string, unknown>, ctx: {} as object }));
vi.mock('@opennextjs/cloudflare', () => ({ getCloudflareContext: () => ({ env: bindings.env, ctx: bindings.ctx }) }));

const globalRuntime = globalThis as typeof globalThis & { __mpApp?: unknown; __mpGauntletMode?: unknown };

function factories() {
  const app = { adapters: {} } as unknown as AnalyticsRuntimeApp;
  const value: AppRuntimeFactories = {
    createAnalyticsAdapter: vi.fn(() => createAnalyticsAdapter({ mode: 'disabled' })),
    createFileBackedApp: vi.fn(async () => app),
    createPgRuntime: vi.fn(async () => app),
  };
  return value;
}

describe('Hyperdrive bindings on Cloudflare Workers', () => {
  afterEach(() => {
    delete globalRuntime.__mpApp;
    delete globalRuntime.__mpGauntletMode;
    bindings.env = {};
  });

  it('opens Postgres with the app and service roles from the two bindings', async () => {
    bindings.env = {
      HYPERDRIVE_APP: { connectionString: 'postgres://app_user:a@hd.local:5432/tanduna' },
      HYPERDRIVE_SERVICE: { connectionString: 'postgres://app_service:s@hd.local:5432/tanduna' },
    };
    // Leftover database variables never win over the bindings.
    const env: NodeJS.Dict<string> = {
      PERSISTENCE_MODE: 'postgres',
      DATABASE_HYPERDRIVE: '1',
      DATABASE_MIGRATIONS_MODE: 'external',
      DATABASE_URL: 'postgres://old@old.example/old',
      APP_DATABASE_URL: 'postgres://old_app@old.example/old',
      SERVICE_DATABASE_URL: 'postgres://old_service@old.example/old',
    };
    const f = factories();
    await getApp(env, f);
    expect(env.APP_DATABASE_URL).toBe('postgres://app_user:a@hd.local:5432/tanduna');
    expect(env.SERVICE_DATABASE_URL).toBe('postgres://app_service:s@hd.local:5432/tanduna');
    expect(f.createPgRuntime).toHaveBeenCalledWith('postgres://app_user:a@hd.local:5432/tanduna');
  });

  it('builds one runtime per request and never shares one across requests', async () => {
    bindings.env = {
      HYPERDRIVE_APP: { connectionString: 'postgres://app_user:a@hd.local:5432/tanduna' },
      HYPERDRIVE_SERVICE: { connectionString: 'postgres://app_service:s@hd.local:5432/tanduna' },
    };
    const env: NodeJS.Dict<string> = { PERSISTENCE_MODE: 'postgres', DATABASE_HYPERDRIVE: '1', DATABASE_MIGRATIONS_MODE: 'external' };
    const f = factories();
    bindings.ctx = {};
    const first = await getApp(env, f);
    expect(await getApp(env, f)).toBe(first);
    bindings.ctx = {};
    await getApp(env, f);
    expect(f.createPgRuntime).toHaveBeenCalledTimes(2);
    expect(globalRuntime.__mpApp).toBeUndefined();
  });

  it('refuses to start without both bindings instead of falling back to files', async () => {
    bindings.env = { HYPERDRIVE_APP: { connectionString: 'postgres://app_user:a@hd.local:5432/tanduna' } };
    const f = factories();
    await expect(getApp({ PERSISTENCE_MODE: 'postgres', DATABASE_HYPERDRIVE: '1' }, f)).rejects.toThrow(
      'DATABASE_HYPERDRIVE=1 requires the HYPERDRIVE_APP and HYPERDRIVE_SERVICE bindings',
    );
    expect(f.createPgRuntime).not.toHaveBeenCalled();
    expect(f.createFileBackedApp).not.toHaveBeenCalled();
  });
});
