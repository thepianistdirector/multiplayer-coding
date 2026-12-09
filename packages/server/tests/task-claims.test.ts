import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { DomainError, RUN_STATUSES, TERMINAL_RUN_STATUSES, type ProjectRole, type RunStatus, type TaskRevisionFields, type TaskStatus } from '@multiplayer/domain';
import { MultiplayerApp } from '../src/app.js';
import { PgApp } from '../src/pg/app.js';
import { withActor } from '../src/pg/client.js';
import { TASK_EFFORT_LEVELS, type Task, type TaskModelRequirement } from '../src/models.js';
import { createFileBackedApp, loadDatabase, persistDatabase } from '../src/persist.js';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';

const fields: TaskRevisionFields = {
  title: 'Implement task claims',
  goal: 'Prevent duplicate work.',
  body: 'Save the claimant.',
  acceptanceCriteria: ['Only one person can claim a task.'],
  repositoryId: null,
  baseSha: null,
  allowedPaths: ['packages/server/**'],
  prohibitedPaths: [],
  requiredCommands: ['pnpm test'],
  networkPolicy: 'none',
  secretScope: [],
  maxExecutionPermissions: ['workspace-write'],
  expectedArtifactType: 'pull_request',
};
const requirement: TaskModelRequirement = {
  allowed: [
    { provider: 'openai', model: 'gpt-6-astra', minEffort: 'high' },
    { provider: 'anthropic', model: 'claude-fable-5-1', minEffort: 'medium' },
    { provider: 'google', model: 'gemini', minEffort: 'high' },
  ],
  note: 'Any listed option is acceptable.',
};

