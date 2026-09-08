import { describe, expect, it } from 'vitest';
import { handleApi } from '../src/api.ts';
import { authorizeWebSocket } from '../src/auth.ts';
import { MOCK_PLATFORM_PUBLIC_KEY_HEX } from '../src/crypto.ts';
import edgeWorker, { PairingHub, socketTag } from '../src/index.ts';
import type { Env } from '../src/types.ts';
import {
  issueTestLease,
  pairTestRunner,
  platformHeaders,
  sampleManifest,
  testCtx,
  testEnv,
} from './helpers.ts';

const SECOND_SIGNING_SEED = '4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb';
const SECOND_SIGNING_PUBLIC_KEY =
  '3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c';

function asWorkerEnv(env: ReturnType<typeof testEnv>): Env {
  const namespace = {} as DurableObjectNamespace;
  return {
    ...env,
    PAIRING_HUB: namespace,
    RUNNER_GATEWAY: namespace,
    RUN_ROOM: namespace,
    APP_NAME: 'MULTIPLAYER',
    PROTOCOL_VERSION: '1',
  } as Env;
}

describe('edge signing readiness', () => {
  it('reports healthy through both entry points when the configured pair can sign and verify', async () => {
    const env = testEnv({
      MOCK_PLATFORM_SEED_HEX: SECOND_SIGNING_SEED,
      MOCK_PLATFORM_PUBLIC_KEY_HEX: SECOND_SIGNING_PUBLIC_KEY,
    });
    const ctx = testCtx({ env });

    const apiHealth = await handleApi(new Request('http://edge/health'), ctx);
    const workerHealth = await edgeWorker.fetch(
      new Request('http://edge/health'),
      asWorkerEnv(env),
    );

    expect(apiHealth.status).toBe(200);
    expect(workerHealth.status).toBe(200);
    expect(ctx.store.allLeases()).toEqual([]);
    expect(ctx.store.leaseTokens.size).toBe(0);
  });

  it('reports unavailable through both entry points when configured keys do not match', async () => {
    const env = testEnv({
      MOCK_PLATFORM_SEED_HEX: SECOND_SIGNING_SEED,
      MOCK_PLATFORM_PUBLIC_KEY_HEX,
    });
    const ctx = testCtx({ env });

    const apiHealth = await handleApi(new Request('http://edge/health'), ctx);
    const workerHealth = await edgeWorker.fetch(
      new Request('http://edge/health'),
      asWorkerEnv(env),
    );

    expect(apiHealth.status).toBe(503);
    expect(workerHealth.status).toBe(503);
    await expect(apiHealth.json()).resolves.toMatchObject({ code: 'UNAVAILABLE' });
    await expect(workerHealth.json()).resolves.toMatchObject({ code: 'UNAVAILABLE' });
    expect(ctx.store.allLeases()).toEqual([]);
    expect(ctx.store.leaseTokens.size).toBe(0);
  });
});

