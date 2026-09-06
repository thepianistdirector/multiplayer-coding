import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ANALYTICS_TIMEOUT_MS,
  MAX_ANALYTICS_TIMEOUT_MS,
  loadConfig,
} from '../src/index.js';

describe('analytics configuration', () => {
  it('is disabled by default and does not infer enablement from PostHog values', () => {
    expect(loadConfig({}).analytics).toEqual({ mode: 'disabled' });
    expect(
      loadConfig({
        POSTHOG_HOST: 'https://eu.i.posthog.com',
        POSTHOG_PROJECT_TOKEN: 'phc_fixture',
      }).analytics,
    ).toEqual({ mode: 'disabled' });
  });

  it('loads complete explicit PostHog configuration with a bounded default timeout', () => {
    expect(
      loadConfig({
        ANALYTICS_MODE: 'posthog',
        POSTHOG_HOST: ' https://eu.i.posthog.com/// ',
        POSTHOG_PROJECT_TOKEN: ' phc_fixture ',
      }).analytics,
    ).toEqual({
      mode: 'posthog',
      host: 'https://eu.i.posthog.com',
      projectToken: 'phc_fixture',
      timeoutMs: DEFAULT_ANALYTICS_TIMEOUT_MS,
    });
  });

  it.each([
    [{ ANALYTICS_MODE: 'posthog', POSTHOG_PROJECT_TOKEN: 'phc_fixture' }, 'POSTHOG_HOST'],
    [
      { ANALYTICS_MODE: 'posthog', POSTHOG_HOST: 'https://eu.i.posthog.com' },
      'POSTHOG_PROJECT_TOKEN',
    ],
  ] as const)('rejects incomplete PostHog configuration %#', (env, missingKey) => {
    expect(() => loadConfig(env)).toThrow(`ANALYTICS_MODE=posthog requires ${missingKey}`);
  });

  it.each(['post-hog', 'enabled', 'POSTHOG'])('rejects unknown analytics mode %s', (mode) => {
    expect(() => loadConfig({ ANALYTICS_MODE: mode })).toThrow(
      'ANALYTICS_MODE must be disabled or posthog',
    );
  });

  it.each(['posthog.example', 'ftp://posthog.example', ''])(
    'rejects invalid PostHog host %j',
    (host) => {
      expect(() =>
        loadConfig({
          ANALYTICS_MODE: 'posthog',
          POSTHOG_HOST: host,
          POSTHOG_PROJECT_TOKEN: 'phc_fixture',
        }),
      ).toThrow(host ? 'POSTHOG_HOST must be an absolute HTTP(S) URL' : 'requires POSTHOG_HOST');
    },
  );

  it.each(['0', '-1', '1.5', 'not-a-number', String(MAX_ANALYTICS_TIMEOUT_MS + 1)])(
    'rejects an unbounded or invalid timeout %s',
    (timeout) => {
      expect(() =>
        loadConfig({
          ANALYTICS_MODE: 'posthog',
          POSTHOG_HOST: 'https://eu.i.posthog.com',
          POSTHOG_PROJECT_TOKEN: 'phc_fixture',
          ANALYTICS_TIMEOUT_MS: timeout,
        }),
      ).toThrow(
        `ANALYTICS_TIMEOUT_MS must be an integer between 1 and ${MAX_ANALYTICS_TIMEOUT_MS}`,
      );
    },
  );

  it('accepts the configured upper timeout bound', () => {
    expect(
      loadConfig({
        ANALYTICS_MODE: 'posthog',
        POSTHOG_HOST: 'http://posthog.local.test/',
        POSTHOG_PROJECT_TOKEN: 'phc_fixture',
        ANALYTICS_TIMEOUT_MS: String(MAX_ANALYTICS_TIMEOUT_MS),
      }).analytics,
    ).toEqual({
      mode: 'posthog',
      host: 'http://posthog.local.test',
      projectToken: 'phc_fixture',
      timeoutMs: MAX_ANALYTICS_TIMEOUT_MS,
    });
  });
});