// The same cases run in the regular file suite and the TEST_PG=1 database matrix.
describe('task claims and model requirements', () => {
  let app: TestApp;
  let task: Task;
  let projectId: string;

  async function setStatus(status: TaskStatus) {
    if (app instanceof MultiplayerApp) {
      app.db.tasks.find((item) => item.id === task.id)!.status = status;
    } else {
      await ownerTestPool()!.query('UPDATE tasks SET status = $2 WHERE id = $1', [task.id, status]);
    }
  }

  async function setRole(userId: string, role: ProjectRole) {
    if (app instanceof MultiplayerApp) {
      app.db.projectMembers.find((item) => item.projectId === projectId && item.userId === userId)!.role = role;
    } else {
      await ownerTestPool()!.query('UPDATE project_members SET role = $3 WHERE project_id = $1 AND user_id = $2', [projectId, userId, role]);
    }
  }

  async function savedTask() {
    return (await app.getScopedTask('task-claims', task.id, 'usr_owner')).task;
  }

  async function makePrivate() {
    if (app instanceof MultiplayerApp) {
      app.db.projects.find((project) => project.id === projectId)!.visibility = 'PRIVATE';
    } else {
      await ownerTestPool()!.query("UPDATE projects SET visibility = 'PRIVATE' WHERE id = $1", [projectId]);
    }
  }

  async function removeClaimant() {
    if (app instanceof MultiplayerApp) {
      app.db.projectMembers = app.db.projectMembers.filter((member) => member.userId !== 'usr_alice');
    } else {
      await ownerTestPool()!.query('DELETE FROM project_members WHERE project_id = $1 AND user_id = $2', [projectId, 'usr_alice']);
    }
  }

  async function acceptExecution() {
    await app.grantBuilder('usr_owner', projectId, 'usr_alice');
    await app.claimTask('usr_alice', task.id);
    const runner = await app.pairRunner('usr_alice', { name: 'Claims runner', ownership: 'PERSONAL', publicKey: 'public-key' });
    const pledge = await app.offerPledge('usr_alice', {
      taskId: task.id, runnerId: runner.id, adapter: 'simulated', capabilityLabel: 'claims-test',
      maxDurationMs: 60_000, maxAttempts: 1, autoStart: true, workspaceWrite: true,
      networkPolicy: 'none', signature: 'fixture-signature',
    });
    return app.acceptPledge('usr_owner', pledge.id);
  }

  async function setRunStatus(runId: string, status: RunStatus) {
    if (app instanceof MultiplayerApp) {
      app.db.runs.find((run) => run.id === runId)!.status = status;
    } else {
      await ownerTestPool()!.query('UPDATE runs SET status = $2 WHERE id = $1', [runId, status]);
    }
  }

  async function disableLease(leaseId: string, reason: 'expired' | 'revoked' | 'claimed') {
    if (app instanceof MultiplayerApp) {
      const lease = app.db.leases.find((item) => item.id === leaseId)!;
      if (reason === 'expired') lease.expiresAt = Date.now() - 1;
      if (reason === 'revoked') lease.revokedAt = Date.now();
      if (reason === 'claimed') lease.claimedAt = Date.now();
    } else {
      const column = { expired: 'expires_at', revoked: 'revoked_at', claimed: 'claimed_at' }[reason];
      await ownerTestPool()!.query(`UPDATE leases SET ${column} = $2 WHERE id = $1`, [leaseId, Date.now() - 1]);
    }
  }

  async function actorSql(userId: string, sql: string, values: unknown[] = []) {
    if (!(app instanceof PgApp)) throw new Error('Postgres fixture required');
    return withActor(app.pool, userId, (tx) => tx.query(sql, values));
  }

  beforeEach(async () => {
    app = await createTestApp();
    for (const name of ['owner', 'alice', 'bob', 'outsider']) {
      await app.createSeedUser({
        id: `usr_${name}`, email: `${name}@claims.local.test`, username: `claims_${name}`,
        displayName: `Claim ${name}`, password: 'password123',
      });
    }
    const project = await app.createSeedProject('usr_owner', {
      name: 'Task claims', slug: 'task-claims', tagline: 'Avoid duplicate work',
      descriptionMarkdown: 'Claim tasks.', visibility: 'PUBLIC', kind: 'OPEN_SOURCE',
    });
    projectId = project.id;
    await app.joinCommunity('usr_alice', projectId);
    await app.joinCommunity('usr_bob', projectId);
    task = await app.createTask('usr_owner', projectId, fields);
    // This suite exercises pre-publication legacy claims; ordinary new drafts are covered separately.
    if (app instanceof MultiplayerApp) app.db.taskPublicationEntries.find(entry => entry.taskId === task.id)!.state = 'LEGACY_UNREVIEWED';
    else await ownerTestPool()!.query("UPDATE task_publication_entries SET state='LEGACY_UNREVIEWED' WHERE task_id=$1", [task.id]);
  });

  it('initializes both fields to null and exposes an unclaimed, unconfigured brief', async () => {
    expect(task.claim).toBeNull();
    expect(task.modelRequirement).toBeNull();
    // PostgreSQL reads explicitly hydrate optional null metadata; file rows may omit it.
    const normalizeOptionalMetadata = (row: Task) => ({
      ...row,
      supersession: row.supersession ?? null,
      planningRequirements: row.planningRequirements ?? null,
      planningSourceEvidence: row.planningSourceEvidence ?? null,
    });
    expect(normalizeOptionalMetadata(await savedTask())).toEqual(normalizeOptionalMetadata(task));
    const { markdown } = await app.getTaskWorkBrief('task-claims', task.id, null);
    expect(markdown).toContain('### Claimed by\n\nNot claimed.');
    expect(markdown).toContain('### Required model\n\nNot configured.');
    expect(markdown).toContain('### Required effort\n\nNot configured.');
  });

  it.each(['BACKLOG', 'READY'] as const)('claims %s and restores that status on release', async (status) => {
    await setStatus(status);
    const before = Date.now();
    const claimed = await app.claimTask('usr_alice', task.id, '  Preparing this task  ');
    expect(claimed.status).toBe('CLAIMED');
    expect(claimed.claim).toEqual({
      userId: 'usr_alice', claimedAt: expect.any(Number), note: 'Preparing this task', previousStatus: status,
    });
    expect(claimed.claim!.claimedAt).toBeGreaterThanOrEqual(before);
    expect(claimed.claim!.claimedAt).toBeLessThanOrEqual(Date.now());
    expect(await savedTask()).toEqual(claimed);
    const released = await app.releaseTaskClaim('usr_alice', task.id);
    expect(released.status).toBe(status);
    expect(released.claim).toBeNull();
    expect(await savedTask()).toEqual(released);
  });

  it('returns the same claim on repeated calls without replacing its note or timestamp', async () => {
    const original = structuredClone(await app.claimTask('usr_alice', task.id, 'First'));
    expect(await app.claimTask('usr_alice', task.id, 'Second')).toEqual(original);
    expect(await app.claimTask('usr_alice', task.id, 'x'.repeat(281))).toEqual(original);
    expect(await savedTask()).toEqual(original);
  });

  it('preserves a newer model edit when two editors save from the same version', async () => {
    const first = { allowed: [requirement.allowed[0]!], note: 'First editor' };
    const second = { allowed: [requirement.allowed[1]!], note: 'Second editor' };
    const results = await Promise.allSettled([
      app.setTaskModelRequirement('usr_owner', task.id, first, null),
      app.setTaskModelRequirement('usr_owner', task.id, second, null),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({ reason: { code: 'CONFLICT' } });
    const saved = structuredClone((await savedTask()).modelRequirement);
    expect([first, second]).toContainEqual(saved);
    await expect(app.setTaskModelRequirement('usr_owner', task.id, null, null)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await savedTask()).modelRequirement).toEqual(saved);
    await app.setTaskModelRequirement('usr_owner', task.id, null, saved);
    expect((await savedTask()).modelRequirement).toBeNull();
  });

  it('rejects another claimant and an ordinary member releasing another person’s task', async () => {
    const original = structuredClone(await app.claimTask('usr_alice', task.id));
    await expect(app.claimTask('usr_bob', task.id)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await expect(app.releaseTaskClaim('usr_bob', task.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(app.releaseTaskClaim('usr_outsider', task.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await savedTask()).toEqual(original);
  });

  it.each(['BACKLOG', 'READY'] as const)('lets a former member release their own %s claim', async (status) => {
    await setStatus(status);
    await app.claimTask('usr_alice', task.id);
    if (app instanceof MultiplayerApp) {
      app.db.projectMembers = app.db.projectMembers.filter((member) => member.userId !== 'usr_alice');
    } else {
      await ownerTestPool()!.query('DELETE FROM project_members WHERE project_id = $1 AND user_id = $2', [projectId, 'usr_alice']);
    }
    const released = await app.releaseTaskClaim('usr_alice', task.id);
    expect(released.status).toBe(status);
    expect(released.claim).toBeNull();
    expect(await savedTask()).toEqual(released);
    await expect(app.claimTask('usr_alice', task.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('allows exactly one winner when different members claim concurrently', async () => {
    const results = await Promise.allSettled([
      app.claimTask('usr_alice', task.id), app.claimTask('usr_bob', task.id),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const failed = results.find((result) => result.status === 'rejected');
    expect(failed).toMatchObject({ reason: { code: 'INVALID_STATE' } });
    const winner = results.find((result) => result.status === 'fulfilled');
    expect(winner).toMatchObject({ value: await savedTask() });
  });

  it.each(['READY', 'CLAIMED', 'IN_PROGRESS', 'DONE'] as const)('does not reveal a private task in %s through claim or release', async (status) => {
    await setStatus(status);
    await makePrivate();
    for (const id of [task.id, 'tsk_missing']) {
      await expect(app.claimTask('usr_outsider', id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(app.releaseTaskClaim('usr_outsider', id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
    await expect(app.getScopedTask('task-claims', task.id, 'usr_outsider')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await savedTask()).status).toBe(status);
  });

  it.each(['BACKLOG', 'READY'] as const)('returns only a receipt to a former claimant of a private %s task', async (status) => {
    await setStatus(status);
    await app.claimTask('usr_alice', task.id, 'Private claimant note');
    await app.setTaskModelRequirement('usr_owner', task.id, requirement);
    await makePrivate();
    await removeClaimant();
    await expect(app.getScopedTask('task-claims', task.id, 'usr_alice')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const released = await app.releaseTaskClaim('usr_alice', task.id);
    expect(released).toEqual({ id: task.id, status, claim: null, released: true });
    const saved = await savedTask();
    expect(saved.claim).toBeNull();
    expect(saved.modelRequirement).toEqual(requirement);
    expect(saved.fields).toEqual(fields);
    await expect(app.releaseTaskClaim('usr_alice', task.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('lists the quests a person holds, only while they can still read them', async () => {
    expect(await app.listClaimedQuests('usr_alice')).toEqual([]);
    await app.claimTask('usr_alice', task.id, null);
    const listed = await app.listClaimedQuests('usr_alice');
    expect(listed).toEqual([
      expect.objectContaining({ taskId: task.id, title: fields.title, status: 'CLAIMED', projectSlug: 'task-claims', projectName: 'Task claims' }),
    ]);
    expect(listed[0]!.claimedAt).toBeGreaterThan(0);
    expect(await app.listClaimedQuests('usr_bob')).toEqual([]);
    if (!(app instanceof MultiplayerApp)) {
      // Older rows store "not superseded" as JSON null rather than SQL NULL; both are listed.
      await ownerTestPool()!.query("UPDATE tasks SET supersession = 'null'::jsonb WHERE id = $1", [task.id]);
      expect((await app.listClaimedQuests('usr_alice')).map((row) => row.taskId)).toEqual([task.id]);
    }
    await makePrivate();
    await removeClaimant();
    expect(await app.listClaimedQuests('usr_alice')).toEqual([]);
  });

  it('rejects release by claimant or maintainer during a real running execution', async () => {
    const accepted = await acceptExecution();
    await app.claimLease(accepted.run.runnerId, accepted.token, accepted.manifest.digest);
    await app.markRunRunning(accepted.run.id, accepted.token);
    const original = structuredClone(await savedTask());
    expect(original.status).toBe('CLAIMED');
    for (const userId of ['usr_alice', 'usr_owner']) {
      await expect(app.releaseTaskClaim(userId, task.id)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    }
    await expect(app.claimTask('usr_bob', task.id)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect(await savedTask()).toEqual(original);
  });

  it('releases only the caller’s own plain claim, once, with the holder checked in the same step', async () => {
    await app.claimTask('usr_alice', task.id, null);
    expect(await app.releaseOwnTaskClaim('usr_owner', task.id)).toBe(false);
    expect((await savedTask()).claim?.userId).toBe('usr_alice');
    expect(await app.releaseOwnTaskClaim('usr_alice', task.id)).toBe(true);
    const released = await savedTask();
    expect(released.claim).toBeNull();
    expect(released.status).not.toBe('CLAIMED');
    expect(await app.releaseOwnTaskClaim('usr_alice', task.id)).toBe(false);
    await app.claimTask('usr_bob', task.id, null);
    // A stale second press by the earlier holder leaves the new claim alone.
    expect(await app.releaseOwnTaskClaim('usr_alice', task.id)).toBe(false);
    expect((await savedTask()).claim?.userId).toBe('usr_bob');
  });

  it('lets a former member release their own claim on a public quest, once', async () => {
    await app.claimTask('usr_alice', task.id, null);
    await removeClaimant();
    expect(await app.releaseOwnTaskClaim('usr_alice', task.id)).toBe(true);
    expect((await savedTask()).claim).toBeNull();
    expect(await app.releaseOwnTaskClaim('usr_alice', task.id)).toBe(false);
    await app.claimTask('usr_bob', task.id, null);
    expect(await app.releaseOwnTaskClaim('usr_alice', task.id)).toBe(false);
    expect((await savedTask()).claim?.userId).toBe('usr_bob');
  });

  it('refuses the caller’s own release during a real running execution', async () => {
    const accepted = await acceptExecution();
    await app.claimLease(accepted.run.runnerId, accepted.token, accepted.manifest.digest);
    await app.markRunRunning(accepted.run.id, accepted.token);
    await expect(app.releaseOwnTaskClaim('usr_alice', task.id)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect((await savedTask()).claim?.userId).toBe('usr_alice');
  });

  it('blocks every non-terminal run even when its lease is already revoked', async () => {
    const accepted = await acceptExecution();
    await disableLease(accepted.lease.id, 'revoked');
    for (const status of RUN_STATUSES.filter((value) => !TERMINAL_RUN_STATUSES.includes(value))) {
      await setRunStatus(accepted.run.id, status);
      await expect(app.releaseTaskClaim('usr_alice', task.id)).rejects.toMatchObject({ code: 'INVALID_STATE' });
      expect((await savedTask()).claim?.userId).toBe('usr_alice');
    }
  });

  it.each(['expired', 'revoked', 'claimed'] as const)('blocks an outstanding unused lease until it is %s', async (reason) => {
    const accepted = await acceptExecution();
    await setRunStatus(accepted.run.id, 'COMPLETED');
    for (const userId of ['usr_alice', 'usr_owner']) {
      await expect(app.releaseTaskClaim(userId, task.id)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    }
    await disableLease(accepted.lease.id, reason);
    expect((await app.releaseTaskClaim('usr_alice', task.id)).claim).toBeNull();
  });

  it.each(TERMINAL_RUN_STATUSES)('allows release after a %s run when no executable lease remains', async (status) => {
    const accepted = await acceptExecution();
    await setRunStatus(accepted.run.id, status);
    await disableLease(accepted.lease.id, 'expired');
    expect((await app.releaseTaskClaim('usr_alice', task.id)).claim).toBeNull();
  });

  it('still blocks private active execution after the claimant loses read access', async () => {
    await acceptExecution();
    await makePrivate();
    await removeClaimant();
    await expect(app.releaseTaskClaim('usr_alice', task.id)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect((await savedTask()).claim?.userId).toBe('usr_alice');
  });

  it.runIf(process.env.TEST_PG === '1')('rejects direct claim and requirement writes by ordinary members at the SQL boundary', async () => {
    const claim = { userId: 'usr_bob', claimedAt: Date.now(), previousStatus: 'READY', note: null };
    await expect(actorSql('usr_bob', 'UPDATE tasks SET claim = $2::jsonb WHERE id = $1', [task.id, JSON.stringify(claim)]))
      .rejects.toMatchObject({ code: '42501' });
    await app.claimTask('usr_alice', task.id);
    const original = structuredClone(await savedTask());
    for (const userId of ['usr_alice', 'usr_bob', 'usr_owner']) {
      await expect(actorSql(userId, 'UPDATE tasks SET claim = NULL WHERE id = $1', [task.id]))
        .rejects.toMatchObject({ code: '42501' });
    }
    await expect(actorSql('usr_bob', 'UPDATE tasks SET claim = $2::jsonb WHERE id = $1', [task.id, JSON.stringify(claim)]))
      .rejects.toMatchObject({ code: '42501' });
    await expect(actorSql('usr_bob', 'UPDATE tasks SET model_requirement = $2::jsonb WHERE id = $1', [task.id, JSON.stringify(requirement)]))
      .rejects.toMatchObject({ code: '42501' });
    await expect(actorSql('usr_bob', 'SELECT * FROM claim_task_guarded($1, NULL)', [task.id]))
      .rejects.toMatchObject({ code: '22023' });
    await expect(actorSql('usr_bob', 'SELECT release_task_claim_guarded($1)', [task.id]))
      .rejects.toMatchObject({ code: '42501' });
    expect(await savedTask()).toEqual(original);
  });

  it.runIf(process.env.TEST_PG === '1')('guards claim and requirement values during SQL INSERT too', async () => {
    const sql = `INSERT INTO tasks (id, project_id, title, status, revision, revision_id, revision_hash, fields, created_at, claim, model_requirement)
      SELECT $2, project_id, title, status, revision, revision_id, revision_hash, fields, created_at, $3::jsonb, $4::jsonb FROM tasks WHERE id = $1`;
    await expect(actorSql('usr_bob', sql, [task.id, 'tsk_forged_claim', JSON.stringify({ userId: 'usr_bob' }), null]))
      .rejects.toMatchObject({ code: '42501' });
    await expect(actorSql('usr_bob', sql, [task.id, 'tsk_forged_requirement', null, JSON.stringify(requirement)]))
      .rejects.toMatchObject({ code: '42501' });
    expect((await app.listProjectTasks('task-claims', 'usr_owner')).tasks).toHaveLength(1);
  });

  it.runIf(process.env.TEST_PG === '1')('uses the task.create project-role mapping for direct SQL requirement updates', async () => {
    for (const role of ['MEMBER', 'BUILDER', 'REVIEWER', 'OBSERVER', 'SPONSOR'] as const) {
      await setRole('usr_bob', role);
      await expect(actorSql('usr_bob', 'UPDATE tasks SET model_requirement = $2::jsonb WHERE id = $1', [task.id, JSON.stringify(requirement)]))
        .rejects.toMatchObject({ code: '42501' });
    }
    for (const role of ['MAINTAINER', 'ADMIN', 'OWNER'] as const) {
      const userId = role === 'OWNER' ? 'usr_owner' : 'usr_bob';
      if (role !== 'OWNER') await setRole(userId, role);
      await actorSql(userId, 'UPDATE tasks SET model_requirement = $2::jsonb WHERE id = $1', [task.id, JSON.stringify(requirement)]);
      expect((await savedTask()).modelRequirement).toEqual(requirement);
      await actorSql(userId, 'UPDATE tasks SET model_requirement = NULL WHERE id = $1', [task.id]);
      expect((await savedTask()).modelRequirement).toBeNull();
    }
  });

  it.runIf(process.env.TEST_PG === '1')('returns a minimal SQL receipt for a hidden task and removes the old full-row endpoint', async () => {
    await makePrivate();
    for (const taskId of [task.id, 'tsk_missing']) {
      const anonymous = await actorSql('', 'SELECT release_task_claim_guarded($1) AS receipt', [taskId]);
      expect(anonymous.rows[0]?.receipt).toBeNull();
    }
    await app.claimTask('usr_alice', task.id);
    await removeClaimant();
    const result = await actorSql('usr_alice', 'SELECT release_task_claim_guarded($1) AS receipt', [task.id]);
    expect(result.rows[0]?.receipt).toEqual({ id: task.id, status: 'READY', claim: null, released: true });
    const old = await actorSql('usr_alice', "SELECT to_regprocedure('public.release_task_claim_by_claimant(text)') AS endpoint");
    expect(old.rows[0]?.endpoint).toBeNull();
  });

  it.each(['BACKLOG', 'READY'] as const)('lets a maintainer release a claim originally in %s', async (status) => {
    await setStatus(status);
    await setRole('usr_bob', 'MAINTAINER');
    await app.claimTask('usr_alice', task.id);
    const released = await app.releaseTaskClaim('usr_bob', task.id);
    expect(released.status).toBe(status);
    expect(released.claim).toBeNull();
    expect(await savedTask()).toEqual(released);
  });

  it('rejects release of an unclaimed task', async () => {
    await expect(app.releaseTaskClaim('usr_owner', task.id)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await expect(app.releaseTaskClaim('usr_alice', task.id)).rejects.toMatchObject({ code: 'INVALID_STATE' });
  });

  it.each(['DONE', 'CANCELLED', 'IN_PROGRESS', 'BLOCKED', 'IN_REVIEW', 'CLAIMED'] as const)(
    'rejects claiming a task with status %s', async (status) => {
      await setStatus(status);
      await expect(app.claimTask('usr_alice', task.id)).rejects.toMatchObject({ code: 'INVALID_STATE' });
      await expect(app.claimTask('usr_alice', task.id, 'x'.repeat(281))).rejects.toMatchObject({ code: 'INVALID_STATE' });
      expect((await savedTask()).status).toBe(status);
    },
  );

  it('does not reclaim or rewind a claimed task that is already underway', async () => {
    await app.claimTask('usr_alice', task.id);
    await setStatus('IN_PROGRESS');
    await expect(app.claimTask('usr_alice', task.id)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await expect(app.releaseTaskClaim('usr_alice', task.id)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect((await savedTask()).status).toBe('IN_PROGRESS');
  });

  it('rejects a non-member and a member whose role cannot post in channels', async () => {
    await expect(app.claimTask('usr_outsider', task.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await setRole('usr_alice', 'OBSERVER');
    await expect(app.claimTask('usr_alice', task.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await savedTask()).claim).toBeNull();
  });

  it('validates and trims claim notes without writing invalid input', async () => {
    for (const note of ['x'.repeat(281), 42]) {
      await expect(app.claimTask('usr_alice', task.id, note as string)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
      expect((await savedTask()).claim).toBeNull();
    }
    expect((await app.claimTask('usr_alice', task.id, '  ')).claim?.note).toBeNull();
    await app.releaseTaskClaim('usr_alice', task.id);
    expect((await app.claimTask('usr_alice', task.id, ` ${'x'.repeat(280)} `)).claim?.note).toHaveLength(280);
  });

  it('requires the updateTask capability to set or clear the model requirement', async () => {
    for (const userId of ['usr_alice', 'usr_outsider']) {
      await expect(app.setTaskModelRequirement(userId, task.id, requirement)).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(app.setTaskModelRequirement(userId, task.id, null)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    }
    await setRole('usr_bob', 'MAINTAINER');
    expect((await app.setTaskModelRequirement('usr_bob', task.id, requirement)).modelRequirement).toEqual(requirement);
  });

  const invalidRequirements: Array<[string, unknown]> = [
    ['empty list', { allowed: [], note: null }],
    ['too many options', { allowed: Array(9).fill(requirement.allowed[0]), note: null }],
    ['bad effort', { allowed: [{ ...requirement.allowed[0], minEffort: 'ultra' }], note: null }],
    ['missing effort', { allowed: [{ provider: 'openai', model: 'astra' }], note: null }],
    ['blank provider', { allowed: [{ ...requirement.allowed[0], provider: '  ' }], note: null }],
    ['long provider', { allowed: [{ ...requirement.allowed[0], provider: 'p'.repeat(41) }], note: null }],
    ['numeric provider', { allowed: [{ ...requirement.allowed[0], provider: 1 }], note: null }],
    ['blank model', { allowed: [{ ...requirement.allowed[0], model: ' ' }], note: null }],
    ['long model', { allowed: [{ ...requirement.allowed[0], model: 'm'.repeat(81) }], note: null }],
    ['null model', { allowed: [{ ...requirement.allowed[0], model: null }], note: null }],
    ['long note', { allowed: requirement.allowed, note: 'n'.repeat(281) }],
    ['non-text note', { allowed: requirement.allowed, note: 10 }],
    ['missing note', { allowed: requirement.allowed }],
    ['null option', { allowed: [null], note: null }],
    ['sparse options', { allowed: Array(1), note: null }],
    ['missing options', { note: null }],
    ['non-array options', { allowed: {}, note: null }],
    ['non-object requirement', 'openai'],
    ['array requirement', []],
    ['undefined requirement', undefined],
  ];
  it.each(invalidRequirements)('rejects a model requirement with %s', async (_label, value) => {
    const original = structuredClone(await savedTask());
    await expect(app.setTaskModelRequirement('usr_owner', task.id, value as TaskModelRequirement))
      .rejects.toBeInstanceOf(DomainError);
    await expect(app.setTaskModelRequirement('usr_owner', task.id, value as TaskModelRequirement))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(await savedTask()).toEqual(original);
  });

  it('accepts all effort levels, null effort, and maximum sizes while trimming text', async () => {
    const input: TaskModelRequirement = {
      allowed: [
        ...TASK_EFFORT_LEVELS.map((minEffort) => ({ provider: ' openai ', model: ' gpt-6-astra ', minEffort })),
        ...Array.from({ length: 3 }, () => ({ provider: ` ${'p'.repeat(40)} `, model: ` ${'m'.repeat(80)} `, minEffort: null })),
      ],
      note: ` ${'n'.repeat(280)} `,
    };
    const saved = await app.setTaskModelRequirement('usr_owner', task.id, input);
    expect(saved.modelRequirement).toEqual({
      allowed: input.allowed.map((option) => ({ ...option, provider: option.provider.trim(), model: option.model.trim() })),
      note: 'n'.repeat(280),
    });
    expect(await savedTask()).toEqual(saved);
    input.allowed[0]!.model = 'changed outside mutation';
    expect((await savedTask()).modelRequirement?.allowed[0]?.model).toBe('gpt-6-astra');
  });

  it('sets and clears requirements without changing revision data or invalidating a pledge and unused lease', async () => {
    await app.grantBuilder('usr_owner', projectId, 'usr_alice');
    await app.claimTask('usr_alice', task.id);
    const runner = await app.pairRunner('usr_alice', { name: 'Claims runner', ownership: 'PERSONAL', publicKey: 'public-key' });
    const pledge = await app.offerPledge('usr_alice', {
      taskId: task.id, runnerId: runner.id, adapter: 'simulated', capabilityLabel: 'claims-test',
      maxDurationMs: 60_000, maxAttempts: 1, autoStart: true, workspaceWrite: true,
      networkPolicy: 'none', signature: 'fixture-signature',
    });
    const accepted = await app.acceptPledge('usr_owner', pledge.id);
    const original = structuredClone(await savedTask());
    const execution = await app.getRunExecution('task-claims', accepted.run.id, 'usr_owner');
    for (const value of [requirement, null]) {
      const updated = await app.setTaskModelRequirement('usr_owner', task.id, value);
      expect({ ...updated, modelRequirement: original.modelRequirement }).toEqual(original);
      expect((await savedTask()).revisionHash).toBe(original.revisionHash);
      const view = await app.getScopedTaskView('task-claims', task.id, 'usr_owner');
      expect(view.pledges.find((item) => item.id === pledge.id)?.status).toBe('LEASED');
      expect(await app.getRunExecution('task-claims', accepted.run.id, 'usr_owner')).toEqual(execution);
      const runView = await app.getScopedRunView('task-claims', accepted.run.id, 'usr_owner');
      expect(runView.task?.claim).toEqual({
        userId: 'usr_alice', displayName: 'Claim alice', claimedAt: original.claim!.claimedAt, note: null,
      });
      expect(runView.task?.modelRequirement).toEqual(value);
    }
  });

  it('preserves the claim and model requirement when updateTask bumps the revision', async () => {
    const claim = structuredClone((await app.claimTask('usr_alice', task.id, 'Working')).claim);
    await app.setTaskModelRequirement('usr_owner', task.id, requirement);
    const original = structuredClone(await savedTask());
    const updated = await app.updateTask('usr_owner', task.id, { ...fields, title: 'Revised task' });
    expect(updated.revision).toBe(original.revision + 1);
    expect(updated.revisionHash).not.toBe(original.revisionHash);
    expect(updated.claim).toEqual(claim);
    expect(updated.modelRequirement).toEqual(requirement);
    expect(updated.status).toBe('CLAIMED');
    expect(await savedTask()).toEqual(updated);
  });

  it('keeps concurrent claim, model requirement and revision changes', async () => {
    await Promise.all([
      app.claimTask('usr_alice', task.id),
      app.setTaskModelRequirement('usr_owner', task.id, requirement),
      app.updateTask('usr_owner', task.id, { ...fields, title: 'Concurrent revision' }),
    ]);
    const saved = await savedTask();
    expect(saved.claim?.userId).toBe('usr_alice');
    expect(saved.modelRequirement).toEqual(requirement);
    expect(saved.revision).toBe(2);
    expect(saved.title).toBe('Concurrent revision');
  });

  it('resolves the claimant in task summaries, public overview, slot view and configured brief', async () => {
    const claimed = await app.claimTask('usr_alice', task.id);
    await app.setTaskModelRequirement('usr_owner', task.id, requirement);
    const expectedClaim = {
      userId: 'usr_alice', displayName: 'Claim alice', claimedAt: claimed.claim!.claimedAt, note: null,
    };
    const slot = await app.activateBuildSlot('usr_owner', projectId, 'Claimed work', task.id);
    const summaries = [
      (await app.listProjectTasks('task-claims', null)).tasks[0],
      (await app.listPublicProjectOverview('task-claims', null)).tasks[0],
      (await app.getScopedTaskView('task-claims', task.id, null)).task,
      (await app.getScopedBuildSlotView('task-claims', slot.id, null)).task,
    ];
    for (const summary of summaries) {
      expect(summary?.claim).toEqual(expectedClaim);
      expect(summary?.modelRequirement).toEqual(requirement);
    }
    const { markdown } = await app.getTaskWorkBrief('task-claims', task.id, null);
    expect(markdown).toContain(`### Status\n\n\`\`\`text\nCLAIMED\n\`\`\`\n\n### Claimed by\n\n\`\`\`text\nClaim alice since ${new Date(claimed.claim!.claimedAt).toISOString()}`);
    expect(markdown).toContain('### Required model\n\n```text\n- openai / gpt-6-astra · minimum effort high\n- anthropic / claude-fable-5-1 · minimum effort medium\n- google / gemini · minimum effort high\n```');
    expect(markdown).toContain(requirement.note);
    expect(markdown).toContain('### Required effort\n\nhigh, medium\n');
    await app.setTaskModelRequirement('usr_owner', task.id, {
      allowed: [{ provider: 'openai', model: 'gpt-6-astra', minEffort: null }], note: null,
    });
    const noEffort = await app.getTaskWorkBrief('task-claims', task.id, null);
    expect(noEffort.markdown).toContain('### Required model\n\n```text\n- openai / gpt-6-astra\n```');
    expect(noEffort.markdown).toContain('### Required effort\n\nNot configured.');
  });

  it('falls back to the claimant userId when no profile is known', async () => {
    const claim = { userId: 'usr_missing', claimedAt: 123, previousStatus: 'READY', note: null };
    if (app instanceof MultiplayerApp) {
      app.db.tasks.find((item) => item.id === task.id)!.claim = claim as Task['claim'];
    } else {
      await ownerTestPool()!.query('UPDATE tasks SET claim = $2::jsonb WHERE id = $1', [task.id, JSON.stringify(claim)]);
    }
    await setStatus('CLAIMED');
    expect((await app.listProjectTasks('task-claims', null)).tasks[0]?.claim?.displayName).toBe('usr_missing');
    expect((await app.getTaskWorkBrief('task-claims', task.id, null)).markdown).toContain('usr_missing since 1970-01-01T00:00:00.123Z');
  });

  it.skipIf(process.env.TEST_PG === '1')('round-trips both fields and loads old file snapshots with null defaults', async () => {
    if (!(app instanceof MultiplayerApp)) throw new Error('File fixture required');
    const dir = await mkdtemp(path.join(tmpdir(), 'tanduna-task-claims-'));
    const file = path.join(dir, 'app.json');
    try {
      await app.claimTask('usr_alice', task.id, 'Saved note');
      await app.setTaskModelRequirement('usr_owner', task.id, requirement);
      const original = structuredClone(await savedTask());
      // Loading an older row also normalizes the optional supersession field.
      const normalized = { ...original, supersession: original.supersession ?? null };
      await persistDatabase(app.db, file);
      expect((await loadDatabase(file)).tasks[0]).toEqual(normalized);
      const reloaded = await createFileBackedApp(file);
      expect((await reloaded.getScopedTask('task-claims', task.id, 'usr_owner')).task).toEqual(normalized);
      const legacy = JSON.parse(await readFile(file, 'utf8'));
      delete legacy.tasks[0].claim;
      delete legacy.tasks[0].modelRequirement;
      await writeFile(file, JSON.stringify(legacy));
      const loaded = await loadDatabase(file);
      expect(loaded.tasks[0]?.claim).toBeNull();
      expect(loaded.tasks[0]?.modelRequirement).toBeNull();
      await persistDatabase(loaded, file);
      const persisted = JSON.parse(await readFile(file, 'utf8'));
      expect(persisted.tasks[0].claim).toBeNull();
      expect(persisted.tasks[0].modelRequirement).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
