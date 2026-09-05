import { createAnalyticsAdapter, type AnalyticsAdapterOptions } from '@multiplayer/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createConfiguredAppRuntime,
  getApp,
  type AnalyticsRuntimeApp,
  type AppRuntimeFactories,
} from '../lib/app-instance';

const globalRuntime = globalThis as typeof globalThis & {
  __mpApp?: Promise<AnalyticsRuntimeApp>;
};

function runtimeFixture(): AnalyticsRuntimeApp {
  return { adapters: {} } as unknown as AnalyticsRuntimeApp;
}

function factoriesWithLocalTransport() {
  const fetchAnalytics = vi.fn(async () => ({ ok: true, status: 202 }));
  const fileApp = runtimeFixture();
  const pgApp = runtimeFixture();
  const factories: AppRuntimeFactories = {
    createAnalyticsAdapter: vi.fn((options: AnalyticsAdapterOptions = {}) =>
      createAnalyticsAdapter(
        options.mode === 'posthog' ? { ...options, fetch: fetchAnalytics } : options,
      ),
    ),
    createFileBackedApp: vi.fn(async () => fileApp),
    createPgRuntime: vi.fn(async () => pgApp),
  };
  return { factories, fetchAnalytics, fileApp, pgApp };
}

const postHogEnv = {
  ANALYTICS_MODE: 'posthog',
  POSTHOG_HOST: 'https://eu.i.posthog.com',
  POSTHOG_PROJECT_TOKEN: 'phc_fixture',
  ANALYTICS_TIMEOUT_MS: '75',
};

describe('web runtime analytics composition', () => {
  it('keeps file-backed analytics disabled by default without inferring provider mode', async () => {
    const { factories, fetchAnalytics, fileApp } = factoriesWithLocalTransport();

    const app = await createConfiguredAppRuntime(
      {
        PERSISTENCE_MODE: 'file',
        POSTHOG_HOST: 'https://eu.i.posthog.com',
        POSTHOG_PROJECT_TOKEN: 'phc_unused_without_explicit_mode',
      },
      factories,
      '/workspace/apps/web',
    );

    expect(app).toBe(fileApp);
    expect(factories.createFileBackedApp).toHaveBeenCalledWith('/workspace/.data/app.json');
    expect(factories.createPgRuntime).not.toHaveBeenCalled();
    expect(factories.createAnalyticsAdapter).toHaveBeenCalledWith({ mode: 'disabled' });
    await expect(
      app.adapters.analytics?.capture({
        event: 'poll opened',
        distinctId: 'usr_fixture',
        properties: { proposal_id: 'prp_fixture' },
      }),
    ).resolves.toEqual({ status: 'disabled' });
    expect(fetchAnalytics).not.toHaveBeenCalled();
  });

  it('attaches explicit PostHog analytics to the file-backed runtime using only a local transport', async () => {
    const { factories, fetchAnalytics, fileApp } = factoriesWithLocalTransport();
    const app = await createConfiguredAppRuntime(
      { ...postHogEnv, PERSISTENCE_MODE: 'file', DATA_DIR: '/tmp/tanduna-analytics-fixture' },
      factories,
    );

    expect(app).toBe(fileApp);
    expect(factories.createFileBackedApp).toHaveBeenCalledWith(
      '/tmp/tanduna-analytics-fixture/app.json',
    );
    expect(factories.createAnalyticsAdapter).toHaveBeenCalledWith({
      mode: 'posthog',
      host: 'https://eu.i.posthog.com',
      projectToken: 'phc_fixture',
      timeoutMs: 75,
    });
    await expect(
      app.adapters.analytics?.capture({
        event: 'proposal created',
        distinctId: 'usr_fixture',
        properties: { proposal_id: 'prp_fixture' },
      }),
    ).resolves.toEqual({ status: 'accepted', httpStatus: 202 });
    expect(fetchAnalytics).toHaveBeenCalledOnce();
    expect(fetchAnalytics.mock.calls[0]?.[0]).toBe('https://eu.i.posthog.com/i/v0/e/');
  });

  it('attaches the same explicit PostHog configuration to the PostgreSQL runtime', async () => {
    const { factories, fetchAnalytics, pgApp } = factoriesWithLocalTransport();
    const databaseUrl = 'postgres://postgres:fixture@127.0.0.1:65432/tanduna_analytics_fixture';
    const app = await createConfiguredAppRuntime(
      { ...postHogEnv, PERSISTENCE_MODE: 'postgres', DATABASE_URL: databaseUrl },
      factories,
    );

    expect(app).toBe(pgApp);
    expect(factories.createPgRuntime).toHaveBeenCalledWith(databaseUrl);
    expect(factories.createFileBackedApp).not.toHaveBeenCalled();
    await expect(
      app.adapters.analytics?.capture({
        event: 'proposal decided',
        distinctId: 'usr_fixture',
        properties: { proposal_id: 'prp_fixture' },
      }),
    ).resolves.toEqual({ status: 'accepted', httpStatus: 202 });
    expect(fetchAnalytics).toHaveBeenCalledOnce();
  });

  it('rejects incomplete PostHog configuration before constructing either runtime', async () => {
    const { factories, fetchAnalytics } = factoriesWithLocalTransport();

    await expect(
      createConfiguredAppRuntime(
        { ANALYTICS_MODE: 'posthog', POSTHOG_HOST: 'https://eu.i.posthog.com' },
        factories,
      ),
    ).rejects.toThrow('ANALYTICS_MODE=posthog requires POSTHOG_PROJECT_TOKEN');

    expect(factories.createAnalyticsAdapter).not.toHaveBeenCalled();
    expect(factories.createFileBackedApp).not.toHaveBeenCalled();
    expect(factories.createPgRuntime).not.toHaveBeenCalled();
    expect(fetchAnalytics).not.toHaveBeenCalled();
  });
});

