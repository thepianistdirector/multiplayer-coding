import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DomainError, grantFromPlan, hashLeaseToken, type TaskRevisionFields } from '@multiplayer/domain';
import type { Pool } from 'pg';
import { createId } from '../../src/ids.js';
import { withActor } from '../../src/pg/client.js';
import {
  insertUser,
  openPgHarness,
  PG_ENABLED,
  projectInput,
  resetHarness,
  type PgHarness,
} from './harness.js';

const PLEDGE_INPUT = {
  adapter: 'simulated' as const,
  capabilityLabel: 'sim',
  maxDurationMs: 1000,
  maxAttempts: 1,
  autoStart: true,
  workspaceWrite: true,
  networkPolicy: 'none' as const,
  signature: 'sig',
};

function taskFields(over: Partial<TaskRevisionFields> = {}): TaskRevisionFields {
  return {
    title: 'Implement alien flora tick',
    goal: 'Deterministic flora simulation',
    body: 'Add a tick() that advances colony flora without network access.',
    acceptanceCriteria: ['unit tests pass', 'no network calls'],
    repositoryId: 'repo-neon',
    baseSha: 'main-sha',
    allowedPaths: ['src/**'],
    prohibitedPaths: ['.env', 'secrets/**'],
    requiredCommands: ['pnpm test'],
    networkPolicy: 'none',
    secretScope: [],
    maxExecutionPermissions: ['workspace-write'],
    expectedArtifactType: 'pull_request',
    ...over,
  };
}

async function insertTask(
  app: PgHarness['app'],
  actorId: string,
  projectId: string,
  over: Partial<TaskRevisionFields> = {},
) {
  return app.createTask(actorId, projectId, taskFields(over));
}

async function insertPlanGrants(
  owner: Pool,
  input: {
    source: 'personal_plan' | 'project_plan';
    planKey: 'builder_plus' | 'project_scale';
    subjectType: 'user' | 'project';
    subjectId: string;
  },
): Promise<void> {
  const grants = grantFromPlan({
    id: createId('grn'),
    source: input.source,
    planKey: input.planKey,
    subjectType: input.subjectType,
    subjectId: input.subjectId,
    startsAt: 0,
    expiresAt: null,
  });
  for (const grant of grants) {
    await owner.query(
      `INSERT INTO entitlement_grants (
         id, source, plan_key, key, value, subject_type, subject_id, starts_at, expires_at, priority
       ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10)`,
      [
        createId('grn'),
        grant.source,
        grant.planKey,
        grant.key,
        JSON.stringify(grant.value),
        grant.subjectType,
        grant.subjectId,
        grant.startsAt,
        grant.expiresAt,
        grant.priority,
      ],
    );
  }
}

async function taskStatus(owner: Pool, taskId: string): Promise<string> {
  const result = await owner.query<{ status: string }>('SELECT status FROM tasks WHERE id = $1', [
    taskId,
  ]);
  return result.rows[0]?.status ?? '';
}

