import { describe, expect, it, vi } from 'vitest';
import {
  createAnalyticsAdapter,
  type AnalyticsAdapter,
  type AnalyticsFetch,
  type AnalyticsFetchInit,
  type AnalyticsFetchResponse,
} from '../src/analytics.js';
import { MultiplayerApp } from '../src/app.js';
import { seedApp } from '../src/seed.js';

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

async function seededAppWith(analytics: AnalyticsAdapter): Promise<MultiplayerApp> {
  const seeded = await seedApp();
  return new MultiplayerApp(await seeded.snapshot(), { ...seeded.adapters, analytics });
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

  it('awaits successful delivery after each mutation and does not recount an idempotent reopen', async () => {
    const payloads: Record<string, unknown>[] = [];
    const context: { app?: MultiplayerApp } = {};
    const fetchAnalytics: AnalyticsFetch = vi.fn(async (_url, request) => {
      const currentApp = context.app;
      expect(currentApp).toBeDefined();
      const payload = JSON.parse(request.body) as Record<string, unknown>;
      const properties = payload.properties as Record<string, unknown>;
      const proposalId = String(properties.proposal_id);
      const proposal = currentApp?.db.proposals.find((item) => item.id === proposalId);
      expect(proposal).toBeDefined();
      if (payload.event === 'proposal created') {
        expect(
          currentApp?.db.proposalOptions.filter((item) => item.proposalId === proposalId),
        ).toHaveLength(2);
      } else if (payload.event === 'poll opened') {
        expect(proposal?.voteOpenedAt).not.toBeNull();
      } else if (payload.event === 'poll vote cast') {
        expect(currentApp?.db.proposalVotes.some((vote) => vote.proposalId === proposalId)).toBe(
          true,
        );
      } else if (payload.event === 'proposal decided') {
        expect(proposal?.status).toBe('DECIDED_APPROVED');
      }
      payloads.push(payload);
      return acceptedResponse;
    });
    const app = await seededAppWith(postHogAnalytics(fetchAnalytics));
    context.app = app;
    const project = await app.getPublicProject('neon-colony', 'usr_bob');

    const proposal = await app.createProposal(
      'usr_bob',
      project.id,
      'Synthetic private title that must not be captured',
      'Synthetic proposal body that must not be captured',
    );
    await app.openVote('usr_bob', proposal.id);
    await app.openVote('usr_bob', proposal.id);
    await app.vote('usr_bob', proposal.id, 'yes');
    await app.decideProposal('usr_bob', proposal.id, true);

    expect(payloads.map((payload) => payload.event)).toEqual([
      'proposal created',
      'poll opened',
      'poll vote cast',
      'proposal decided',
    ]);
    expect(JSON.stringify(payloads)).not.toContain('Synthetic private title');
    expect(JSON.stringify(payloads)).not.toContain('Synthetic proposal body');
    expect(JSON.stringify(payloads)).not.toContain('"yes"');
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
    const fetchAnalytics: AnalyticsFetch = (_url, _request: AnalyticsFetchInit) =>
      new Promise(() => undefined);
    const analytics = postHogAnalytics(fetchAnalytics, 5);
    const app = await seededAppWith(analytics);
    const project = await app.getPublicProject('neon-colony', 'usr_bob');

    const proposal = await app.createProposal(
      'usr_bob',
      project.id,
      'Synthetic timeout proposal',
      'The mutation remains successful.',
    );
    expect(app.db.proposals.some((item) => item.id === proposal.id)).toBe(true);
    expect(app.db.proposalOptions.filter((item) => item.proposalId === proposal.id)).toHaveLength(2);
  });
});
