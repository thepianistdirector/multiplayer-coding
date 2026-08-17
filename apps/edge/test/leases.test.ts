import { describe, expect, it } from 'vitest';
import { claimLease, issueLease } from '../src/leases.ts';
import { MemoryStore } from '../src/memory.ts';
import { completePairing, startPairing } from '../src/pairing.ts';
import { hashRunnerToken } from '../src/crypto.ts';
import { sampleManifest } from './helpers.ts';

describe('leases', () => {
  it('stores only the token hash and is single-use', async () => {
    const store = await pairedStore();
    const runnerId = [...store.runners.keys()][0] as string;
    const issued = await issueLease(store, {
      runnerId,
      pledgeId: 'pledge-1',
      runId: 'run-1',
      manifest: sampleManifest(),
    });
    expect(issued.lease.tokenHash).not.toEqual(issued.token);
    expect(JSON.stringify(issued.lease)).not.toContain(issued.token);
    expect(issued.lease.claimed).toBe(false);

    const first = await claimLease(store, {
      leaseId: issued.lease.leaseId,
      runnerId,
      token: issued.token,
      manifestDigest: issued.lease.manifestDigest,
    });
    expect(first.ok).toBe(true);

    await expect(
      claimLease(store, {
        leaseId: issued.lease.leaseId,
        runnerId,
        token: issued.token,
        manifestDigest: issued.lease.manifestDigest,
      }),
    ).rejects.toMatchObject({ code: 'LEASE_REPLAY' });
  });

  it('refuses revoked runners and deploy manifests', async () => {
    const store = await pairedStore();
    const runner = [...store.runners.values()][0];
    if (!runner) {
      throw new Error('missing runner');
    }
    runner.status = 'REVOKED';
    store.putRunner(runner);
    await expect(
      issueLease(store, {
        runnerId: runner.runnerId,
        pledgeId: 'p',
        runId: 'r',
        manifest: sampleManifest(),
      }),
    ).rejects.toMatchObject({ code: 'REVOKED' });

    runner.status = 'ONLINE';
    store.putRunner(runner);
    await expect(
      issueLease(store, {
        runnerId: runner.runnerId,
        pledgeId: 'p',
        runId: 'r',
        manifest: { ...sampleManifest(), deployAllowed: true },
      }),
    ).rejects.toMatchObject({ code: 'POLICY_DENIED' });
  });
});

async function pairedStore(): Promise<MemoryStore> {
  const store = new MemoryStore();
  const started = await startPairing(store, {
    ownerId: 'user-1',
    kind: 'PERSONAL',
    clientKey: 'ip',
  });
  const completed = await completePairing(store, {
    code: started.code,
    publicKeyHex: 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a',
    device: { os: 'macos', arch: 'aarch64', runnerVersion: '0.1.0' },
    clientKey: 'ip',
  });
  store.putRunner({
    ...completed.credential,
    tokenHash: await hashRunnerToken(completed.runnerToken),
  });
  return store;
}
