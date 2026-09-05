import { describe, expect, it } from 'vitest';
import { handleApi } from '../src/api.ts';
import {
  MOCK_PLATFORM_PUBLIC_KEY_HEX,
  MOCK_PLATFORM_SEED_HEX,
  signPayload,
  verifyPayload,
} from '../src/crypto.ts';
import { pairTestRunner, platformHeaders, sampleManifest, testCtx, testEnv } from './helpers.ts';

const SECOND_SIGNING_SEED = '4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb';
const SECOND_SIGNING_PUBLIC_KEY =
  '3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c';

describe('edge signing key configuration', () => {
  it('preserves the RFC 8032 development key pair', async () => {
    const payload = { protocolVersion: 1, purpose: 'default-key-compatibility' };
    const signed = await signPayload(payload, MOCK_PLATFORM_SEED_HEX, MOCK_PLATFORM_PUBLIC_KEY_HEX);

    expect(signed.publicKeyHex).toBe(MOCK_PLATFORM_PUBLIC_KEY_HEX);
    await expect(verifyPayload(payload, signed.signatureHex, signed.publicKeyHex)).resolves.toBe(true);
  });

  it('signs and verifies with an independent RFC 8032 key pair', async () => {
    const payload = { protocolVersion: 1, purpose: 'second-key' };
    const signed = await signPayload(payload, SECOND_SIGNING_SEED, SECOND_SIGNING_PUBLIC_KEY);

    expect(signed.publicKeyHex).toBe(SECOND_SIGNING_PUBLIC_KEY);
    await expect(verifyPayload(payload, signed.signatureHex, SECOND_SIGNING_PUBLIC_KEY)).resolves.toBe(
      true,
    );
    await expect(verifyPayload(payload, signed.signatureHex, MOCK_PLATFORM_PUBLIC_KEY_HEX)).resolves.toBe(
      false,
    );
  });

  it('rejects mismatched and malformed signing key material', async () => {
    await expect(
      signPayload({ purpose: 'wrong-pair' }, SECOND_SIGNING_SEED, MOCK_PLATFORM_PUBLIC_KEY_HEX),
    ).rejects.toThrow(/do not match/i);
    await expect(
      signPayload({ purpose: 'bad-seed' }, 'g'.repeat(64), SECOND_SIGNING_PUBLIC_KEY),
    ).rejects.toThrow(/signing seed.*64 hexadecimal/i);
    await expect(
      signPayload({ purpose: 'bad-public-key' }, SECOND_SIGNING_SEED, '0'.repeat(63)),
    ).rejects.toThrow(/public key.*64 hexadecimal/i);
  });

  it('publishes the configured signing key on issuance and heartbeat delivery', async () => {
    const env = testEnv({
      MOCK_PLATFORM_SEED_HEX: SECOND_SIGNING_SEED,
      MOCK_PLATFORM_PUBLIC_KEY_HEX: SECOND_SIGNING_PUBLIC_KEY,
    });
    const ctx = testCtx({ env });
    const { pairBody } = await pairTestRunner(ctx, 'custom-key-owner');
    const issuedResponse = await handleApi(
      new Request('http://edge/v1/leases', {
        method: 'POST',
        headers: platformHeaders('custom-key-owner', env),
        body: JSON.stringify({
          runnerId: pairBody.runnerId,
          pledgeId: 'pledge-custom-key',
          runId: 'run-custom-key',
          manifest: sampleManifest(),
        }),
      }),
      ctx,
    );
    expect(issuedResponse.status).toBe(201);
    const issued = (await issuedResponse.json()) as {
      signedManifest: {
        payload: unknown;
        signatureHex: string;
        publicKeyHex: string;
      };
    };
    expect(issued.signedManifest.publicKeyHex).toBe(SECOND_SIGNING_PUBLIC_KEY);
    await expect(
      verifyPayload(
        issued.signedManifest.payload,
        issued.signedManifest.signatureHex,
        issued.signedManifest.publicKeyHex,
      ),
    ).resolves.toBe(true);

    const heartbeat = await handleApi(
      new Request(`http://edge/v1/runners/${pairBody.runnerId}/heartbeat`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${pairBody.runnerToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ status: 'ONLINE' }),
      }),
      ctx,
    );
    expect(heartbeat.status).toBe(200);
    const heartbeatBody = (await heartbeat.json()) as {
      pendingLeases: Array<{
        signedManifest: { payload: unknown; signatureHex: string; publicKeyHex: string };
      }>;
    };
    expect(heartbeatBody.pendingLeases).toHaveLength(1);
    const delivered = heartbeatBody.pendingLeases[0]?.signedManifest;
    expect(delivered?.publicKeyHex).toBe(SECOND_SIGNING_PUBLIC_KEY);
    await expect(
      verifyPayload(delivered?.payload, delivered?.signatureHex ?? '', delivered?.publicKeyHex ?? ''),
    ).resolves.toBe(true);
  });

  it('does not persist a lease or mutate the runner when configured keys mismatch', async () => {
    const env = testEnv({
      MOCK_PLATFORM_SEED_HEX: SECOND_SIGNING_SEED,
      MOCK_PLATFORM_PUBLIC_KEY_HEX,
    });
    const ctx = testCtx({ env });
    const { pairBody } = await pairTestRunner(ctx, 'mismatch-owner');
    const runnerBefore = structuredClone(ctx.store.getRunner(pairBody.runnerId));

    const response = await handleApi(
      new Request('http://edge/v1/leases', {
        method: 'POST',
        headers: platformHeaders('mismatch-owner', env),
        body: JSON.stringify({
          runnerId: pairBody.runnerId,
          pledgeId: 'pledge-mismatch',
          runId: 'run-mismatch',
          manifest: sampleManifest(),
        }),
      }),
      ctx,
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ code: 'INTERNAL' });
    expect(ctx.store.allLeases()).toEqual([]);
    expect(ctx.store.leaseTokens.size).toBe(0);
    expect(ctx.store.getRunner(pairBody.runnerId)).toEqual(runnerBefore);
  });
});
