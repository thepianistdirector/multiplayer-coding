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
  const pgApp = runtimeFixture();
  const factories: AppRuntimeFactories = {
    createAnalyticsAdapter: vi.fn((options: AnalyticsAdapterOptions = {}) =>
      createAnalyticsAdapter(
        options.mode === 'posthog' ? { ...options, fetch: fetchAnalytics } : options,
      ),
    ),
    createPgRuntime: vi.fn(async () => pgApp),
  };
  return { factories, fetchAnalytics, pgApp };
}

const databaseUrl = 'postgres://postgres:fixture@127.0.0.1:65432/tanduna_analytics_fixture';

const postHogEnv = {
  ANALYTICS_MODE: 'posthog',
  POSTHOG_HOST: 'https://eu.i.posthog.com',
  POSTHOG_PROJECT_TOKEN: 'phc_fixture',
  ANALYTICS_TIMEOUT_MS: '75',
};

describe('web runtime analytics composition', () => {
  it('keeps analytics disabled by default without inferring provider mode', async () => {
    const { factories, fetchAnalytics, pgApp } = factoriesWithLocalTransport();

    const app = await createConfiguredAppRuntime(
      {
        DATABASE_URL: databaseUrl,
        POSTHOG_HOST: 'https://eu.i.posthog.com',
        POSTHOG_PROJECT_TOKEN: 'phc_unused_without_explicit_mode',
      },
      factories,
    );

    expect(app).toBe(pgApp);
    expect(factories.createPgRuntime).toHaveBeenCalledWith(databaseUrl);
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

  it('attaches explicit PostHog analytics using only a local transport', async () => {
    const { factories, fetchAnalytics, pgApp } = factoriesWithLocalTransport();
    const app = await createConfiguredAppRuntime({ ...postHogEnv, DATABASE_URL: databaseUrl }, factories);

    expect(app).toBe(pgApp);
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

  it('refuses to start without a database', async () => {
    const { factories } = factoriesWithLocalTransport();

    await expect(createConfiguredAppRuntime({}, factories)).rejects.toThrow('DATABASE_URL is required');
    expect(factories.createPgRuntime).not.toHaveBeenCalled();
  });

  it('rejects incomplete PostHog configuration before constructing the runtime', async () => {
    const { factories, fetchAnalytics } = factoriesWithLocalTransport();

    await expect(
      createConfiguredAppRuntime(
        { ANALYTICS_MODE: 'posthog', POSTHOG_HOST: 'https://eu.i.posthog.com' },
        factories,
      ),
    ).rejects.toThrow('ANALYTICS_MODE=posthog requires POSTHOG_PROJECT_TOKEN');

    expect(factories.createAnalyticsAdapter).not.toHaveBeenCalled();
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
    const { factories, pgApp } = factoriesWithLocalTransport();
    const env: NodeJS.Dict<string> = { ANALYTICS_MODE: 'disabled', DATABASE_URL: databaseUrl };

    const cached = getApp(env, factories);
    await expect(cached).resolves.toBe(pgApp);

    env.ANALYTICS_MODE = 'posthog';
    env.POSTHOG_HOST = 'https://eu.i.posthog.com';
    await expect(getApp(env, factories)).rejects.toThrow(
      'ANALYTICS_MODE=posthog requires POSTHOG_PROJECT_TOKEN',
    );
    expect(factories.createPgRuntime).toHaveBeenCalledOnce();

    env.ANALYTICS_MODE = 'disabled';
    await expect(getApp(env, factories)).resolves.toBe(pgApp);
    expect(factories.createPgRuntime).toHaveBeenCalledOnce();
  });

  it('does not cache a cold configuration failure and can construct after correction', async () => {
    const { factories, pgApp } = factoriesWithLocalTransport();
    const env: NodeJS.Dict<string> = {
      ANALYTICS_MODE: 'posthog',
      POSTHOG_HOST: 'https://eu.i.posthog.com',
      DATABASE_URL: databaseUrl,
    };

    await expect(getApp(env, factories)).rejects.toThrow(
      'ANALYTICS_MODE=posthog requires POSTHOG_PROJECT_TOKEN',
    );
    expect(globalRuntime.__mpApp).toBeUndefined();
    expect(factories.createPgRuntime).not.toHaveBeenCalled();

    env.ANALYTICS_MODE = 'disabled';
    await expect(getApp(env, factories)).resolves.toBe(pgApp);
    expect(factories.createPgRuntime).toHaveBeenCalledOnce();
  });

  it('removes a rejected runtime creation promise so a later call can retry', async () => {
    const { factories } = factoriesWithLocalTransport();
    const recovered = runtimeFixture();
    vi.mocked(factories.createPgRuntime)
      .mockRejectedValueOnce(new Error('fixture runtime unavailable'))
      .mockResolvedValueOnce(recovered);
    const env = { ANALYTICS_MODE: 'disabled', DATABASE_URL: databaseUrl };

    const failed = getApp(env, factories);
    await expect(failed).rejects.toThrow('fixture runtime unavailable');
    expect(globalRuntime.__mpApp).toBeUndefined();

    const retried = getApp(env, factories);
    expect(retried).not.toBe(failed);
    await expect(retried).resolves.toBe(recovered);
    expect(factories.createPgRuntime).toHaveBeenCalledTimes(2);
  });

  it('does not let a stale rejection clear a replacement cache promise', async () => {
    const { factories } = factoriesWithLocalTransport();
    let rejectRuntime!: (error: Error) => void;
    vi.mocked(factories.createPgRuntime).mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectRuntime = reject;
        }),
    );
    const env = { ANALYTICS_MODE: 'disabled', DATABASE_URL: databaseUrl };
    const stale = getApp(env, factories);
    const replacementApp = runtimeFixture();
    const replacement = Promise.resolve(replacementApp);
    globalRuntime.__mpApp = replacement;

    rejectRuntime(new Error('stale fixture failure'));
    await expect(stale).rejects.toThrow('stale fixture failure');

    expect(globalRuntime.__mpApp).toBe(replacement);
    await expect(getApp(env, factories)).resolves.toBe(replacementApp);
  });
});
