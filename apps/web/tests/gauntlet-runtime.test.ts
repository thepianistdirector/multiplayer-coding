import { createAnalyticsAdapter } from '@multiplayer/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createConfiguredAppRuntime,
  getApp,
  type AnalyticsRuntimeApp,
  type AppRuntimeFactories,
} from '../lib/app-instance';

function factories() {
  const fileApp = { adapters: {} } as unknown as AnalyticsRuntimeApp;
  const value: AppRuntimeFactories = {
    createAnalyticsAdapter: vi.fn(() => createAnalyticsAdapter({ mode: 'disabled' })),
    createFileBackedApp: vi.fn(async () => fileApp),
    createPgRuntime: vi.fn(async () => fileApp),
  };
  return { factories: value, fileApp };
}

const liveConnection = {
  GITHUB_CONNECTION_MODE: 'live',
  GITHUB_APP_ID: '123',
  GITHUB_APP_PRIVATE_KEY: 'fixture-key',
  GITHUB_APP_CLIENT_ID: 'client-id',
  GITHUB_APP_CLIENT_SECRET: 'client-secret',
  GITHUB_APP_USER_AUTH_REDIRECT_URI: 'https://tanduna.test/api/v1/github/connections/callback',
  GITHUB_APP_USER_AGENT: 'Tanduna test',
  GITHUB_APP_SLUG: 'tanduna-connect',
};

const globalRuntime = globalThis as typeof globalThis & { __mpApp?: unknown; __mpGauntletMode?: unknown };

describe('web runtime Gauntlet composition', () => {
  afterEach(() => {
    delete globalRuntime.__mpApp;
    delete globalRuntime.__mpGauntletMode;
  });

  it('attaches the mock gate by default', async () => {
    const { factories: f, fileApp } = factories();
    const app = await createConfiguredAppRuntime({ PERSISTENCE_MODE: 'file' }, f, '/workspace/apps/web');
    expect(app).toBe(fileApp);
    expect(app.adapters.pullRequestGate).toBeDefined();
    expect('published' in app.adapters.pullRequestGate!).toBe(true);
  });

  it('refuses GAUNTLET_MODE=live before opening any store when the App connection is disabled', async () => {
    const { factories: f } = factories();
    await expect(
      createConfiguredAppRuntime(
        { PERSISTENCE_MODE: 'file', GAUNTLET_MODE: 'live', GITHUB_WEBHOOK_SECRET: 'fixture-secret' },
        f,
        '/workspace/apps/web',
      ),
    ).rejects.toThrow('GAUNTLET_MODE=live requires GITHUB_CONNECTION_MODE=live');
    expect(f.createFileBackedApp).not.toHaveBeenCalled();
    expect(f.createPgRuntime).not.toHaveBeenCalled();
  });

  it('attaches the live gate over the App connection when both are configured', async () => {
    const { factories: f } = factories();
    const app = await createConfiguredAppRuntime(
      { ...liveConnection, PERSISTENCE_MODE: 'file', GAUNTLET_MODE: 'live', GITHUB_WEBHOOK_SECRET: 'fixture-secret' },
      f,
      '/workspace/apps/web',
    );
    expect(app.adapters.pullRequestGate).toBeDefined();
    expect('published' in app.adapters.pullRequestGate!).toBe(false);
  });

  it('never serves a cached mock runtime once live is requested', async () => {
    const { factories: f, fileApp } = factories();
    await expect(getApp({ PERSISTENCE_MODE: 'file' }, f, '/workspace/apps/web')).resolves.toBe(fileApp);
    await expect(
      getApp({ PERSISTENCE_MODE: 'file', GAUNTLET_MODE: 'live', GITHUB_WEBHOOK_SECRET: 'fixture-secret' }, f, '/workspace/apps/web'),
    ).rejects.toThrow('GAUNTLET_MODE=live requires GITHUB_CONNECTION_MODE=live');
    await expect(
      getApp(
        { ...liveConnection, PERSISTENCE_MODE: 'file', GAUNTLET_MODE: 'live', GITHUB_WEBHOOK_SECRET: 'fixture-secret' },
        f,
        '/workspace/apps/web',
      ),
    ).rejects.toThrow('GAUNTLET_MODE changed from mock to live; restart the server');
    expect(f.createFileBackedApp).toHaveBeenCalledTimes(1);
  });
});