describe('web runtime cache', () => {
  beforeEach(() => {
    globalRuntime.__mpApp = undefined;
  });

  afterEach(() => {
    globalRuntime.__mpApp = undefined;
  });

  it('validates current explicit analytics configuration before reusing a cached runtime', async () => {
    const { factories, fileApp } = factoriesWithLocalTransport();
    const env: NodeJS.Dict<string> = { ANALYTICS_MODE: 'disabled', PERSISTENCE_MODE: 'file' };

    const cached = getApp(env, factories, '/workspace/apps/web');
    await expect(cached).resolves.toBe(fileApp);

    env.ANALYTICS_MODE = 'posthog';
    env.POSTHOG_HOST = 'https://eu.i.posthog.com';
    await expect(getApp(env, factories, '/workspace/apps/web')).rejects.toThrow(
      'ANALYTICS_MODE=posthog requires POSTHOG_PROJECT_TOKEN',
    );
    expect(factories.createFileBackedApp).toHaveBeenCalledOnce();

    env.ANALYTICS_MODE = 'disabled';
    await expect(getApp(env, factories, '/workspace/apps/web')).resolves.toBe(fileApp);
    expect(factories.createFileBackedApp).toHaveBeenCalledOnce();
  });

  it('does not cache a cold configuration failure and can construct after correction', async () => {
    const { factories, fileApp } = factoriesWithLocalTransport();
    const env: NodeJS.Dict<string> = {
      ANALYTICS_MODE: 'posthog',
      POSTHOG_HOST: 'https://eu.i.posthog.com',
      PERSISTENCE_MODE: 'file',
    };

    await expect(getApp(env, factories, '/workspace/apps/web')).rejects.toThrow(
      'ANALYTICS_MODE=posthog requires POSTHOG_PROJECT_TOKEN',
    );
    expect(globalRuntime.__mpApp).toBeUndefined();
    expect(factories.createFileBackedApp).not.toHaveBeenCalled();

    env.ANALYTICS_MODE = 'disabled';
    await expect(getApp(env, factories, '/workspace/apps/web')).resolves.toBe(fileApp);
    expect(factories.createFileBackedApp).toHaveBeenCalledOnce();
  });

  it('removes a rejected runtime creation promise so a later call can retry', async () => {
    const { factories } = factoriesWithLocalTransport();
    const recovered = runtimeFixture();
    vi.mocked(factories.createFileBackedApp)
      .mockRejectedValueOnce(new Error('fixture runtime unavailable'))
      .mockResolvedValueOnce(recovered);
    const env = { ANALYTICS_MODE: 'disabled', PERSISTENCE_MODE: 'file' };

    const failed = getApp(env, factories, '/workspace/apps/web');
    await expect(failed).rejects.toThrow('fixture runtime unavailable');
    expect(globalRuntime.__mpApp).toBeUndefined();

    const retried = getApp(env, factories, '/workspace/apps/web');
    expect(retried).not.toBe(failed);
    await expect(retried).resolves.toBe(recovered);
    expect(factories.createFileBackedApp).toHaveBeenCalledTimes(2);
  });

  it('does not let a stale rejection clear a replacement cache promise', async () => {
    const { factories } = factoriesWithLocalTransport();
    let rejectRuntime!: (error: Error) => void;
    vi.mocked(factories.createFileBackedApp).mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectRuntime = reject;
        }),
    );
    const env = { ANALYTICS_MODE: 'disabled', PERSISTENCE_MODE: 'file' };
    const stale = getApp(env, factories, '/workspace/apps/web');
    const replacementApp = runtimeFixture();
    const replacement = Promise.resolve(replacementApp);
    globalRuntime.__mpApp = replacement;

    rejectRuntime(new Error('stale fixture failure'));
    await expect(stale).rejects.toThrow('stale fixture failure');

    expect(globalRuntime.__mpApp).toBe(replacement);
    await expect(getApp(env, factories, '/workspace/apps/web')).resolves.toBe(replacementApp);
  });
});
