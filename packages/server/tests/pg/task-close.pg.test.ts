import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { appDatabaseUrl, createPool } from '@multiplayer/db';
import { withActor } from '../../src/pg/client.js';
import { requiredDatabaseUrl } from '../helpers/test-app.js';
import { insertUser, openPgHarness, PG_ENABLED, projectInput, resetHarness, type PgHarness } from './harness.js';

const fields: TaskRevisionFields = {
  title: 'Legacy quest', goal: 'Goal', body: 'Body', acceptanceCriteria: ['Done'], repositoryId: null, baseSha: null,
  allowedPaths: [], prohibitedPaths: [], requiredCommands: [], networkPolicy: 'none', secretScope: [],
  maxExecutionPermissions: [], expectedArtifactType: null,
};

let h: PgHarness;
let pool: ReturnType<typeof createPool>;

// Direct calls to the definer function (0071), the way any app_user session could make them.
const close = (actor: string, projectId: string, taskId: string, expected: unknown, reason = 'Built elsewhere') =>
  withActor(pool, actor, (tx) => tx.query<{ id: string; status: string; supersession: { createdAt: number } | null }>('SELECT id, status, supersession FROM public.close_open_quest_guarded($1, $2, $3::jsonb, $4)', [projectId, taskId, JSON.stringify(expected), reason]));

describe.skipIf(!PG_ENABLED)('close_open_quest_guarded boundaries (0071)', () => {
  beforeAll(async () => {
    h = await openPgHarness();
    pool = createPool(appDatabaseUrl(requiredDatabaseUrl()), { max: 3 });
  });
  afterAll(async () => {
    await pool?.end();
    await h?.close();
  });
  beforeEach(async () => {
    await resetHarness(h);
    for (const id of ['owner', 'other', 'outsider']) await insertUser(h.owner, { id, email: `${id}@close.test`, username: `close_${id}` });
  });

  it('answers an outsider on a private project exactly as for a missing one, and records the database clock', async () => {
    const privateProject = (await h.app.createSeedProject('owner', projectInput('close-private', { visibility: 'PRIVATE', kind: 'PRIVATE_COMMERCIAL' }))).id;
    await h.app.createSeedProject('other', projectInput('close-other'));
    const task = await h.app.createTask('owner', privateProject, fields);
    // A legacy quest: no plan ever reviewed it, so it can be closed without one.
    await h.owner.query("UPDATE task_publication_entries SET state = 'LEGACY_UNREVIEWED' WHERE task_id = $1", [task.id]);
    const expected = { revisionId: task.revisionId, revisionHash: task.revisionHash, status: task.status, modelRequirement: null };

    for (const actor of ['outsider', 'other']) {
      expect((await close(actor, privateProject, task.id, expected)).rows).toEqual([]);
      expect((await close(actor, 'prj_missing', task.id, expected)).rows).toEqual([]);
    }
    const draftProject = (await h.app.createSeedProject('owner', projectInput('close-draft'))).id;
    await h.owner.query("UPDATE projects SET status = 'DRAFT' WHERE id = $1", [draftProject]);
    const draftTask = await h.app.createTask('owner', draftProject, fields);
    expect((await close('outsider', draftProject, draftTask.id, { ...expected, revisionId: draftTask.revisionId, revisionHash: draftTask.revisionHash })).rows).toEqual([]);
    const untouched = await h.owner.query('SELECT status, supersession FROM tasks WHERE id = $1', [task.id]);
    expect(untouched.rows[0]).toEqual({ status: task.status, supersession: null });

    const before = Date.now();
    const [row] = (await close('owner', privateProject, task.id, expected)).rows;
    expect(row).toMatchObject({ id: task.id, status: 'CANCELLED', supersession: { kind: 'closed', reason: 'Built elsewhere', createdBy: 'owner' } });
    expect(row?.supersession?.createdAt).toBeGreaterThanOrEqual(before - 5_000);
    expect(row?.supersession?.createdAt).toBeLessThanOrEqual(Date.now() + 5_000);

    await expect(h.owner.query("UPDATE tasks SET status = 'READY' WHERE id = $1", [task.id])).rejects.toMatchObject({ code: '22023' });
  });
});
