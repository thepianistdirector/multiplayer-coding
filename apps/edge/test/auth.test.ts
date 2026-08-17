import { describe, expect, it } from 'vitest';
import { handleApi } from '../src/api.ts';
import { authorizeWebSocket } from '../src/auth.ts';
import { platformHeaders, sampleManifest, testCtx, testEnv } from './helpers.ts';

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

  it('POST heartbeat / claim / events and GET events / cancel succeed with a valid runner token', async () => {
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
        headers: { authorization: runnerAuth.authorization },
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
