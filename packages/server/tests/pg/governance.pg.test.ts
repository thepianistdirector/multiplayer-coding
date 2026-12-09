import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DomainError, type TaskRevisionFields } from '@multiplayer/domain';
import type { Pool } from 'pg';
import {
  insertUser,
  openPgHarness,
  PG_ENABLED,
  projectInput,
  resetHarness,
  type PgHarness,
} from './harness.js';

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

async function seedActors(harness: PgHarness): Promise<void> {
  await insertUser(harness.owner, {
    id: 'usr_owner',
    email: 'owner@local.test',
    username: 'owner',
  });
  await insertUser(harness.owner, {
    id: 'usr_member',
    email: 'member@local.test',
    username: 'member',
  });
  await insertUser(harness.owner, {
    id: 'usr_out',
    email: 'out@local.test',
    username: 'outsider',
  });
  await insertUser(harness.owner, {
    id: 'usr_obs',
    email: 'obs@local.test',
    username: 'observer',
  });
}

async function generalChannel(owner: Pool, projectId: string): Promise<string> {
  const result = await owner.query<{ id: string }>(
    `SELECT id FROM channels WHERE project_id = $1 AND name = 'general'`,
    [projectId],
  );
  const id = result.rows[0]?.id;
  if (!id) throw new Error('missing general channel');
  return id;
}

