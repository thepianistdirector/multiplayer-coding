import { describe, expect, it } from 'vitest';
import { DomainError } from '@multiplayer/domain';
import type { AppContract } from '../src/contract.js';
import { createSeededTestApp } from './helpers/test-app.js';

async function floraTaskId(app: AppContract): Promise<string> {
  const { tasks } = await app.listProjectTasks('neon-colony', 'usr_bob');
  const task = tasks.find((item) => item.title.toLowerCase().includes('flora'));
  if (!task) throw new Error('seed flora task missing');
  return task.id;
}

async function acceptRun(app: AppContract, runnerId: string) {
  const pledge = await app.offerPledge('usr_alice', {
    taskId: await floraTaskId(app),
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
  return await app.acceptPledge('usr_bob', pledge.id);
}

describe('quota call-sites', () => {
  it('enforces personal runner quota at pairRunner', async () => {
    const app = await createSeededTestApp();
    const first = await app.pairRunner('usr_alice', {
      name: 'one',
      ownership: 'PERSONAL',
      publicKey: 'pk-1',
    });
    expect(first.ownership).toBe('PERSONAL');
    await expect(
      app.pairRunner('usr_alice', {
        name: 'two',
        ownership: 'PERSONAL',
        publicKey: 'pk-2',
      }),
    ).rejects.toThrow(DomainError);
    await expect(
      app.pairRunner('usr_alice', {
        name: 'two',
        ownership: 'PERSONAL',
        publicKey: 'pk-2',
      }),
    ).rejects.toThrow(/Personal Runner/);
  });

  it('enforces concurrent run quota at claimLease', async () => {
    const app = await createSeededTestApp();
    const neon = await app.getPublicProject('neon-colony', 'usr_bob');
    await app.grantBuilder('usr_bob', neon.id, 'usr_alice');
    const runner = await app.pairRunner('usr_alice', {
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
    const app = await createSeededTestApp();
    const neon = await app.getPublicProject('neon-colony', 'usr_bob');
    await app.grantBuilder('usr_bob', neon.id, 'usr_alice');
    const runner = await app.pairRunner('usr_alice', {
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
    const app = await createSeededTestApp();
    const neon = await app.getPublicProject('neon-colony', 'usr_bob');
    await app.grantBuilder('usr_bob', neon.id, 'usr_alice');
    const runner = await app.pairRunner('usr_alice', {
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
    const retries = await Promise.all([
      app.cancelRun('usr_bob', first.run.id),
      app.cancelRun('usr_bob', first.run.id),
    ]);
    expect(retries.map((run) => run.status)).toEqual(['CANCELLED', 'CANCELLED']);
    await expect(app.cancelRun('usr_observer', first.run.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const view = await app.getScopedRunView('neon-colony', first.run.id, 'usr_bob');
    expect(view.events.filter((event) => event.type === 'cancelled')).toHaveLength(1);
    const claimed = await app.claimLease(runner.id, third.token, third.manifest.digest);
    expect(claimed.run?.id).toBe(third.run.id);
    expect(claimed.run?.status).toBe('STARTING');
  });
});
