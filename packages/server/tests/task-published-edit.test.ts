import { beforeEach, describe, expect, it } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { MultiplayerApp } from '../src/app.js';
import { registerTaskPublicationPersistence } from '../src/task-publication-file-persistence.js';
import type { TaskPublicationReviewAdapter } from '../src/task-publication-review.js';
import { preparePublicationReadFixture } from './helpers/publication-read-fixture.js';
import type { Pool } from 'pg';
import { withActor } from '../src/pg/client.js';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';
import { seedBuildSlot } from './helpers/legacy-history.js';

const fields: TaskRevisionFields = {
  title: 'Parser handles empty input', goal: 'Handle empty input', body: 'Return an empty list for empty input.',
  acceptanceCriteria: ['Empty input returns []'], repositoryId: null, baseSha: null,
  allowedPaths: [], prohibitedPaths: [], requiredCommands: [], networkPolicy: 'none',
  secretScope: [], maxExecutionPermissions: [], expectedArtifactType: null,
};
const editedTitle = 'Parser handles empty and blank input';
/** A text-only edit of the saved (fixture-prepared) fields. */
const textEdit = (saved: TaskRevisionFields): TaskRevisionFields => ({ ...saved, title: editedTitle, body: 'Return [] for empty or blank input.' });

// Local transcript: tests product state only; no provider is called.
const reviewer: TaskPublicationReviewAdapter = {
  mode: 'responses',
  async review(request) {
    return { requestId: request.requestId, snapshotHash: request.snapshotHash,
      scope: 'TEXTUAL_PREPUBLICATION_REVIEW', status: 'PASSED', startedAt: 1,
      summary: 'Synthetic fixture', limitations: ['No provider called'], findings: [],
      evidence: { kind: 'provider', responseId: 'fixture', requestedModel: 'fixture', model: 'fixture',
        providerCreatedAtSeconds: 1, receivedAt: 2, usage: null } };
  },
};