describe.skipIf(!PG_ENABLED)('governance pg', () => {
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

  it('posts a message, is idempotent on nonce, and rejects outsider/observer writes', async () => {
    await seedActors(harness);
    const project = await harness.app.createSeedProject('usr_owner', projectInput('gov-chat'));
    await harness.app.joinCommunity('usr_member', project.id);
    await harness.app.joinCommunity('usr_obs', project.id);
    await harness.owner.query(
      `UPDATE project_members SET role = 'OBSERVER' WHERE project_id = $1 AND user_id = $2`,
      [project.id, 'usr_obs'],
    );
    const channelId = await generalChannel(harness.owner, project.id);

    const first = await harness.app.postMessage('usr_member', channelId, 'hello', 'nce_dup');
    expect(first.body).toBe('hello');
    expect(first.authorUserId).toBe('usr_member');
    expect(first.authorType).toBe('HUMAN');
    expect(first.nonce).toBe('nce_dup');
    expect(first.id.startsWith('msg_')).toBe(true);

    const replay = await harness.app.postMessage('usr_member', channelId, 'ignored', 'nce_dup');
    expect(replay.id).toBe(first.id);
    expect(replay.body).toBe('hello');

    await expect(harness.app.postMessage('usr_obs', channelId, 'nope')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(harness.app.postMessage('usr_out', channelId, 'nope')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(harness.app.postMessage('usr_member', 'chn_missing', 'nope')).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Channel not found',
    });
  });

  it('runs create → openVote → vote → decide and enforces the state machine', async () => {
    await seedActors(harness);
    const project = await harness.app.createSeedProject('usr_owner', projectInput('gov-prop'));
    await harness.app.joinCommunity('usr_member', project.id);

    const proposal = await harness.app.createProposal(
      'usr_member',
      project.id,
      'Ship flora',
      'Let us tick.',
    );
    expect(proposal.status).toBe('DISCUSSION');
    expect(proposal.revision).toBe(1);
    expect(proposal.authorUserId).toBe('usr_member');

    await expect(harness.app.vote('usr_member', proposal.id, 'yes')).rejects.toMatchObject({
      code: 'INVALID_STATE',
      message: 'Proposal is not voting',
    });
    await expect(harness.app.decideProposal('usr_owner', proposal.id, true)).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });
    await expect(harness.app.openVote('usr_member', proposal.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });

    const voting = await harness.app.openVote('usr_owner', proposal.id);
    expect(voting.status).toBe('VOTING');
    // Reopening an already opened vote is an intentional idempotent retry.
    // It must retain the original electorate, time and proposal revision.
    const beforeReplay = await harness.owner.query(
      'SELECT status, poll_mode, vote_opened_at, vote_snapshot, revision FROM proposals WHERE id = $1',
      [proposal.id],
    );
    expect(await harness.app.openVote('usr_owner', proposal.id)).toEqual(voting);
    const afterReplay = await harness.owner.query(
      'SELECT status, poll_mode, vote_opened_at, vote_snapshot, revision FROM proposals WHERE id = $1',
      [proposal.id],
    );
    expect(afterReplay.rows).toEqual(beforeReplay.rows);

    await harness.app.vote('usr_member', proposal.id, 'yes');
    await harness.app.vote('usr_member', proposal.id, 'no');
    await harness.app.vote('usr_owner', proposal.id, 'yes');
    const votes = await harness.owner.query<{ user_id: string; option: string }>(
      'SELECT user_id, option FROM votes WHERE proposal_id = $1 ORDER BY user_id',
      [proposal.id],
    );
    expect(votes.rows).toEqual([
      { user_id: 'usr_member', option: 'no' },
      { user_id: 'usr_owner', option: 'yes' },
    ]);

    await expect(harness.app.decideProposal('usr_member', proposal.id, true)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    const decided = await harness.app.decideProposal('usr_owner', proposal.id, true);
    expect(decided.status).toBe('DECIDED_APPROVED');
    await expect(harness.app.openVote('usr_owner', proposal.id)).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });

    const rejectedProject = await harness.app.createSeedProject('usr_owner', projectInput('gov-prop-2'));
    const other = await harness.app.createProposal('usr_owner', rejectedProject.id, 'No', 'Nope');
    await harness.app.openVote('usr_owner', other.id);
    const rejected = await harness.app.decideProposal('usr_owner', other.id, false);
    expect(rejected.status).toBe('DECIDED_REJECTED');

    const unvoted = await harness.app.createProposal('usr_owner', rejectedProject.id, 'Stale', 'Never voted');
    expect(await harness.app.decideProposal('usr_owner', unvoted.id, false)).toMatchObject({ status: 'CANCELLED', approvedOptionKey: null });
    expect(await harness.app.decideProposal('usr_owner', unvoted.id, false)).toMatchObject({ status: 'CANCELLED' }); // retried decline
    expect((await harness.app.getScopedProposal('gov-prop-2', unvoted.id, 'usr_owner')).proposal.status).toBe('CANCELLED');
  });

  it('rejects outsider and anon proposal mutations with NOT_FOUND or FORBIDDEN parity', async () => {
    await seedActors(harness);
    const pub = await harness.app.createSeedProject('usr_owner', projectInput('gov-pub-prop'));
    const priv = await harness.app.createSeedProject(
      'usr_owner',
      projectInput('gov-priv-prop', { visibility: 'PRIVATE', kind: 'PRIVATE_COMMERCIAL' }),
    );
    const publicProposal = await harness.app.createProposal('usr_owner', pub.id, 'Public', 'Body');
    const privateProposal = await harness.app.createProposal('usr_owner', priv.id, 'Secret', 'Body');

    await expect(
      harness.app.createProposal('usr_out', pub.id, 'Nope', 'Nope'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      harness.app.createProposal('usr_out', priv.id, 'Nope', 'Nope'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await expect(harness.app.openVote('usr_out', publicProposal.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(harness.app.openVote('usr_out', privateProposal.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(harness.app.vote('usr_out', publicProposal.id, 'yes')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(harness.app.decideProposal('usr_out', privateProposal.id, true)).rejects.toMatchObject(
      { code: 'NOT_FOUND' },
    );
    await expect(harness.app.openVote('usr_owner', 'prp_missing')).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Proposal not found',
    });
  });

  it('creates a task and invalidates matching pledges and unclaimed leases on update', async () => {
    await seedActors(harness);
    const project = await harness.app.createSeedProject('usr_owner', projectInput('gov-task'));
    await harness.app.joinCommunity('usr_member', project.id);

    await expect(
      harness.app.createTask('usr_member', project.id, taskFields()),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      harness.app.createTask('usr_out', project.id, taskFields()),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const task = await harness.app.createTask('usr_owner', project.id, taskFields());
    expect(task.status).toBe('READY');
    expect(task.revision).toBe(1);
    expect(task.title).toBe('Implement alien flora tick');
    expect(task.revisionHash.length).toBeGreaterThan(10);

    const at = Date.now();
    await harness.owner.query(
      `INSERT INTO runners (
         id, ownership, owner_user_id, project_id, name, status, public_key, pairing_code_hash, created_at
       ) VALUES ('rnr_1', 'PERSONAL', 'usr_member', $1, 'laptop', 'ONLINE', 'pk', null, $2)`,
      [project.id, at],
    );
    await harness.owner.query(
      `INSERT INTO pledges (
         id, project_id, task_id, task_revision_hash, runner_id, contributor_id, adapter,
         capability_label, max_duration_ms, max_attempts, auto_start, workspace_write,
         network_policy, status, signature, expires_at, created_at
       ) VALUES
         ('plg_live', $1, $2, $3, 'rnr_1', 'usr_member', 'simulated', 'sim', 1000, 1, true, true,
          'none', 'ACCEPTED', 'sig', $4, $4),
         ('plg_done', $1, $2, $3, 'rnr_1', 'usr_member', 'simulated', 'sim', 1000, 1, true, true,
          'none', 'COMPLETED', 'sig', $4, $4),
         ('plg_run', $1, $2, $3, 'rnr_1', 'usr_member', 'simulated', 'sim', 1000, 1, true, true,
          'none', 'RUNNING', 'sig', $4, $4)`,
      [project.id, task.id, task.revisionHash, at + 60_000],
    );
    await harness.owner.query(
      `INSERT INTO manifests (id, digest, manifest) VALUES ('man_1', 'dig', '{}'::jsonb)`,
    );
    await harness.owner.query(
      `INSERT INTO runs (
         id, project_id, task_id, pledge_id, runner_id, status, branch, pull_request_id, checkpoint, created_at
       ) VALUES ('run_1', $1, $2, 'plg_live', 'rnr_1', 'LEASED', null, null, null, $3)`,
      [project.id, task.id, at],
    );
    await harness.owner.query(
      `INSERT INTO leases (
         id, pledge_id, run_id, runner_id, manifest_id, manifest_digest, token_hash,
         expires_at, claimed_at, revoked_at
       ) VALUES
         ('lease_open', 'plg_live', 'run_1', 'rnr_1', 'man_1', 'dig', 'tok-open', $1, null, null),
         ('lease_used', 'plg_live', 'run_1', 'rnr_1', 'man_1', 'dig', 'tok-used', $1, $1, null)`,
      [at],
    );

    const updated = await harness.app.updateTask('usr_owner', task.id, {
      ...task.fields,
      acceptanceCriteria: [...task.fields.acceptanceCriteria, 'docs updated'],
    });
    expect(updated.revision).toBe(2);
    expect(updated.revisionId).not.toBe(task.revisionId);
    expect(updated.revisionHash).not.toBe(task.revisionHash);
    expect(updated.fields.acceptanceCriteria).toContain('docs updated');

    const pledges = await harness.owner.query<{ id: string; status: string }>(
      `SELECT id, status FROM pledges WHERE task_id = $1 ORDER BY id`,
      [task.id],
    );
    expect(pledges.rows).toEqual([
      { id: 'plg_done', status: 'COMPLETED' },
      { id: 'plg_live', status: 'INVALIDATED' },
      { id: 'plg_run', status: 'RUNNING' },
    ]);
    const leases = await harness.owner.query<{ id: string; revoked_at: string | number | null }>(
      `SELECT id, revoked_at FROM leases ORDER BY id`,
    );
    const byId = Object.fromEntries(leases.rows.map((row) => [row.id, row.revoked_at]));
    expect(byId.lease_open).not.toBeNull();
    expect(byId.lease_used).toBeNull();

    const sameHash = await harness.app.updateTask('usr_owner', updated.id, updated.fields);
    expect(sameHash.revision).toBe(3);
    expect(sameHash.revisionHash).toBe(updated.revisionHash);
    const afterSame = await harness.owner.query<{ status: string }>(
      `SELECT status FROM pledges WHERE id = 'plg_live'`,
    );
    expect(afterSame.rows[0]?.status).toBe('INVALIDATED');

    await expect(harness.app.updateTask('usr_member', task.id, taskFields())).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(harness.app.updateTask('usr_owner', 'tsk_missing', taskFields())).rejects.toMatchObject(
      { code: 'NOT_FOUND', message: 'Task not found' },
    );
  });

  it('enforces the 5-slot cap, unlocks with a Capacity Pass, and serializes SLOT-03 races', async () => {
    await seedActors(harness);
    const project = await harness.app.createSeedProject('usr_owner', projectInput('gov-slots'));
    await harness.app.joinCommunity('usr_member', project.id);

    await expect(
      harness.app.activateBuildSlot('usr_member', project.id, 'denied'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      harness.app.activateBuildSlot('usr_out', project.id, 'denied'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(harness.app.applyCapacityPass('usr_member', project.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });

    for (let i = 0; i < 4; i += 1) {
      const slot = await harness.app.activateBuildSlot('usr_owner', project.id, `slot-${i}`);
      expect(slot.status).toBe('ACTIVE');
      expect(slot.projectId).toBe(project.id);
    }

    const raced = await Promise.allSettled([
      harness.app.activateBuildSlot('usr_owner', project.id, 'slot-race-a'),
      harness.app.activateBuildSlot('usr_owner', project.id, 'slot-race-b'),
    ]);
    const fulfilled = raced.filter((result) => result.status === 'fulfilled');
    const rejected = raced.filter((result) => result.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(DomainError);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      code: 'QUOTA_EXCEEDED',
    });

    const atCap = await harness.owner.query<{ n: string | number }>(
      `SELECT count(*)::int AS n FROM build_slots WHERE project_id = $1 AND status = 'ACTIVE'`,
      [project.id],
    );
    expect(Number(atCap.rows[0]?.n)).toBe(5);

    await expect(
      harness.app.activateBuildSlot('usr_owner', project.id, 'slot-6'),
    ).rejects.toMatchObject({
      code: 'QUOTA_EXCEEDED',
      message: 'Active Build Slot limit reached',
    });

    await harness.app.applyCapacityPass('usr_owner', project.id);
    expect((await harness.app.projectEntitlements(project.id)).numeric.active_build_slots).toBe(15);
    const sixth = await harness.app.activateBuildSlot('usr_owner', project.id, 'slot-6');
    expect(sixth.status).toBe('ACTIVE');
    expect(sixth.title).toBe('slot-6');
  });

  it('scopes tasks, proposals, and slots and hides private projects from outsiders', async () => {
    await seedActors(harness);
    const pub = await harness.app.createSeedProject('usr_owner', projectInput('gov-scope-pub'));
    const priv = await harness.app.createSeedProject(
      'usr_owner',
      projectInput('gov-scope-priv', { visibility: 'PRIVATE', kind: 'PRIVATE_COMMERCIAL' }),
    );

    const task = await harness.app.createTask('usr_owner', pub.id, taskFields({ title: 'Public task' }));
    const secret = await harness.app.createTask(
      'usr_owner',
      priv.id,
      taskFields({ title: 'Secret launch' }),
    );
    const proposal = await harness.app.createProposal('usr_owner', pub.id, 'Public prop', 'Body');
    const secretProp = await harness.app.createProposal('usr_owner', priv.id, 'Secret prop', 'Body');
    const slot = await harness.app.activateBuildSlot('usr_owner', pub.id, 'Public slot', task.id);
    const secretSlot = await harness.app.activateBuildSlot('usr_owner', priv.id, 'Secret slot');

    // A newly authored task stays DRAFT even in a public project. Exercise that
    // negative before explicitly modeling historical pre-publication content.
    await expect(harness.app.getScopedTask(pub.slug, task.id, null)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(harness.app.getScopedTask(pub.slug, task.id, 'usr_out')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const legacy = await harness.owner.query<{ task_id: string }>(
      `UPDATE task_publication_entries SET state = 'LEGACY_UNREVIEWED'
       WHERE task_id = $1 AND state = 'DRAFT' AND publication_id IS NULL
       RETURNING task_id`,
      [task.id],
    );
    expect(legacy.rows).toEqual([{ task_id: task.id }]);

    const scopedTask = await harness.app.getScopedTask(pub.slug, task.id, null);
    expect(scopedTask.task.title).toBe('Public task');
    expect(scopedTask.project.id).toBe(pub.id);
    const scopedProp = await harness.app.getScopedProposal(pub.slug, proposal.id, 'usr_out');
    expect(scopedProp.proposal.title).toBe('Public prop');
    const scopedSlot = await harness.app.getScopedBuildSlot(pub.slug, slot.id, null);
    expect(scopedSlot.slot.title).toBe('Public slot');
    expect(scopedSlot.slot.taskId).toBe(task.id);

    await expect(harness.app.getScopedTask(pub.slug, secret.id, null)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Task not found',
    });
    await expect(harness.app.getScopedTask(priv.slug, secret.id, 'usr_out')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(harness.app.getScopedTask(priv.slug, secret.id, null)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(harness.app.getScopedProposal(priv.slug, secretProp.id, 'usr_out')).rejects.toMatchObject(
      { code: 'NOT_FOUND' },
    );
    await expect(harness.app.getScopedBuildSlot(priv.slug, secretSlot.id, 'usr_out')).rejects.toMatchObject(
      { code: 'NOT_FOUND' },
    );

    const allowed = await harness.app.getScopedTask(priv.slug, secret.id, 'usr_owner');
    expect(allowed.task.title).toBe('Secret launch');
    await expect(harness.app.getScopedTask(pub.slug, 'tsk_missing', 'usr_owner')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('rejects private-channel writes from outsiders without disclosing existence', async () => {
    await seedActors(harness);
    const priv = await harness.app.createSeedProject(
      'usr_owner',
      projectInput('gov-priv-chat', { visibility: 'PRIVATE', kind: 'PRIVATE_COMMERCIAL' }),
    );
    const channelId = await generalChannel(harness.owner, priv.id);
    await expect(harness.app.postMessage('usr_out', channelId, 'leak')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
