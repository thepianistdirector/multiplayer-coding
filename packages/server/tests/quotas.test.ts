import { describe, expect, it } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import { MultiplayerApp } from '../src/app.js';
import { seedApp } from '../src/seed.js';

async function acceptRun(app: MultiplayerApp, runnerId: string) {
  const pledge = app.offerPledge('usr_alice', {
    taskId: 'tsk_flora',
    runnerId,
    adapter: 'simulated',
    capabilityLabel: 'sim',
    maxDurationMs: 1000,
    maxAttempts: 1,
    autoStart: true,
    workspaceWrite: true,
    networkPolicy: 'none',
    signature: 'sig',
  });
  return app.acceptPledge('usr_bob', pledge.id);
}

describe('quota call-sites', () => {
  it('enforces personal runner quota at pairRunner', async () => {
    const app = await seedApp();
    const first = app.pairRunner('usr_alice', {
      name: 'one',
      ownership: 'PERSONAL',
      publicKey: 'pk-1',
    });
    expect(first.ownership).toBe('PERSONAL');
    expect(() =>
      app.pairRunner('usr_alice', {
        name: 'two',
        ownership: 'PERSONAL',
        publicKey: 'pk-2',
      }),
    ).toThrow(DomainError);
    expect(() =>
      app.pairRunner('usr_alice', {
        name: 'two',
        ownership: 'PERSONAL',
        publicKey: 'pk-2',
      }),
    ).toThrow(/Personal Runner/);
  });

  it('enforces concurrent run quota at claimLease', async () => {
    const app = await seedApp();
    const neon = app.db.projects.find((project) => project.slug === 'neon-colony')!;
    app.grantBuilder('usr_bob', neon.id, 'usr_alice');
    const runner = app.pairRunner('usr_alice', {
      name: 'laptop',
      ownership: 'PERSONAL',
      publicKey: 'pk',
    });
    const first = await acceptRun(app, runner.id);
    const second = await acceptRun(app, runner.id);
    const third = await acceptRun(app, runner.id);
    await app.claimLease(runner.id, first.token, first.manifest.digest);
    await app.claimLease(runner.id, second.token, second.manifest.digest);
    await expect(app.claimLease(runner.id, third.token, third.manifest.digest)).rejects.toBeInstanceOf(
      DomainError,
    );
    await expect(app.claimLease(runner.id, third.token, third.manifest.digest)).rejects.toMatchObject({
      code: 'QUOTA_EXCEEDED',
    });
  });

  it('rejects the overflowing claim when three claims race', async () => {
    const app = await seedApp();
    const neon = app.db.projects.find((project) => project.slug === 'neon-colony')!;
    app.grantBuilder('usr_bob', neon.id, 'usr_alice');
    const runner = app.pairRunner('usr_alice', {
      name: 'laptop',
      ownership: 'PERSONAL',
      publicKey: 'pk',
    });
    const first = await acceptRun(app, runner.id);
    const second = await acceptRun(app, runner.id);
    const third = await acceptRun(app, runner.id);
    const results = await Promise.allSettled([
      app.claimLease(runner.id, first.token, first.manifest.digest),
      app.claimLease(runner.id, second.token, second.manifest.digest),
      app.claimLease(runner.id, third.token, third.manifest.digest),
    ]);
    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(fulfilled).toHaveLength(2);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(DomainError);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ code: 'QUOTA_EXCEEDED' });
  });

  it('frees a concurrent slot when cancelRun succeeds so another claim can proceed', async () => {
    const app = await seedApp();
    const neon = app.db.projects.find((project) => project.slug === 'neon-colony')!;
    app.grantBuilder('usr_bob', neon.id, 'usr_alice');
    const runner = app.pairRunner('usr_alice', {
      name: 'laptop',
      ownership: 'PERSONAL',
      publicKey: 'pk',
    });
    const first = await acceptRun(app, runner.id);
    const second = await acceptRun(app, runner.id);
    const third = await acceptRun(app, runner.id);
    await app.claimLease(runner.id, first.token, first.manifest.digest);
    await app.claimLease(runner.id, second.token, second.manifest.digest);
    await expect(app.claimLease(runner.id, third.token, third.manifest.digest)).rejects.toMatchObject({
      code: 'QUOTA_EXCEEDED',
    });
    app.cancelRun('usr_bob', first.run.id);
    const claimed = await app.claimLease(runner.id, third.token, third.manifest.digest);
    expect(claimed.run?.id).toBe(third.run.id);
    expect(claimed.run?.status).toBe('STARTING');
  });
});