describe.skipIf(!PG_ENABLED)('execution pg', () => {
  let harness: PgHarness;

  beforeAll(async () => {
    harness = await openPgHarness();
  });

  beforeEach(async () => {
    await resetHarness(harness);
  });

  afterAll(async () => {
    await harness?.close();
  });

  async function seedPublicProject() {
    await insertUser(harness.owner, {
      id: 'usr_bob',
      email: 'bob@local.test',
      username: 'bob',
      displayName: 'Bob Maintainer',
    });
    await insertUser(harness.owner, {
      id: 'usr_alice',
      email: 'alice@local.test',
      username: 'alice',
      displayName: 'Alice Builder',
    });
    await insertUser(harness.owner, {
      id: 'usr_out',
      email: 'out@local.test',
      username: 'outsider',
    });
    const project = await harness.app.createSeedProject('usr_bob', projectInput('neon-colony'));
    await harness.app.grantBuilder('usr_bob', project.id, 'usr_alice');
    const task = await insertTask(harness.app, 'usr_bob', project.id);
    const runner = await harness.app.pairRunner('usr_alice', {
      name: 'laptop',
      ownership: 'PERSONAL',
      publicKey: 'pk',
    });
    return { project, task, runner };
  }

  async function acceptRun(taskId: string, runnerId: string) {
    const pledge = await harness.app.offerPledge('usr_alice', { taskId, runnerId, ...PLEDGE_INPUT });
    return harness.app.acceptPledge('usr_bob', pledge.id);
  }

  it('enforces personal runner quota at pairRunner', async () => {
    await insertUser(harness.owner, {
      id: 'usr_alice',
      email: 'alice@local.test',
      username: 'alice',
    });
    const first = await harness.app.pairRunner('usr_alice', {
      name: 'one',
      ownership: 'PERSONAL',
      publicKey: 'pk-1',
    });
    expect(first.ownership).toBe('PERSONAL');
    await expect(
      harness.app.pairRunner('usr_alice', {
        name: 'two',
        ownership: 'PERSONAL',
        publicKey: 'pk-2',
      }),
    ).rejects.toMatchObject({ code: 'QUOTA_EXCEEDED' });
  });

  it('rejects the overflowing claim when three claims race at quota 2', async () => {
    const { task, runner } = await seedPublicProject();
    const first = await acceptRun(task.id, runner.id);
    const second = await acceptRun(task.id, runner.id);
    const third = await acceptRun(task.id, runner.id);
    const results = await Promise.allSettled([
      harness.app.claimLease(runner.id, first.token, first.manifest.digest),
      harness.app.claimLease(runner.id, second.token, second.manifest.digest),
      harness.app.claimLease(runner.id, third.token, third.manifest.digest),
    ]);
    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(fulfilled).toHaveLength(2);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(DomainError);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      code: 'QUOTA_EXCEEDED',
    });
  });

  it('frees a concurrent slot when cancelRun succeeds so another claim can proceed', async () => {
    const { task, runner } = await seedPublicProject();
    const first = await acceptRun(task.id, runner.id);
    const second = await acceptRun(task.id, runner.id);
    const third = await acceptRun(task.id, runner.id);
    await harness.app.claimLease(runner.id, first.token, first.manifest.digest);
    await harness.app.claimLease(runner.id, second.token, second.manifest.digest);
    await expect(
      harness.app.claimLease(runner.id, third.token, third.manifest.digest),
    ).rejects.toMatchObject({ code: 'QUOTA_EXCEEDED' });
    await harness.app.cancelRun('usr_bob', first.run.id);
    const claimed = await harness.app.claimLease(runner.id, third.token, third.manifest.digest);
    expect(claimed.run?.id).toBe(third.run.id);
    expect(claimed.run?.status).toBe('STARTING');
  });

  it('allows only one of two parallel claims of the same lease', async () => {
    const { task, runner } = await seedPublicProject();
    const accepted = await acceptRun(task.id, runner.id);
    const results = await Promise.allSettled([
      harness.app.claimLease(runner.id, accepted.token, accepted.manifest.digest),
      harness.app.claimLease(runner.id, accepted.token, accepted.manifest.digest),
    ]);
    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ code: 'LEASE_REPLAY' });
    const claimed = fulfilled[0] as PromiseFulfilledResult<{
      run: { status: string } | undefined;
    }>;
    expect(claimed.value.run?.status).toBe('STARTING');
  });

  it('rejects a sequential lease replay and a revoked runner claim', async () => {
    const { task, runner } = await seedPublicProject();
    const accepted = await acceptRun(task.id, runner.id);
    await harness.app.claimLease(runner.id, accepted.token, accepted.manifest.digest);
    await expect(
      harness.app.claimLease(runner.id, accepted.token, accepted.manifest.digest),
    ).rejects.toMatchObject({ code: 'LEASE_REPLAY' });

    await insertPlanGrants(harness.owner, {
      source: 'personal_plan',
      planKey: 'builder_plus',
      subjectType: 'user',
      subjectId: 'usr_alice',
    });
    const runner2 = await harness.app.pairRunner('usr_alice', {
      name: 'other',
      ownership: 'PERSONAL',
      publicKey: 'pk-2',
    });
    const accepted2 = await acceptRun(task.id, runner2.id);
    await harness.app.revokeRunner('usr_alice', runner2.id);
    await expect(
      harness.app.claimLease(runner2.id, accepted2.token, accepted2.manifest.digest),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('denies scoped run and pull getters to outsiders on a private project', async () => {
    await insertUser(harness.owner, {
      id: 'usr_founder',
      email: 'founder@local.test',
      username: 'founder',
    });
    await insertUser(harness.owner, {
      id: 'usr_out',
      email: 'out@local.test',
      username: 'outsider',
    });
    const project = await harness.app.createSeedProject(
      'usr_founder',
      projectInput('project-aster', { visibility: 'PRIVATE', kind: 'PRIVATE_COMMERCIAL' }),
    );
    const task = await insertTask(harness.app, 'usr_founder', project.id);
    const runner = await harness.app.pairRunner('usr_founder', {
      name: 'aster-box',
      ownership: 'PERSONAL',
      publicKey: 'pk-aster',
    });
    const pledge = await harness.app.offerPledge('usr_founder', {
      taskId: task.id,
      runnerId: runner.id,
      ...PLEDGE_INPUT,
    });
    const accepted = await harness.app.acceptPledge('usr_founder', pledge.id);
    await harness.app.claimLease(runner.id, accepted.token, accepted.manifest.digest);
    await expect(harness.app.markRunRunning(accepted.run.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(harness.app.completeSimulatedRun(accepted.run.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await harness.app.markRunRunning(accepted.run.id, accepted.token);
    const done = await harness.app.completeSimulatedRun(accepted.run.id, accepted.token);

    await expect(
      harness.app.getScopedRun('project-aster', accepted.run.id, 'usr_out'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      harness.app.getScopedPull('project-aster', String(done.pullRequest.number), 'usr_out'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(harness.app.getScopedRun('project-aster', accepted.run.id, null)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    const scopedRun = await harness.app.getScopedRun(
      'project-aster',
      accepted.run.id,
      'usr_founder',
    );
    expect(scopedRun.run.id).toBe(accepted.run.id);
    const scopedPull = await harness.app.getScopedPull(
      'project-aster',
      String(done.pullRequest.number),
      'usr_founder',
    );
    expect(scopedPull.pull.id).toBe(done.pullRequest.id);
  });

  it('preserves checkpoint through the provider-limit block flow', async () => {
    const { task, runner } = await seedPublicProject();
    const accepted = await acceptRun(task.id, runner.id);
    await harness.app.claimLease(runner.id, accepted.token, accepted.manifest.digest);
    await harness.app.markRunRunning(accepted.run.id, accepted.token);
    await harness.app.checkpointRun(accepted.run.id, 'before-limit', accepted.token);
    const blocked = await harness.app.blockProviderLimit(accepted.run.id, 'Codex weekly limit', accepted.token);
    expect(blocked.status).toBe('BLOCKED_PROVIDER_LIMIT');
    expect(blocked.checkpoint).toBe('before-limit');
    const events = await harness.owner.query<{ seq: number; type: string }>(
      'SELECT seq, type FROM run_events WHERE run_id = $1 ORDER BY seq',
      [accepted.run.id],
    );
    expect(events.rows.map((row) => row.type)).toEqual(['checkpoint', 'provider_limit']);
    expect(events.rows.map((row) => row.seq)).toEqual([1, 2]);
  });

  it('reviewPullRequest marks DONE only when the task is already IN_REVIEW', async () => {
    const { project, task, runner } = await seedPublicProject();
    const accepted = await acceptRun(task.id, runner.id);
    await harness.app.claimLease(runner.id, accepted.token, accepted.manifest.digest);
    await harness.app.markRunRunning(accepted.run.id, accepted.token);
    const done = await harness.app.completeSimulatedRun(accepted.run.id, accepted.token);
    expect(await taskStatus(harness.owner, task.id)).toBe('IN_REVIEW');

    const rejected = await harness.app.reviewPullRequest(
      'usr_bob',
      project.id,
      done.pullRequest.id,
      false,
    );
    expect(rejected.state).toBe('changes_requested');
    expect(rejected.draft).toBe(true);
    expect(await taskStatus(harness.owner, task.id)).toBe('IN_REVIEW');

    const approved = await harness.app.reviewPullRequest(
      'usr_bob',
      project.id,
      done.pullRequest.id,
      true,
    );
    expect(approved.state).toBe('approved');
    expect(approved.draft).toBe(true);
    expect(await taskStatus(harness.owner, task.id)).toBe('DONE');

    const readyTask = await insertTask(harness.app, 'usr_bob', project.id, { title: 'Orphan review' });
    await harness.owner.query(
      `INSERT INTO pulls (id, project_id, number, title, draft, state, html_url)
       VALUES ($1, $2, 99, 'Orphan', true, 'open', 'https://example.test/99')`,
      ['pr_orphan', project.id],
    );
    await harness.app.reviewPullRequest('usr_bob', project.id, 'pr_orphan', true);
    expect(await taskStatus(harness.owner, readyTask.id)).toBe('READY');
  });

  it('assigns monotonic per-run sequence numbers for appendRunEvent', async () => {
    const { task, runner } = await seedPublicProject();
    const accepted = await acceptRun(task.id, runner.id);
    await harness.app.claimLease(runner.id, accepted.token, accepted.manifest.digest);
    const first = await harness.app.appendRunEvent(accepted.run.id, 'log', 'a', accepted.token);
    const second = await harness.app.appendRunEvent(accepted.run.id, 'log', 'b', accepted.token);
    const third = await harness.app.appendRunEvent(accepted.run.id, 'log', 'c', accepted.token);
    expect([first.seq, second.seq, third.seq]).toEqual([1, 2, 3]);
  });

  it('accepts only one of two parallel acceptPledge calls for the same OFFERED pledge', async () => {
    const { task, runner } = await seedPublicProject();
    const pledge = await harness.app.offerPledge('usr_alice', {
      taskId: task.id,
      runnerId: runner.id,
      ...PLEDGE_INPUT,
    });
    const results = await Promise.allSettled([
      harness.app.acceptPledge('usr_bob', pledge.id),
      harness.app.acceptPledge('usr_bob', pledge.id),
    ]);
    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    const runs = await harness.owner.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM runs WHERE pledge_id = $1',
      [pledge.id],
    );
    expect(runs.rows[0]?.n).toBe(1);
  });

  it('runner DEFINER writers require the lease token even after a claim', async () => {
    const { task, runner } = await seedPublicProject();
    const accepted = await acceptRun(task.id, runner.id);
    await expect(
      withActor(harness.app.pool, null, (tx) =>
        tx.query('SELECT runner_set_run_status($1, $2, $3)', [accepted.run.id, 'RUNNING', '']),
      ),
    ).rejects.toThrow(/runner write denied|42501/i);
    const stealth = await withActor(harness.app.pool, null, (tx) =>
      tx.query('UPDATE runs SET status = $2 WHERE id = $1', [accepted.run.id, 'RUNNING']),
    );
    expect(stealth.rowCount).toBe(0);
    const before = await harness.owner.query<{ status: string }>(
      'SELECT status FROM runs WHERE id = $1',
      [accepted.run.id],
    );
    expect(before.rows[0]?.status).toBe('LEASED');

    await harness.app.claimLease(runner.id, accepted.token, accepted.manifest.digest);
    await expect(
      withActor(harness.app.pool, 'usr_outsider', (tx) =>
        tx.query('SELECT runner_set_run_status($1, $2, $3)', [accepted.run.id, 'RUNNING', '']),
      ),
    ).rejects.toThrow(/runner write denied|42501/i);
    const tokenHash = await hashLeaseToken(accepted.token);
    await withActor(harness.app.pool, null, (tx) =>
      tx.query('SELECT runner_set_run_status($1, $2, $3)', [accepted.run.id, 'RUNNING', tokenHash]),
    );
    const row = await harness.owner.query<{ status: string }>(
      'SELECT status FROM runs WHERE id = $1',
      [accepted.run.id],
    );
    expect(row.rows[0]?.status).toBe('RUNNING');
  });
});