describe('editing the text of a published quest', () => {
  let app: TestApp;
  let projectId: string;
  beforeEach(async () => {
    app = await createTestApp();
    await app.createSeedUser({ id: 'owner', email: 'owner@local.test', username: 'owner', displayName: 'Owner', password: 'password123' });
    projectId = (await app.createSeedProject('owner', { name: 'Edit quests', slug: 'edit-quests', tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' })).id;
    await app.createSeedUser({ id: 'member', email: 'member@local.test', username: 'member', displayName: 'Member', password: 'password123' });
    await app.joinCommunity('member', projectId);
  });

  async function publish() {
    const task = await app.createTask('owner', projectId, fields);
    await preparePublicationReadFixture(app, { id: projectId }, [task]);
    const poll = await app.createProposal('owner', projectId, 'Parser plan', 'Saved context');
    const publication = await app.submitTaskPublication('owner', projectId, { proposalId: poll.id, optionKey: 'yes', taskIds: [task.id] });
    Object.assign(app.adapters, { taskPublicationReview: reviewer });
    if (app instanceof MultiplayerApp) registerTaskPublicationPersistence(app, async () => {});
    await app.reviewTaskPublication('owner', publication.id);
    await app.openVote('owner', poll.id);
    await app.decideProposal('owner', poll.id, true, 'yes');
    const saved = structuredClone((await app.getScopedTask('edit-quests', task.id, 'owner')).task);
    return { task: saved, publication };
  }

  /** Direct SQL as the table owner (no app user) or, with an actor, through the app role under RLS. */
  async function sqlRetitle(taskId: string, actor?: string) {
    const sql = "UPDATE tasks SET title = 'Direct edit', fields = fields || '{\"title\":\"Direct edit\"}'::jsonb, revision = revision + 1, revision_id = revision_id || '-direct', revision_hash = md5(revision_hash) WHERE id = $1";
    if (!actor) return ownerTestPool()!.query(sql, [taskId]);
    return withActor((app as unknown as { pool: Pool }).pool, actor, (tx) => tx.query(sql, [taskId]));
  }

  it('edits the text of an unclaimed published quest and keeps the reviewed snapshot', async () => {
    const { task, publication } = await publish();
    const unchanged = await app.getPublishedTaskPlanTaskPage('edit-quests', publication.id, 'member');
    expect(unchanged.currentTasks).toEqual([{ taskId: task.id, status: 'READY', editedTitle: null, movedTo: null }]);
    expect((await app.getTaskWorkBrief('edit-quests', task.id, 'member')).markdown).not.toContain('Edited after review');

    const updated = await app.updateTask('owner', task.id, textEdit(task.fields), task.revision);
    expect(updated).toMatchObject({ title: editedTitle, revision: task.revision + 1 });
    const frozen = (await app.getTaskPublication('edit-quests', publication.id, 'owner')).request;
    expect(frozen).toEqual(publication.request);
    expect(frozen.snapshot.tasks[0]!.fields.title).toBe(task.fields.title);
    const page = await app.getPublishedTaskPlanTaskPage('edit-quests', publication.id, 'member');
    expect(page.currentTasks).toEqual([{ taskId: task.id, status: 'READY', editedTitle, movedTo: null }]);
    const brief = await app.getTaskWorkBrief('edit-quests', task.id, 'member');
    expect(brief.markdown).toContain(`Edited after review: the reviewed plan record holds revision hash ${task.revisionHash}; these instructions have revision hash ${updated.revisionHash}`);

    // Restoring the reviewed text clears the stamp: the comparison is by content, not by revision count.
    await app.updateTask('owner', task.id, task.fields, updated.revision);
    expect((await app.getPublishedTaskPlanTaskPage('edit-quests', publication.id, 'member')).currentTasks[0]!.editedTitle).toBeNull();
    expect((await app.getTaskWorkBrief('edit-quests', task.id, 'member')).markdown).not.toContain('Edited after review');
  });

  it('lets only the text change, and only a maintainer change it', async () => {
    const { task, publication } = await publish();
    const same = await app.updateTask('owner', task.id, structuredClone(task.fields), task.revision);
    expect(same).toMatchObject({ revision: task.revision, revisionHash: task.revisionHash });
    for (const change of [{ allowedPaths: ['src/'] }, { requiredCommands: ['npm test'] }, { networkPolicy: 'restricted' as const }]) {
      await expect(app.updateTask('owner', task.id, { ...textEdit(task.fields), ...change })).rejects.toMatchObject({ code: 'INVALID_STATE', message: expect.stringContaining('only its title, goal, body and acceptance criteria') });
    }
    if (!(app instanceof MultiplayerApp)) {
      await expect(sqlRetitle(task.id, 'member')).rejects.toMatchObject({ code: '22023' });
      await expect(sqlRetitle(task.id)).rejects.toMatchObject({ code: '22023' });
      const pool = (app as unknown as { pool: Pool }).pool;
      // A text change that keeps the old hash, id or revision would hide the edit from readers.
      for (const stale of ["revision = revision + 1, revision_id = revision_id || '-x'", "revision = revision + 1, revision_hash = md5(revision_hash)", "revision_id = revision_id || '-x', revision_hash = md5(revision_hash)"])
        await expect(withActor(pool, 'owner', (tx) => tx.query(`UPDATE tasks SET title = 'Stale', fields = fields || '{"title":"Stale"}'::jsonb, ${stale} WHERE id = $1`, [task.id]))).rejects.toMatchObject({ code: '22023' });
      await expect(withActor(pool, 'owner', (tx) => tx.query(`UPDATE tasks SET title = 'Mismatch', revision = revision + 1, revision_id = revision_id || '-m', revision_hash = md5(revision_hash) WHERE id = $1`, [task.id]))).rejects.toMatchObject({ code: '22023' });
      await expect(sqlRetitle(task.id, 'owner')).resolves.toMatchObject({ rowCount: 1 });
      expect((await app.getPublishedTaskPlanTaskPage('edit-quests', publication.id, 'member')).currentTasks[0]!.editedTitle).toBe('Direct edit');
      await expect(withActor((app as unknown as { pool: Pool }).pool, 'owner', (tx) => tx.query(`UPDATE tasks SET fields = fields || '{"allowedPaths":["src/"]}'::jsonb WHERE id = $1`, [task.id]))).rejects.toMatchObject({ code: '22023' });
    }
  });

  it('refuses edits once the quest is claimed, and again when it has build-slot history', async () => {
    const { task } = await publish();
    await app.claimTask('member', task.id, 'Starting');
    const claimed = (await app.getScopedTask('edit-quests', task.id, 'owner')).task;
    await expect(app.updateTask('owner', task.id, textEdit(task.fields))).rejects.toMatchObject({ code: 'INVALID_STATE', message: expect.stringContaining('Claimed or started quests cannot be edited') });
    expect((await app.getScopedTask('edit-quests', task.id, 'owner')).task).toEqual(claimed);
    if (!(app instanceof MultiplayerApp)) await expect(sqlRetitle(task.id)).rejects.toMatchObject({ code: '22023' });

    await app.releaseTaskClaim('member', task.id);
    await seedBuildSlot(app, task);
    await expect(app.updateTask('owner', task.id, textEdit(task.fields))).rejects.toMatchObject({ code: 'INVALID_STATE' });
    if (!(app instanceof MultiplayerApp)) await expect(sqlRetitle(task.id)).rejects.toMatchObject({ code: '22023' });
  });

  it('keeps submitted content and published model instructions frozen', async () => {
    const task = await app.createTask('owner', projectId, fields);
    const poll = await app.createProposal('owner', projectId, 'Pending plan', 'Saved context');
    await app.submitTaskPublication('owner', projectId, { proposalId: poll.id, optionKey: 'yes', taskIds: [task.id] });
    await expect(app.updateTask('owner', task.id, textEdit(task.fields))).rejects.toMatchObject({ code: 'INVALID_STATE', message: expect.stringContaining('immutable') });
    if (!(app instanceof MultiplayerApp)) await expect(sqlRetitle(task.id)).rejects.toMatchObject({ code: '22023' });

    const published = (await publish()).task;
    await expect(app.setTaskModelRequirement('owner', published.id, null, published.modelRequirement)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    if (!(app instanceof MultiplayerApp))
      await expect(withActor((app as unknown as { pool: Pool }).pool, 'owner', (tx) => tx.query("UPDATE tasks SET model_requirement = '{\"allowed\":[]}'::jsonb, revision = revision + 1 WHERE id = $1", [published.id]))).rejects.toMatchObject({ code: '22023' });
  });
});
