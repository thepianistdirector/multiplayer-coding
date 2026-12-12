import { createSeededHistoryApp } from './helpers/history/app.js';
import { describe, expect, it, vi } from 'vitest';
import {
  createAnalyticsAdapter,
  type AnalyticsAdapter,
  type AnalyticsFetch,
  type AnalyticsFetchResponse,
} from '../src/analytics.js';
import { defaultAdapters } from '../src/app.js';
import { testQuery } from './helpers/test-app';

const acceptedResponse = { ok: true, status: 202 };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function postHogAnalytics(fetchAnalytics: AnalyticsFetch, timeoutMs = 50): AnalyticsAdapter {
  return createAnalyticsAdapter({
    mode: 'posthog',
    host: 'https://eu.i.posthog.com/',
    projectToken: 'phc_synthetic_project_token',
    fetch: fetchAnalytics,
    timeoutMs,
    now: () => new Date('2026-09-04T18:00:00.000Z'),
  });
}

describe('poll analytics', () => {
  it('is disabled by default and performs no delivery', async () => {
    const analytics = createAnalyticsAdapter();

    await expect(
      analytics.capture({
        event: 'poll opened',
        distinctId: 'usr_synthetic',
        properties: { project_id: 'prj_synthetic', proposal_id: 'prp_synthetic' },
      }),
    ).resolves.toEqual({ status: 'disabled' });
  });

  it('sends the PostHog capture envelope without allowing properties to replace it', async () => {
    const fetchAnalytics: AnalyticsFetch = vi.fn(async () => acceptedResponse);
    const analytics = postHogAnalytics(fetchAnalytics);

    await expect(
      analytics.capture({
        event: 'proposal created',
        distinctId: 'usr_synthetic',
        properties: {
          project_id: 'prj_synthetic',
          proposal_id: 'prp_synthetic',
          poll_mode: 'SNAPSHOT_WEIGHTED',
          option_count: 2,
          api_key: 'property_api_key',
          distinct_id: 'property_distinct_id',
          event: 'property event',
          timestamp: 'property timestamp',
        },
      }),
    ).resolves.toEqual({ status: 'accepted', httpStatus: 202 });

    expect(fetchAnalytics).toHaveBeenCalledOnce();
    const [url, request] = vi.mocked(fetchAnalytics).mock.calls[0]!;
    expect(url).toBe('https://eu.i.posthog.com/i/v0/e/');
    expect(request).toMatchObject({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    expect(JSON.parse(request.body)).toEqual({
      api_key: 'phc_synthetic_project_token',
      distinct_id: 'usr_synthetic',
      event: 'proposal created',
      properties: {
        project_id: 'prj_synthetic',
        proposal_id: 'prp_synthetic',
        poll_mode: 'SNAPSHOT_WEIGHTED',
        option_count: 2,
      },
      timestamp: '2026-09-04T18:00:00.000Z',
    });
  });

  it('reports a non-2xx provider response without throwing', async () => {
    const analytics = postHogAnalytics(async () => ({ ok: false, status: 503 }));

    await expect(
      analytics.capture({
        event: 'poll vote cast',
        distinctId: 'usr_synthetic',
        properties: { project_id: 'prj_synthetic', proposal_id: 'prp_synthetic' },
      }),
    ).resolves.toEqual({ status: 'failed', reason: 'provider', httpStatus: 503 });
  });

  it('settles on timeout when fetch ignores abort and safely handles late completion', async () => {
    const lateResponse = deferred<AnalyticsFetchResponse>();
    const requestContext: { signal?: AbortSignal } = {};
    const responseAnalytics = postHogAnalytics(
      (_url, request) => {
        requestContext.signal = request.signal;
        return lateResponse.promise;
      },
      5,
    );

    await expect(
      responseAnalytics.capture({
        event: 'poll opened',
        distinctId: 'usr_synthetic',
        properties: { project_id: 'prj_synthetic', proposal_id: 'prp_late_response' },
      }),
    ).resolves.toEqual({ status: 'failed', reason: 'timeout' });
    expect(requestContext.signal?.aborted).toBe(true);
    lateResponse.resolve(acceptedResponse);

    const lateRejection = deferred<AnalyticsFetchResponse>();
    const rejectionAnalytics = postHogAnalytics(() => lateRejection.promise, 5);
    await expect(
      rejectionAnalytics.capture({
        event: 'poll opened',
        distinctId: 'usr_synthetic',
        properties: { project_id: 'prj_synthetic', proposal_id: 'prp_late_rejection' },
      }),
    ).resolves.toEqual({ status: 'failed', reason: 'timeout' });
    lateRejection.reject(new Error('synthetic late rejection'));
    await Promise.resolve();
  });

  it('returns a successful mutation after a non-cooperative delivery times out', async () => {
    const analytics = postHogAnalytics(() => new Promise(() => undefined), 5);
    const app = await createSeededHistoryApp({ adapters: { ...defaultAdapters(), analytics } });
    const project = await app.getPublicProject('neon-colony', 'usr_bob');

    const proposal = await app.createProposal(
      'usr_bob',
      project.id,
      'Synthetic timeout proposal',
      'The mutation remains successful.',
    );
    const options = await testQuery('SELECT 1 FROM proposal_options WHERE proposal_id = $1', [proposal.id]);
    expect(options).toHaveLength(2);
  });
});
