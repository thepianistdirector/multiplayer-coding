import { describe, expect, it } from 'vitest';
import { handleApi } from '../src/api.ts';
import { authorizeWebSocket } from '../src/auth.ts';
import {
  issueTestLease,
  pairTestRunner,
  platformHeaders,
  sampleManifest,
  testCtx,
  testEnv,
} from './helpers.ts';

const PUBLIC_KEY = 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a';

const ENDPOINTS: Array<{ name: string; request: () => Request }> = [
  {
    name: 'POST /v1/pair/start',
    request: () =>
      new Request('http://edge/v1/pair/start', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'PERSONAL' }),
      }),
  },
  {
    name: 'POST /v1/pair/complete',
    request: () =>
      new Request('http://edge/v1/pair/complete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          code: 'ABCD2345',
          publicKeyHex: PUBLIC_KEY,
          device: { os: 'macos', arch: 'aarch64', runnerVersion: '0.1.0' },
        }),
      }),
  },
  {
    name: 'GET /v1/pair/:id',
    request: () => new Request('http://edge/v1/pair/pairing-1'),
  },
  {
    name: 'POST /v1/runners/:id/heartbeat',
    request: () =>
      new Request('http://edge/v1/runners/runner-1/heartbeat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'ONLINE' }),
      }),
  },
  {
    name: 'GET /v1/runners/:id',
    request: () => new Request('http://edge/v1/runners/runner-1'),
  },
  {
    name: 'POST /v1/leases',
    request: () =>
      new Request('http://edge/v1/leases', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          runnerId: 'runner-1',
          pledgeId: 'pledge-1',
          runId: 'run-1',
          manifest: sampleManifest(),
        }),
      }),
  },
  {
    name: 'POST /v1/leases/:id/claim',
    request: () =>
      new Request('http://edge/v1/leases/lease-1/claim', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          runnerId: 'runner-1',
          token: 'tok',
          manifestDigest: 'deadbeef',
        }),
      }),
  },
  {
    name: 'POST /v1/runs/:id/events',
    request: () =>
      new Request('http://edge/v1/runs/run-1/events', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ runnerId: 'runner-1', events: [] }),
      }),
  },
  {
    name: 'GET /v1/runs/:id/events',
    request: () => new Request('http://edge/v1/runs/run-1/events'),
  },
  {
    name: 'POST /v1/runs/:id/cancel',
    request: () => new Request('http://edge/v1/runs/run-1/cancel', { method: 'POST' }),
  },
];

