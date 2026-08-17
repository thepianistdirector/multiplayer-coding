import { describe, expect, it } from 'vitest';
import { handleApi } from '../src/api.ts';
import { platformHeaders, sampleManifest, testCtx } from './helpers.ts';

describe('edge API', () => {
  it('pairs, heartbeats, issues a lease, claims once, fans events, and cancels on one store', async () => {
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
    expect(replay.status).toBe(409);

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
        headers: auth,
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
});
