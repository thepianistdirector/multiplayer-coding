import { describe, expect, it } from 'vitest';
import { claimLease, issueLease } from '../src/leases.ts';
import { MemoryStore } from '../src/memory.ts';
import { completePairing, startPairing } from '../src/pairing.ts';
import { hashRunnerToken } from '../src/crypto.ts';
import { sampleManifest } from './helpers.ts';

describe('leases', () => {
  it('stores only the token hash, has a meaningful runtime expiry, and retries idempotently', async () => {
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
    expect(Date.parse(issued.lease.expiresAt) - Date.parse(issued.lease.claimBy)).toBe(
      sampleManifest().maxWallClockSeconds * 1000,
    );

    const first = await claimLease(store, {
      leaseId: issued.lease.leaseId,
      runnerId,
      token: issued.token,
      manifestDigest: issued.lease.manifestDigest,
    });
    expect(first.ok).toBe(true);

    const retry = await claimLease(store, {
      leaseId: issued.lease.leaseId,
      runnerId,
      token: issued.token,
      manifestDigest: issued.lease.manifestDigest,
    });
    expect(retry).toEqual(first);

    await expect(
      claimLease(store, {
        leaseId: issued.lease.leaseId,
        runnerId,
        token: 'wrong-token',
        manifestDigest: issued.lease.manifestDigest,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      claimLease(store, {
        leaseId: issued.lease.leaseId,
        runnerId,
        token: issued.token,
        manifestDigest: 'wrong-digest',
      }),
    ).rejects.toMatchObject({ code: 'MANIFEST_MISMATCH' });
  });

  it('serializes concurrent identical claims into one mutation and two idempotent successes', async () => {
    const store = await pairedStore();
    const runnerId = [...store.runners.keys()][0] as string;
    const issued = await issueLease(store, {
      runnerId,
      pledgeId: 'pledge-concurrent',
      runId: 'run-concurrent',
      manifest: sampleManifest(),
    });
    let claimedWrites = 0;
    const putLease = store.putLease.bind(store);
    store.putLease = (lease) => {
      if (lease.claimed) {
        claimedWrites += 1;
      }
      putLease(lease);
    };
    const input = {
      leaseId: issued.lease.leaseId,
      runnerId,
      token: issued.token,
      manifestDigest: issued.lease.manifestDigest,
    };

    const [first, second] = await Promise.all([claimLease(store, input), claimLease(store, input)]);
    expect(first).toEqual({ ok: true, leaseId: issued.lease.leaseId });
    expect(second).toEqual(first);
    expect(claimedWrites).toBe(1);
  });

  it('allows new work only for unpaused ONLINE or DEGRADED runners at issue and first claim', async () => {
    for (const status of ['ONLINE', 'DEGRADED'] as const) {
      const issueStore = await pairedStore();
      const issueRunner = onlyRunner(issueStore);
      issueRunner.status = status;
      issueStore.putRunner(issueRunner);
      await expect(
        issueLease(issueStore, {
          runnerId: issueRunner.runnerId,
          pledgeId: `pledge-issue-${status}`,
          runId: `run-issue-${status}`,
          manifest: sampleManifest(),
        }),
      ).resolves.toMatchObject({ lease: { runnerId: issueRunner.runnerId } });

      const claimStore = await pairedStore();
      const claimRunner = onlyRunner(claimStore);
      const issued = await issueLease(claimStore, {
        runnerId: claimRunner.runnerId,
        pledgeId: `pledge-claim-${status}`,
        runId: `run-claim-${status}`,
        manifest: sampleManifest(),
      });
      claimRunner.status = status;
      claimStore.putRunner(claimRunner);
      await expect(
        claimLease(claimStore, {
          leaseId: issued.lease.leaseId,
          runnerId: claimRunner.runnerId,
          token: issued.token,
          manifestDigest: issued.lease.manifestDigest,
        }),
      ).resolves.toMatchObject({ ok: true });
    }

    for (const status of ['OFFLINE', 'BUSY', 'PAIRING', 'UPDATE_REQUIRED'] as const) {
      const issueStore = await pairedStore();
      const issueRunner = onlyRunner(issueStore);
      issueRunner.status = status;
      issueStore.putRunner(issueRunner);
      await expect(
        issueLease(issueStore, {
          runnerId: issueRunner.runnerId,
          pledgeId: `pledge-issue-${status}`,
          runId: `run-issue-${status}`,
          manifest: sampleManifest(),
        }),
      ).rejects.toMatchObject({ code: 'RUNNER_UNAVAILABLE' });

      const claimStore = await pairedStore();
      const claimRunner = onlyRunner(claimStore);
      const issued = await issueLease(claimStore, {
        runnerId: claimRunner.runnerId,
        pledgeId: `pledge-claim-${status}`,
        runId: `run-claim-${status}`,
        manifest: sampleManifest(),
      });
      claimRunner.status = status;
      claimStore.putRunner(claimRunner);
      await expect(
        claimLease(claimStore, {
          leaseId: issued.lease.leaseId,
          runnerId: claimRunner.runnerId,
          token: issued.token,
          manifestDigest: issued.lease.manifestDigest,
        }),
      ).rejects.toMatchObject({ code: 'RUNNER_UNAVAILABLE' });
      expect(claimStore.getLease(issued.lease.leaseId)?.claimed).toBe(false);
    }
  });

  it('prevents a BUSY runner from claiming a second pending lease', async () => {
    const store = await pairedStore();
    const runner = onlyRunner(store);
    const first = await issueLease(store, {
      runnerId: runner.runnerId,
      pledgeId: 'pledge-first',
      runId: 'run-first',
      manifest: sampleManifest(),
    });
    const second = await issueLease(store, {
      runnerId: runner.runnerId,
      pledgeId: 'pledge-second',
      runId: 'run-second',
      manifest: { ...sampleManifest(), manifestId: '99999999-9999-4999-8999-999999999999' },
    });
    await claimLease(store, {
      leaseId: first.lease.leaseId,
      runnerId: runner.runnerId,
      token: first.token,
      manifestDigest: first.lease.manifestDigest,
    });

    await expect(
      claimLease(store, {
        leaseId: second.lease.leaseId,
        runnerId: runner.runnerId,
        token: second.token,
        manifestDigest: second.lease.manifestDigest,
      }),
    ).rejects.toMatchObject({ code: 'RUNNER_UNAVAILABLE' });
    expect(store.getLease(second.lease.leaseId)?.claimed).toBe(false);
  });

  it('starts maxWallClock at first claim and expires idempotent retries at execution expiry', async () => {
    const manifest = { ...sampleManifest(), maxWallClockSeconds: 60 };
    const immediateStore = await pairedStore();
    const immediateRunner = onlyRunner(immediateStore);
    const immediate = await issueLease(immediateStore, {
      runnerId: immediateRunner.runnerId,
      pledgeId: 'pledge-immediate',
      runId: 'run-immediate',
      manifest,
      claimWindowSeconds: 300,
    });
    const issuedUpperBound = Date.parse(immediate.lease.expiresAt);
    const immediateClaimAt = Date.parse(immediate.lease.issuedAt);
    await claimLease(immediateStore, {
      leaseId: immediate.lease.leaseId,
      runnerId: immediateRunner.runnerId,
      token: immediate.token,
      manifestDigest: immediate.lease.manifestDigest,
      now: immediateClaimAt,
    });
    const immediateExpiry = Date.parse(
      immediateStore.getLease(immediate.lease.leaseId)?.expiresAt ?? '',
    );
    expect(immediateExpiry).toBe(immediateClaimAt + 60_000);
    expect(immediateExpiry).toBeLessThanOrEqual(issuedUpperBound);
    await expect(
      claimLease(immediateStore, {
        leaseId: immediate.lease.leaseId,
        runnerId: immediateRunner.runnerId,
        token: immediate.token,
        manifestDigest: immediate.lease.manifestDigest,
        now: immediateExpiry - 1,
      }),
    ).resolves.toMatchObject({ ok: true });
    await expect(
      claimLease(immediateStore, {
        leaseId: immediate.lease.leaseId,
        runnerId: immediateRunner.runnerId,
        token: immediate.token,
        manifestDigest: immediate.lease.manifestDigest,
        now: immediateExpiry,
      }),
    ).rejects.toMatchObject({ code: 'EXPIRED' });

    const delayedStore = await pairedStore();
    const delayedRunner = onlyRunner(delayedStore);
    const delayed = await issueLease(delayedStore, {
      runnerId: delayedRunner.runnerId,
      pledgeId: 'pledge-delayed',
      runId: 'run-delayed',
      manifest,
      claimWindowSeconds: 300,
    });
    const nearDeadline = Date.parse(delayed.lease.claimBy) - 1;
    await claimLease(delayedStore, {
      leaseId: delayed.lease.leaseId,
      runnerId: delayedRunner.runnerId,
      token: delayed.token,
      manifestDigest: delayed.lease.manifestDigest,
      now: nearDeadline,
    });
    expect(Date.parse(delayedStore.getLease(delayed.lease.leaseId)?.expiresAt ?? '')).toBe(
      nearDeadline + 60_000,
    );
  });

  it('rejects duplicate active run or pledge issuance, including concurrent retries', async () => {
    const store = await pairedStore();
    const runner = onlyRunner(store);
    const first = await issueLease(store, {
      runnerId: runner.runnerId,
      pledgeId: 'pledge-one',
      runId: 'run-one',
      manifest: sampleManifest(),
    });
    await expect(
      issueLease(store, {
        runnerId: runner.runnerId,
        pledgeId: 'pledge-two',
        runId: 'run-one',
        manifest: sampleManifest(),
      }),
    ).rejects.toMatchObject({ code: 'LEASE_CONFLICT' });
    await expect(
      issueLease(store, {
        runnerId: runner.runnerId,
        pledgeId: 'pledge-one',
        runId: 'run-two',
        manifest: sampleManifest(),
      }),
    ).rejects.toMatchObject({ code: 'LEASE_CONFLICT' });
    expect(store.allLeases()).toHaveLength(1);
    await claimLease(store, {
      leaseId: first.lease.leaseId,
      runnerId: runner.runnerId,
      token: first.token,
      manifestDigest: first.lease.manifestDigest,
    });
    await expect(
      issueLease(store, {
        runnerId: runner.runnerId,
        pledgeId: 'pledge-one',
        runId: 'run-one',
        manifest: sampleManifest(),
      }),
    ).rejects.toMatchObject({ code: 'LEASE_CONFLICT' });

    const concurrentStore = await pairedStore();
    const concurrentRunner = onlyRunner(concurrentStore);
    const input = {
      runnerId: concurrentRunner.runnerId,
      pledgeId: 'pledge-concurrent-issue',
      runId: 'run-concurrent-issue',
      manifest: sampleManifest(),
    };
    const results = await Promise.allSettled([
      issueLease(concurrentStore, input),
      issueLease(concurrentStore, input),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({
      reason: { code: 'LEASE_CONFLICT' },
    });
    expect(concurrentStore.allLeases()).toHaveLength(1);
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

  it('refuses paused runners and invalid lease durations', async () => {
    const store = await pairedStore();
    const runner = [...store.runners.values()][0];
    if (!runner) {
      throw new Error('missing runner');
    }
    runner.paused = true;
    store.putRunner(runner);
    await expect(
      issueLease(store, {
        runnerId: runner.runnerId,
        pledgeId: 'p',
        runId: 'r',
        manifest: sampleManifest(),
      }),
    ).rejects.toMatchObject({ code: 'PAUSED' });

    runner.paused = false;
    store.putRunner(runner);
    const issued = await issueLease(store, {
      runnerId: runner.runnerId,
      pledgeId: 'p-claim',
      runId: 'r-claim',
      manifest: sampleManifest(),
    });
    runner.paused = true;
    store.putRunner(runner);
    await expect(
      claimLease(store, {
        leaseId: issued.lease.leaseId,
        runnerId: runner.runnerId,
        token: issued.token,
        manifestDigest: issued.lease.manifestDigest,
      }),
    ).rejects.toMatchObject({ code: 'PAUSED' });

    runner.paused = false;
    store.putRunner(runner);
    await expect(
      issueLease(store, {
        runnerId: runner.runnerId,
        pledgeId: 'p',
        runId: 'r',
        manifest: { ...sampleManifest(), maxWallClockSeconds: 0 },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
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

function onlyRunner(store: MemoryStore) {
  const runner = [...store.runners.values()][0];
  if (!runner) {
    throw new Error('missing runner');
  }
  return runner;
}