async function pairRunner(ctx = testCtx()) {
  const started = await handleApi(
    new Request('http://edge/v1/pair/start', {
      method: 'POST',
      headers: platformHeaders(),
      body: JSON.stringify({ kind: 'PERSONAL' }),
    }),
    ctx,
  );
  const startBody = (await started.json()) as { code: string; pairingId: string };
  const completed = await handleApi(
    new Request('http://edge/v1/pair/complete', {
      method: 'POST',
      headers: { authorization: `Bearer ${startBody.code}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        code: startBody.code,
        publicKeyHex: PUBLIC_KEY,
        device: { os: 'macos', arch: 'aarch64', runnerVersion: '0.1.0' },
      }),
    }),
    ctx,
  );
  const pairBody = (await completed.json()) as { runnerId: string; runnerToken: string };
  return { ctx, startBody, pairBody };
}

describe('deny-by-default auth', () => {
  for (const endpoint of ENDPOINTS) {
    it(`${endpoint.name} without Authorization → 401`, async () => {
      const response = await handleApi(endpoint.request(), testCtx());
      expect(response.status).toBe(401);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe('UNAUTHORIZED');
    });

    it(`${endpoint.name} with invalid token → 401`, async () => {
      const request = endpoint.request();
      const headers = new Headers(request.headers);
      headers.set('authorization', 'Bearer not-a-valid-token');
      const response = await handleApi(new Request(request, { headers }), testCtx());
      expect(response.status).toBe(401);
      const body = (await response.json()) as { code: string };
      expect(body.code).toBe('UNAUTHORIZED');
    });
  }

  it('authenticates heartbeat and event POST before parsing malformed JSON bodies', async () => {
    for (const url of [
      'http://edge/v1/runners/runner-1/heartbeat',
      'http://edge/v1/runs/run-1/events',
    ]) {
      for (const headers of [
        { 'content-type': 'application/json' },
        { authorization: 'Bearer invalid-non-empty', 'content-type': 'application/json' },
      ]) {
        const response = await handleApi(
          new Request(url, { method: 'POST', headers, body: '{malformed' }),
          testCtx(),
        );
        expect(response.status).toBe(401);
        expect(await response.json()).toMatchObject({ code: 'UNAUTHORIZED' });
      }
    }
  });

  it('POST /v1/pair/start with platform token uses owner from the authenticated actor, not the body', async () => {
    const ctx = testCtx();
    const started = await handleApi(
      new Request('http://edge/v1/pair/start', {
        method: 'POST',
        headers: platformHeaders('owner-from-token'),
        body: JSON.stringify({ ownerId: 'attacker', kind: 'PERSONAL' }),
      }),
      ctx,
    );
    expect(started.status).toBe(201);
    const startBody = (await started.json()) as { code: string };
    const completed = await handleApi(
      new Request('http://edge/v1/pair/complete', {
        method: 'POST',
        headers: { authorization: `Bearer ${startBody.code}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          code: startBody.code,
          publicKeyHex: PUBLIC_KEY,
          device: { os: 'linux', arch: 'x64', runnerVersion: '0.1.0' },
        }),
      }),
      ctx,
    );
    const pairBody = (await completed.json()) as { credential: { ownerId: string } };
    expect(pairBody.credential.ownerId).toBe('owner-from-token');
  });

  it('POST /v1/pair/complete with a valid pairing-code bearer succeeds', async () => {
    const { pairBody } = await pairRunner();
    expect(pairBody.runnerId).toBeTruthy();
    expect(pairBody.runnerToken).toBeTruthy();
  });

  it('GET /v1/pair/:id with platform token succeeds', async () => {
    const { ctx, startBody } = await pairRunner();
    const response = await handleApi(
      new Request(`http://edge/v1/pair/${startBody.pairingId}`, { headers: platformHeaders() }),
      ctx,
    );
    expect(response.status).toBe(200);
  });

  it('runner heartbeat/claim/own-run events and platform cancellation succeed', async () => {
    const { ctx, pairBody } = await pairRunner();
    const runnerAuth = {
      authorization: `Bearer ${pairBody.runnerToken}`,
      'content-type': 'application/json',
    };

    const beat = await handleApi(
      new Request(`http://edge/v1/runners/${pairBody.runnerId}/heartbeat`, {
        method: 'POST',
        headers: runnerAuth,
        body: JSON.stringify({ status: 'ONLINE' }),
      }),
      ctx,
    );
    expect(beat.status).toBe(200);

    const issued = await handleApi(
      new Request('http://edge/v1/leases', {
        method: 'POST',
        headers: platformHeaders(),
        body: JSON.stringify({
          runnerId: pairBody.runnerId,
          pledgeId: 'pledge-1',
          runId: 'run-auth',
          manifest: sampleManifest(),
        }),
      }),
      ctx,
    );
    expect(issued.status).toBe(201);
    const lease = (await issued.json()) as { leaseId: string; token: string; manifestDigest: string };

    const claimed = await handleApi(
      new Request(`http://edge/v1/leases/${lease.leaseId}/claim`, {
        method: 'POST',
        headers: runnerAuth,
        body: JSON.stringify({
          runnerId: pairBody.runnerId,
          token: lease.token,
          manifestDigest: lease.manifestDigest,
        }),
      }),
      ctx,
    );
    expect(claimed.status).toBe(200);

    const posted = await handleApi(
      new Request('http://edge/v1/runs/run-auth/events', {
        method: 'POST',
        headers: runnerAuth,
        body: JSON.stringify({ runnerId: pairBody.runnerId, events: [] }),
      }),
      ctx,
    );
    expect(posted.status).toBe(200);

    const listed = await handleApi(
      new Request('http://edge/v1/runs/run-auth/events', { headers: { authorization: runnerAuth.authorization } }),
      ctx,
    );
    expect(listed.status).toBe(200);

    const cancelled = await handleApi(
      new Request('http://edge/v1/runs/run-auth/cancel', {
        method: 'POST',
        headers: platformHeaders(),
      }),
      ctx,
    );
    expect(cancelled.status).toBe(200);
  });

  it('GET /v1/runners/:id succeeds with a valid platform token', async () => {
    const { ctx, pairBody } = await pairRunner();
    const response = await handleApi(
      new Request(`http://edge/v1/runners/${pairBody.runnerId}`, { headers: platformHeaders() }),
      ctx,
    );
    expect(response.status).toBe(200);
  });

  it('WS ?runId= and ?runnerId= reject missing and invalid bearers', async () => {
    const { ctx, pairBody } = await pairRunner();
    await issueTestLease(ctx, {
      runnerId: pairBody.runnerId,
      runnerToken: pairBody.runnerToken,
      runId: 'run-1',
    });
    await expect(
      authorizeWebSocket(new Request('http://edge/?runId=run-1'), ctx.env, ctx.store),
    ).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
    await expect(
      authorizeWebSocket(
        new Request('http://edge/?runId=run-1', { headers: { authorization: 'Bearer nope' } }),
        ctx.env,
        ctx.store,
      ),
    ).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
    await expect(
      authorizeWebSocket(new Request('http://edge/?runnerId=runner-1'), ctx.env, ctx.store),
    ).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });

    const viewer = await authorizeWebSocket(
      new Request('http://edge/?runId=run-1', { headers: platformHeaders() }),
      ctx.env,
      ctx.store,
    );
    expect(viewer.kind).toBe('platform');

    const runner = await authorizeWebSocket(
      new Request(`http://edge/?runnerId=${pairBody.runnerId}`, {
        headers: { authorization: `Bearer ${pairBody.runnerToken}` },
      }),
      ctx.env,
      ctx.store,
    );
    expect(runner.kind).toBe('runner');
    expect(runner.runnerId).toBe(pairBody.runnerId);
  });

  it('runner credentials are confined to their own runner and lease-bound runs', async () => {
    const ctx = testCtx();
    const { pairBody: runnerA } = await pairTestRunner(ctx, 'owner-a');
    const { pairBody: runnerB } = await pairTestRunner(ctx, 'owner-b');
    await issueTestLease(ctx, {
      runnerId: runnerA.runnerId,
      runnerToken: runnerA.runnerToken,
      runId: 'run-a',
      projectId: 'project-a',
    });
    const { lease: leaseB } = await issueTestLease(ctx, {
      runnerId: runnerB.runnerId,
      runnerToken: runnerB.runnerToken,
      runId: 'run-b',
      projectId: 'project-b',
    });
    const runnerAHeaders = {
      authorization: `Bearer ${runnerA.runnerToken}`,
      'content-type': 'application/json',
    };

    const posted = await handleApi(
      new Request('http://edge/v1/runs/run-b/events', {
        method: 'POST',
        headers: runnerAHeaders,
        body: JSON.stringify({
          runnerId: runnerB.runnerId,
          events: [
            {
              protocolVersion: 1,
              eventId: 'cross-run',
              type: 'checkpoint',
              projectId: 'project-b',
              occurredAt: '2026-01-01T00:00:00Z',
              traceId: 'cross-run',
              payload: {},
            },
          ],
        }),
      }),
      ctx,
    );
    expect(posted.status).toBe(404);
    expect(ctx.runs.has('run-b')).toBe(false);

    const listed = await handleApi(
      new Request('http://edge/v1/runs/run-b/events', { headers: runnerAHeaders }),
      ctx,
    );
    expect(listed.status).toBe(404);

    const cancelled = await handleApi(
      new Request('http://edge/v1/runs/run-b/cancel', {
        method: 'POST',
        headers: runnerAHeaders,
      }),
      ctx,
    );
    expect(cancelled.status).toBe(401);
    expect(ctx.store.runCancels.has('run-b')).toBe(false);

    const claimed = await handleApi(
      new Request(`http://edge/v1/leases/${leaseB.leaseId}/claim`, {
        method: 'POST',
        headers: runnerAHeaders,
        body: JSON.stringify({
          runnerId: runnerB.runnerId,
          token: leaseB.token,
          manifestDigest: leaseB.manifestDigest,
        }),
      }),
      ctx,
    );
    expect(claimed.status).toBe(403);
    expect(ctx.store.getLease(leaseB.leaseId)?.claimed).toBe(true);

    await expect(
      authorizeWebSocket(
        new Request('http://edge/?runId=run-b', { headers: runnerAHeaders }),
        ctx.env,
        ctx.store,
      ),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    const ownRunSocket = await authorizeWebSocket(
      new Request('http://edge/?runId=run-a', { headers: runnerAHeaders }),
      ctx.env,
      ctx.store,
    );
    expect(ownRunSocket.channel).toMatchObject({
      kind: 'run',
      runId: 'run-a',
      runnerId: runnerA.runnerId,
      projectId: 'project-a',
    });
    await expect(
      authorizeWebSocket(
        new Request(`http://edge/?runnerId=${runnerB.runnerId}`, { headers: runnerAHeaders }),
        ctx.env,
        ctx.store,
      ),
    ).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
    await expect(
      authorizeWebSocket(
        new Request(`http://edge/?runnerId=${runnerA.runnerId}&runId=run-a`, {
          headers: runnerAHeaders,
        }),
        ctx.env,
        ctx.store,
      ),
    ).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
  });

  it('keeps paused heartbeat observable while revoked and paused credentials stay out of authority paths', async () => {
    const ctx = testCtx();
    const { pairBody: runner } = await pairTestRunner(ctx, 'owner-paused');
    const { lease: pendingLease } = await issueTestLease(ctx, {
      runnerId: runner.runnerId,
      runId: 'run-pending',
      claim: false,
    });
    await issueTestLease(ctx, {
      runnerId: runner.runnerId,
      runnerToken: runner.runnerToken,
      runId: 'run-active',
    });
    const headers = {
      authorization: `Bearer ${runner.runnerToken}`,
      'content-type': 'application/json',
    };
    const cancelled = await handleApi(
      new Request('http://edge/v1/runs/run-active/cancel', {
        method: 'POST',
        headers: platformHeaders(),
      }),
      ctx,
    );
    expect(cancelled.status).toBe(200);

    const runnerRecord = ctx.store.getRunner(runner.runnerId);
    if (!runnerRecord) {
      throw new Error('missing runner');
    }
    runnerRecord.status = 'DEGRADED';
    runnerRecord.paused = true;
    ctx.store.putRunner(runnerRecord);

    const pausedHeartbeat = await handleApi(
      new Request(`http://edge/v1/runners/${runner.runnerId}/heartbeat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ status: 'ONLINE' }),
      }),
      ctx,
    );
    expect(pausedHeartbeat.status).toBe(200);
    expect(await pausedHeartbeat.json()).toMatchObject({
      pendingLeases: [],
      cancelRequests: ['run-active'],
    });
    expect(ctx.store.getRunner(runner.runnerId)?.status).toBe('DEGRADED');

    const pausedPost = await handleApi(
      new Request('http://edge/v1/runs/run-active/events', {
        method: 'POST',
        headers,
        body: JSON.stringify({ events: [] }),
      }),
      ctx,
    );
    expect(pausedPost.status).toBe(401);
    expect(
      (
        await handleApi(
          new Request('http://edge/v1/runs/run-active/events', { headers }),
          ctx,
        )
      ).status,
    ).toBe(401);
    await expect(
      authorizeWebSocket(
        new Request('http://edge/?runId=run-active', { headers }),
        ctx.env,
        ctx.store,
      ),
    ).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
    await expect(
      authorizeWebSocket(
        new Request(`http://edge/?runnerId=${runner.runnerId}`, { headers }),
        ctx.env,
        ctx.store,
      ),
    ).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
    const pausedClaim = await handleApi(
      new Request(`http://edge/v1/leases/${pendingLease.leaseId}/claim`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          token: pendingLease.token,
          manifestDigest: pendingLease.manifestDigest,
        }),
      }),
      ctx,
    );
    expect(pausedClaim.status).toBe(401);
    expect(ctx.store.getLease(pendingLease.leaseId)?.claimed).toBe(false);

    runnerRecord.paused = false;
    runnerRecord.status = 'ONLINE';
    ctx.store.putRunner(runnerRecord);
    for (const forbiddenStatus of ['BUSY', 'PAIRING', 'REVOKED', 'UPDATE_REQUIRED'] as const) {
      const response = await handleApi(
        new Request(`http://edge/v1/runners/${runner.runnerId}/heartbeat`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ status: forbiddenStatus }),
        }),
        ctx,
      );
      expect(response.status).toBe(400);
      expect(ctx.store.getRunner(runner.runnerId)?.status).toBe('ONLINE');
    }

    runnerRecord.status = 'REVOKED';
    ctx.store.putRunner(runnerRecord);
    const selfUnrevoke = await handleApi(
      new Request(`http://edge/v1/runners/${runner.runnerId}/heartbeat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ status: 'ONLINE' }),
      }),
      ctx,
    );
    expect(selfUnrevoke.status).toBe(401);
    expect(ctx.store.getRunner(runner.runnerId)?.status).toBe('REVOKED');
    expect(
      (
        await handleApi(
          new Request('http://edge/v1/runs/run-active/events', { headers }),
          ctx,
        )
      ).status,
    ).toBe(401);
    await expect(
      authorizeWebSocket(
        new Request(`http://edge/?runnerId=${runner.runnerId}`, { headers }),
        ctx.env,
        ctx.store,
      ),
    ).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
  });

  it('keeps PAIRING and UPDATE_REQUIRED sticky across heartbeat telemetry', async () => {
    const ctx = testCtx();
    const { pairBody: runner } = await pairTestRunner(ctx, 'owner-control-status');
    const headers = {
      authorization: `Bearer ${runner.runnerToken}`,
      'content-type': 'application/json',
    };
    const runnerRecord = ctx.store.getRunner(runner.runnerId);
    if (!runnerRecord) {
      throw new Error('missing runner');
    }

    runnerRecord.status = 'OFFLINE';
    ctx.store.putRunner(runnerRecord);
    const online = await handleApi(
      new Request(`http://edge/v1/runners/${runner.runnerId}/heartbeat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ status: 'ONLINE' }),
      }),
      ctx,
    );
    expect(online.status).toBe(200);
    expect(ctx.store.getRunner(runner.runnerId)?.status).toBe('ONLINE');

    for (const stickyStatus of ['PAIRING', 'UPDATE_REQUIRED'] as const) {
      runnerRecord.status = stickyStatus;
      runnerRecord.lastSeenAt = '2026-01-01T00:00:00.000Z';
      ctx.store.putRunner(runnerRecord);
      const response = await handleApi(
        new Request(`http://edge/v1/runners/${runner.runnerId}/heartbeat`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ status: 'DEGRADED' }),
        }),
        ctx,
      );
      expect(response.status).toBe(200);
      expect(ctx.store.getRunner(runner.runnerId)?.status).toBe(stickyStatus);
      expect(ctx.store.getRunner(runner.runnerId)?.lastSeenAt).not.toBe(
        '2026-01-01T00:00:00.000Z',
      );
    }
  });

  it('keeps BUSY sticky during active work, then releases and delivers pending work after expiry', async () => {
    const ctx = testCtx();
    const { pairBody: runner } = await pairTestRunner(ctx, 'owner-busy-lifecycle');
    const { lease: active } = await issueTestLease(ctx, {
      runnerId: runner.runnerId,
      runId: 'run-active-busy',
      claim: false,
    });
    const { lease: later } = await issueTestLease(ctx, {
      runnerId: runner.runnerId,
      runId: 'run-later',
      claim: false,
    });
    const headers = {
      authorization: `Bearer ${runner.runnerToken}`,
      'content-type': 'application/json',
    };
    const runnerRecord = ctx.store.getRunner(runner.runnerId);
    if (!runnerRecord) {
      throw new Error('missing runner');
    }
    runnerRecord.status = 'OFFLINE';
    ctx.store.putRunner(runnerRecord);
    const offlineHeartbeat = await handleApi(
      new Request(`http://edge/v1/runners/${runner.runnerId}/heartbeat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({}),
      }),
      ctx,
    );
    expect(await offlineHeartbeat.json()).toMatchObject({ pendingLeases: [] });

    runnerRecord.status = 'ONLINE';
    ctx.store.putRunner(runnerRecord);
    const claimed = await handleApi(
      new Request(`http://edge/v1/leases/${active.leaseId}/claim`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ token: active.token, manifestDigest: active.manifestDigest }),
      }),
      ctx,
    );
    expect(claimed.status).toBe(200);
    expect(ctx.store.getRunner(runner.runnerId)?.status).toBe('BUSY');

    const activeHeartbeat = await handleApi(
      new Request(`http://edge/v1/runners/${runner.runnerId}/heartbeat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ status: 'ONLINE' }),
      }),
      ctx,
    );
    expect(await activeHeartbeat.json()).toMatchObject({ pendingLeases: [] });
    expect(ctx.store.getRunner(runner.runnerId)?.status).toBe('BUSY');

    const activeRecord = ctx.store.getLease(active.leaseId);
    if (!activeRecord) {
      throw new Error('missing active lease');
    }
    activeRecord.expiresAt = new Date(Date.now() - 1).toISOString();
    ctx.store.putLease(activeRecord);
    const releasedHeartbeat = await handleApi(
      new Request(`http://edge/v1/runners/${runner.runnerId}/heartbeat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ status: 'ONLINE' }),
      }),
      ctx,
    );
    expect(releasedHeartbeat.status).toBe(200);
    const releasedBody = (await releasedHeartbeat.json()) as {
      pendingLeases: Array<{ leaseId: string; token?: string }>;
    };
    expect(ctx.store.getRunner(runner.runnerId)?.status).toBe('ONLINE');
    expect(releasedBody.pendingLeases).toHaveLength(1);
    expect(releasedBody.pendingLeases[0]).toMatchObject({ leaseId: later.leaseId });
    expect(releasedBody.pendingLeases[0]?.token).toBe(later.token);

    const laterClaim = await handleApi(
      new Request(`http://edge/v1/leases/${later.leaseId}/claim`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ token: later.token, manifestDigest: later.manifestDigest }),
      }),
      ctx,
    );
    expect(laterClaim.status).toBe(200);
    expect(ctx.store.getRunner(runner.runnerId)?.status).toBe('BUSY');
  });

  it('POST /v1/leases without PLATFORM_API_TOKEN configured still returns 401', async () => {
    const ctx = testCtx({ env: testEnv({ PLATFORM_API_TOKEN: '' }) });
    const response = await handleApi(
      new Request('http://edge/v1/leases', {
        method: 'POST',
        headers: { authorization: 'Bearer test-platform-token', 'content-type': 'application/json' },
        body: JSON.stringify({
          runnerId: 'runner-1',
          pledgeId: 'p',
          runId: 'r',
          manifest: sampleManifest(),
        }),
      }),
      ctx,
    );
    expect(response.status).toBe(401);
  });
});