describe('edge API', () => {
  it('pairs, heartbeats, issues a lease, claims once, ingests events, and cancels on one store', async () => {
    const ctx = testCtx();
    const platform = platformHeaders();

    const started = await handleApi(
      new Request('http://edge/v1/pair/start', {
        method: 'POST',
        headers: platform,
        body: JSON.stringify({ ownerId: 'attacker', kind: 'PERSONAL' }),
      }),
      ctx,
    );
    expect(started.status).toBe(201);
    const startBody = (await started.json()) as { code: string; pairingId: string };

    const completed = await handleApi(
      new Request('http://edge/v1/pair/complete', {
        method: 'POST',
        headers: { authorization: `Bearer ${startBody.code}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          code: startBody.code,
          publicKeyHex: 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a',
          device: { os: 'macos', arch: 'aarch64', runnerVersion: '0.1.0' },
        }),
      }),
      ctx,
    );
    const pairBody = (await completed.json()) as {
      runnerId: string;
      runnerToken: string;
      credential: { ownerId: string };
    };
    expect(pairBody.credential.ownerId).toBe('user-1');
    const auth = { authorization: `Bearer ${pairBody.runnerToken}` };

    const beat = await handleApi(
      new Request(`http://edge/v1/runners/${pairBody.runnerId}/heartbeat`, {
        method: 'POST',
        headers: { ...auth, 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'ONLINE' }),
      }),
      ctx,
    );
    expect(beat.status).toBe(200);

    const issued = await handleApi(
      new Request('http://edge/v1/leases', {
        method: 'POST',
        headers: platform,
        body: JSON.stringify({
          runnerId: pairBody.runnerId,
          pledgeId: 'pledge-1',
          runId: 'run-1',
          manifest: sampleManifest(),
        }),
      }),
      ctx,
    );
    expect(issued.status).toBe(201);
    const leaseBody = (await issued.json()) as {
      token: string;
      leaseId: string;
      manifestDigest: string;
    };
    expect(leaseBody.token).toBeTruthy();
    expect(JSON.stringify(leaseBody)).not.toContain('tokenHash');

    const pendingBeat = await handleApi(
      new Request(`http://edge/v1/runners/${pairBody.runnerId}/heartbeat`, {
        method: 'POST',
        headers: { ...auth, 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'ONLINE' }),
      }),
      ctx,
    );
    const pendingBody = (await pendingBeat.json()) as {
      pendingLeases: Array<Record<string, unknown>>;
    };
    expect(pendingBody.pendingLeases).toHaveLength(1);
    expect(pendingBody.pendingLeases[0]?.leaseId).toBe(leaseBody.leaseId);
    expect(pendingBody.pendingLeases[0]?.token).toBe(leaseBody.token);
    expect(JSON.stringify(pendingBody)).not.toContain('tokenHash');
    expect(pendingBody.pendingLeases[0]?.lease).toBeUndefined();

    const claimed = await handleApi(
      new Request(`http://edge/v1/leases/${leaseBody.leaseId}/claim`, {
        method: 'POST',
        headers: { ...auth, 'content-type': 'application/json' },
        body: JSON.stringify({
          runnerId: pairBody.runnerId,
          token: leaseBody.token,
          manifestDigest: leaseBody.manifestDigest,
        }),
      }),
      ctx,
    );
    expect(claimed.status).toBe(200);

    const replay = await handleApi(
      new Request(`http://edge/v1/leases/${leaseBody.leaseId}/claim`, {
        method: 'POST',
        headers: { ...auth, 'content-type': 'application/json' },
        body: JSON.stringify({
          runnerId: pairBody.runnerId,
          token: leaseBody.token,
          manifestDigest: leaseBody.manifestDigest,
        }),
      }),
      ctx,
    );
    expect(replay.status).toBe(200);

    const events = await handleApi(
      new Request('http://edge/v1/runs/run-1/events', {
        method: 'POST',
        headers: { ...auth, 'content-type': 'application/json' },
        body: JSON.stringify({
          runnerId: pairBody.runnerId,
          projectId: sampleManifest().projectId,
          events: [
            {
              protocolVersion: 1,
              eventId: 'e1',
              type: 'draft_pr_created',
              projectId: sampleManifest().projectId,
              occurredAt: '2026-01-01T00:00:00Z',
              traceId: 't',
              payload: { draft: true, merged: false },
            },
          ],
        }),
      }),
      ctx,
    );
    expect(events.status).toBe(200);

    const cancelled = await handleApi(
      new Request('http://edge/v1/runs/run-1/cancel', {
        method: 'POST',
        headers: platform,
      }),
      ctx,
    );
    expect(cancelled.status).toBe(200);
    const listed = await handleApi(
      new Request('http://edge/v1/runs/run-1/events', { headers: auth }),
      ctx,
    );
    const listedBody = (await listed.json()) as { cancelRequested: boolean; events: unknown[] };
    expect(listedBody.cancelRequested).toBe(true);
    expect(listedBody.events).toHaveLength(1);
  });

  it('ignores claim-body lease substitutions and accepts only the server-stored manifest digest', async () => {
    const ctx = testCtx();
    const { pairBody } = await pairTestRunner(ctx, 'owner-immutable-claim');
    const { lease } = await issueTestLease(ctx, {
      runnerId: pairBody.runnerId,
      runId: 'run-immutable-claim',
      claim: false,
    });
    const before = ctx.store.getLease(lease.leaseId);
    if (!before) throw new Error('missing immutable claim fixture');
    const originalManifest = structuredClone(before.signedManifest);
    const headers = {
      authorization: `Bearer ${pairBody.runnerToken}`,
      'content-type': 'application/json',
    };
    const substitutedFields = {
      runnerId: pairBody.runnerId,
      taskRevisionId: '99999999-9999-4999-8999-999999999999',
      signedManifest: {
        ...originalManifest,
        payload: {
          ...originalManifest.payload,
          taskRevisionId: '99999999-9999-4999-8999-999999999999',
        },
        signatureHex: '00'.repeat(64),
      },
    };

    const wrongDigest = await handleApi(
      new Request(`http://edge/v1/leases/${lease.leaseId}/claim`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          token: lease.token,
          manifestDigest: 'f'.repeat(64),
          ...substitutedFields,
        }),
      }),
      ctx,
    );
    expect(wrongDigest.status).toBe(409);
    expect(ctx.store.getLease(lease.leaseId)?.claimed).toBe(false);
    expect(ctx.store.getLease(lease.leaseId)?.signedManifest).toEqual(originalManifest);

    const claimed = await handleApi(
      new Request(`http://edge/v1/leases/${lease.leaseId}/claim`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          token: lease.token,
          manifestDigest: lease.manifestDigest,
          ...substitutedFields,
        }),
      }),
      ctx,
    );
    expect(claimed.status).toBe(200);
    const stored = ctx.store.getLease(lease.leaseId);
    expect(stored?.claimed).toBe(true);
    expect(stored?.signedManifest).toEqual(originalManifest);
    expect(stored?.runId).toBe('run-immutable-claim');
    expect(stored?.manifestDigest).toBe(lease.manifestDigest);
  });

  it('filters platform cancellation requests to the runner bound by the persisted lease', async () => {
    const ctx = testCtx();
    const { pairBody: runnerA } = await pairTestRunner(ctx, 'owner-a');
    const { pairBody: runnerB } = await pairTestRunner(ctx, 'owner-b');
    await issueTestLease(ctx, {
      runnerId: runnerA.runnerId,
      runnerToken: runnerA.runnerToken,
      runId: 'run-a',
    });
    await issueTestLease(ctx, {
      runnerId: runnerB.runnerId,
      runnerToken: runnerB.runnerToken,
      runId: 'run-b',
    });

    const platformRead = await handleApi(
      new Request('http://edge/v1/runs/run-b/events', { headers: platformHeaders() }),
      ctx,
    );
    expect(platformRead.status).toBe(200);

    const cancelled = await handleApi(
      new Request('http://edge/v1/runs/run-b/cancel', {
        method: 'POST',
        headers: platformHeaders(),
      }),
      ctx,
    );
    expect(cancelled.status).toBe(200);

    const heartbeat = async (runnerId: string, token: string) => {
      const response = await handleApi(
        new Request(`http://edge/v1/runners/${runnerId}/heartbeat`, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ status: 'ONLINE' }),
        }),
        ctx,
      );
      return (await response.json()) as { cancelRequests: string[] };
    };

    expect((await heartbeat(runnerA.runnerId, runnerA.runnerToken)).cancelRequests).toEqual([]);
    expect((await heartbeat(runnerB.runnerId, runnerB.runnerToken)).cancelRequests).toEqual(['run-b']);
  });

  it('stores payload identities only under the lease-derived run binding, including omitted identities', async () => {
    const ctx = testCtx();
    const { pairBody: runner } = await pairTestRunner(ctx, 'owner-a');
    await issueTestLease(ctx, {
      runnerId: runner.runnerId,
      runnerToken: runner.runnerToken,
      runId: 'run-authorized',
      projectId: 'project-authorized',
    });
    const headers = {
      authorization: `Bearer ${runner.runnerToken}`,
      'content-type': 'application/json',
    };
    const response = await handleApi(
      new Request('http://edge/v1/runs/run-authorized/events', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          runnerId: 'runner-attacker',
          projectId: 'project-attacker',
          events: [
            {
              protocolVersion: 1,
              eventId: 'event-spoofed',
              type: 'checkpoint',
              projectId: 'project-attacker',
              runId: 'run-attacker',
              runnerId: 'runner-attacker',
              occurredAt: '2026-01-01T00:00:00Z',
              traceId: 'trace-1',
              payload: {},
            },
            {
              protocolVersion: 1,
              eventId: 'event-omitted',
              type: 'checkpoint',
              occurredAt: '2026-01-01T00:00:01Z',
              traceId: 'trace-2',
              payload: {},
            },
          ],
        }),
      }),
      ctx,
    );
    expect(response.status).toBe(200);

    const state = ctx.runs.get('run-authorized');
    expect(state?.events).toHaveLength(2);
    for (const event of state?.events ?? []) {
      expect(event.projectId).toBe('project-authorized');
      expect(event.runId).toBe('run-authorized');
      expect(event.runnerId).toBe(runner.runnerId);
    }
    expect(ctx.runs.has('run-attacker')).toBe(false);
  });

  it('allows only one active claimed lease per run through concurrent API issuance', async () => {
    const ctx = testCtx();
    const { pairBody: runner } = await pairTestRunner(ctx, 'owner-one-run');
    const leaseBody = {
      runnerId: runner.runnerId,
      pledgeId: 'pledge-one-run',
      runId: 'run-one-active',
      manifest: sampleManifest(),
    };
    const issue = () =>
      handleApi(
        new Request('http://edge/v1/leases', {
          method: 'POST',
          headers: platformHeaders(),
          body: JSON.stringify(leaseBody),
        }),
        ctx,
      );
    const responses = await Promise.all([issue(), issue()]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    const issuedResponse = responses.find((response) => response.status === 201);
    if (!issuedResponse) {
      throw new Error('missing successful issuance');
    }
    const issued = (await issuedResponse.json()) as {
      leaseId: string;
      token: string;
      manifestDigest: string;
    };
    const claimed = await handleApi(
      new Request(`http://edge/v1/leases/${issued.leaseId}/claim`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${runner.runnerToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ token: issued.token, manifestDigest: issued.manifestDigest }),
      }),
      ctx,
    );
    expect(claimed.status).toBe(200);
    expect(ctx.store.allLeases().filter((lease) => lease.runId === leaseBody.runId)).toHaveLength(1);
    expect(
      ctx.store
        .allLeases()
        .filter((lease) => lease.runId === leaseBody.runId && lease.claimed && !lease.revoked),
    ).toHaveLength(1);
  });

  it('fails closed for missing or conflicting run leases without creating RunState', async () => {
    const ctx = testCtx();
    const { pairBody: runnerA } = await pairTestRunner(ctx, 'owner-a');
    const { pairBody: runnerB } = await pairTestRunner(ctx, 'owner-b');
    const headers = {
      authorization: `Bearer ${runnerA.runnerToken}`,
      'content-type': 'application/json',
    };
    const postEmpty = (runId: string) =>
      handleApi(
        new Request(`http://edge/v1/runs/${runId}/events`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ events: [] }),
        }),
        ctx,
      );

    const missing = await postEmpty('run-missing');
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ code: 'NOT_FOUND' });
    expect(ctx.runs.has('run-missing')).toBe(false);

    const { lease: currentLease } = await issueTestLease(ctx, {
      runnerId: runnerA.runnerId,
      runnerToken: runnerA.runnerToken,
      runId: 'run-conflict',
      projectId: 'project-a',
    });
    const currentRecord = ctx.store.getLease(currentLease.leaseId);
    if (!currentRecord) {
      throw new Error('missing current conflict test lease');
    }
    ctx.store.putLease({
      ...currentRecord,
      leaseId: 'conflicting-active-lease',
      runnerId: runnerB.runnerId,
      pledgeId: 'conflicting-pledge',
      signedManifest: {
        ...currentRecord.signedManifest,
        payload: { ...currentRecord.signedManifest.payload, projectId: 'project-b' },
      },
    });
    const conflicting = await postEmpty('run-conflict');
    expect(conflicting.status).toBe(404);
    expect(await conflicting.json()).toMatchObject({ code: 'NOT_FOUND' });
    expect(ctx.runs.has('run-conflict')).toBe(false);
  });

  it('authorizes only one active claimed lease and ignores stale conflicting history', async () => {
    const ctx = testCtx();
    const { pairBody: runnerA } = await pairTestRunner(ctx, 'owner-a');
    const { pairBody: runnerB } = await pairTestRunner(ctx, 'owner-b');
    const runnerAHeaders = {
      authorization: `Bearer ${runnerA.runnerToken}`,
      'content-type': 'application/json',
    };
    const postEvents = (runId: string) =>
      handleApi(
        new Request(`http://edge/v1/runs/${runId}/events`, {
          method: 'POST',
          headers: runnerAHeaders,
          body: JSON.stringify({ events: [] }),
        }),
        ctx,
      );

    const { lease: unclaimed } = await issueTestLease(ctx, {
      runnerId: runnerA.runnerId,
      runId: 'run-unclaimed',
      claim: false,
    });
    expect((await postEvents('run-unclaimed')).status).toBe(404);
    expect(
      (
        await handleApi(
          new Request('http://edge/v1/runs/run-unclaimed/events', { headers: runnerAHeaders }),
          ctx,
        )
      ).status,
    ).toBe(404);
    await expect(
      authorizeWebSocket(
        new Request('http://edge/?runId=run-unclaimed', { headers: runnerAHeaders }),
        ctx.env,
        ctx.store,
      ),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    const unclaimedCancel = await handleApi(
      new Request('http://edge/v1/runs/run-unclaimed/cancel', {
        method: 'POST',
        headers: platformHeaders(),
      }),
      ctx,
    );
    expect(unclaimedCancel.status).toBe(404);
    expect(ctx.store.runCancels.has('run-unclaimed')).toBe(false);
    expect(ctx.runs.has('run-unclaimed')).toBe(false);
    ctx.store.runCancels.set('run-unclaimed', true);
    const unclaimedHeartbeat = await handleApi(
      new Request(`http://edge/v1/runners/${runnerA.runnerId}/heartbeat`, {
        method: 'POST',
        headers: runnerAHeaders,
        body: JSON.stringify({ status: 'ONLINE' }),
      }),
      ctx,
    );
    expect((await unclaimedHeartbeat.json()) as { cancelRequests: string[] }).toMatchObject({
      cancelRequests: [],
    });
    expect(ctx.store.getLease(unclaimed.leaseId)?.claimed).toBe(false);

    const { lease: revoked } = await issueTestLease(ctx, {
      runnerId: runnerA.runnerId,
      runnerToken: runnerA.runnerToken,
      runId: 'run-revoked',
    });
    const revokedRecord = ctx.store.getLease(revoked.leaseId);
    if (!revokedRecord) {
      throw new Error('missing revoked test lease');
    }
    revokedRecord.revoked = true;
    ctx.store.putLease(revokedRecord);
    expect((await postEvents('run-revoked')).status).toBe(404);
    expect(ctx.runs.has('run-revoked')).toBe(false);
    expect(
      (
        await handleApi(
          new Request('http://edge/v1/runs/run-revoked/events', { headers: runnerAHeaders }),
          ctx,
        )
      ).status,
    ).toBe(404);
    await expect(
      authorizeWebSocket(
        new Request('http://edge/?runId=run-revoked', { headers: runnerAHeaders }),
        ctx.env,
        ctx.store,
      ),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    expect(
      (
        await handleApi(
          new Request('http://edge/v1/runs/run-revoked/cancel', {
            method: 'POST',
            headers: platformHeaders(),
          }),
          ctx,
        )
      ).status,
    ).toBe(404);

    const runnerARecord = ctx.store.getRunner(runnerA.runnerId);
    if (!runnerARecord) {
      throw new Error('missing runner A');
    }
    runnerARecord.status = 'ONLINE';
    ctx.store.putRunner(runnerARecord);

    const { lease: expired } = await issueTestLease(ctx, {
      runnerId: runnerA.runnerId,
      runnerToken: runnerA.runnerToken,
      runId: 'run-expired',
    });
    const expiredRecord = ctx.store.getLease(expired.leaseId);
    if (!expiredRecord) {
      throw new Error('missing expired test lease');
    }
    expiredRecord.expiresAt = new Date(Date.now() - 1).toISOString();
    ctx.store.putLease(expiredRecord);
    expect((await postEvents('run-expired')).status).toBe(404);
    expect(ctx.runs.has('run-expired')).toBe(false);
    expect(
      (
        await handleApi(
          new Request('http://edge/v1/runs/run-expired/events', { headers: runnerAHeaders }),
          ctx,
        )
      ).status,
    ).toBe(404);
    await expect(
      authorizeWebSocket(
        new Request('http://edge/?runId=run-expired', { headers: runnerAHeaders }),
        ctx.env,
        ctx.store,
      ),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    expect(
      (
        await handleApi(
          new Request('http://edge/v1/runs/run-expired/cancel', {
            method: 'POST',
            headers: platformHeaders(),
          }),
          ctx,
        )
      ).status,
    ).toBe(404);
    ctx.store.runCancels.set('run-revoked', true);
    ctx.store.runCancels.set('run-expired', true);
    const inactiveHeartbeat = await handleApi(
      new Request(`http://edge/v1/runners/${runnerA.runnerId}/heartbeat`, {
        method: 'POST',
        headers: runnerAHeaders,
        body: JSON.stringify({ status: 'ONLINE' }),
      }),
      ctx,
    );
    expect(await inactiveHeartbeat.json()).toMatchObject({ cancelRequests: [] });

    runnerARecord.status = 'ONLINE';
    ctx.store.putRunner(runnerARecord);

    const { lease: current } = await issueTestLease(ctx, {
      runnerId: runnerA.runnerId,
      runnerToken: runnerA.runnerToken,
      runId: 'run-stale-conflict',
      projectId: 'project-current',
    });
    const currentRecord = ctx.store.getLease(current.leaseId);
    if (!currentRecord) {
      throw new Error('missing current stale-history test lease');
    }
    const staleRecord = (leaseId: string, projectId: string) => ({
      ...currentRecord,
      leaseId,
      runnerId: runnerB.runnerId,
      pledgeId: `pledge-${leaseId}`,
      signedManifest: {
        ...currentRecord.signedManifest,
        payload: { ...currentRecord.signedManifest.payload, projectId },
      },
    });
    ctx.store.putLease({ ...staleRecord('stale-revoked', 'project-stale'), revoked: true });
    ctx.store.putLease({
      ...staleRecord('stale-unclaimed', 'project-unclaimed'),
      claimed: false,
    });
    ctx.store.putLease({
      ...staleRecord('stale-expired', 'project-expired'),
      expiresAt: new Date(Date.now() - 1).toISOString(),
    });
    expect((await postEvents('run-stale-conflict')).status).toBe(200);
    expect(ctx.runs.get('run-stale-conflict')).toMatchObject({
      runnerId: runnerA.runnerId,
      projectId: 'project-current',
    });
  });

  it('keeps run sockets scoped and rejects arbitrary frames without fan-out', async () => {
    const ctx = testCtx();
    const { pairBody: runnerA } = await pairTestRunner(ctx, 'owner-a');
    const { pairBody: runnerB } = await pairTestRunner(ctx, 'owner-b');
    await issueTestLease(ctx, {
      runnerId: runnerA.runnerId,
      runnerToken: runnerA.runnerToken,
      runId: 'run-a',
      projectId: 'project-a',
    });
    await issueTestLease(ctx, {
      runnerId: runnerB.runnerId,
      runnerToken: runnerB.runnerToken,
      runId: 'run-b',
      projectId: 'project-b',
    });
    const authA = await authorizeWebSocket(
      new Request('http://edge/?runId=run-a', { headers: platformHeaders() }),
      ctx.env,
      ctx.store,
    );
    const authB = await authorizeWebSocket(
      new Request('http://edge/?runId=run-b', { headers: platformHeaders() }),
      ctx.env,
      ctx.store,
    );
    expect(authA.channel).toMatchObject({ kind: 'run', runId: 'run-a', runnerId: runnerA.runnerId });
    expect(authB.channel).toMatchObject({ kind: 'run', runId: 'run-b', runnerId: runnerB.runnerId });
    expect(socketTag(authA)).not.toBe(socketTag(authB));

    const sentA: string[] = [];
    const sentB: string[] = [];
    const socketA = { send: (message: string) => sentA.push(message) };
    const socketB = { send: (message: string) => sentB.push(message) };
    const hubWithBothSockets = {
      ctx: { getWebSockets: () => [socketA, socketB] },
    } as unknown as PairingHub;
    await PairingHub.prototype.webSocketMessage.call(
      hubWithBothSockets,
      socketA as unknown as WebSocket,
      JSON.stringify({ type: 'event' }),
    );
    expect(sentA).toEqual([JSON.stringify({ type: 'error', code: 'UNSUPPORTED_MESSAGE' })]);
    expect(sentB).toEqual([]);

    await PairingHub.prototype.webSocketMessage.call(
      hubWithBothSockets,
      socketA as unknown as WebSocket,
      JSON.stringify({ type: 'ping' }),
    );
    expect(JSON.parse(sentA[1] ?? '{}')).toMatchObject({ type: 'pong' });
    expect(sentB).toEqual([]);
  });
});
