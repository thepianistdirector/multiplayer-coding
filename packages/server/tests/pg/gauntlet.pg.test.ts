import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { appDatabaseUrl, createPool, createServicePool, gauntletPulls, questGauntletSettings, schema, TENANT_TABLES } from '@multiplayer/db';
import { withActor } from '../../src/pg/client.js';
import { requiredDatabaseUrl } from '../helpers/test-app.js';
import { insertUser, openPgHarness, PG_ENABLED, projectInput, resetHarness, type PgHarness } from './harness.js';

const fields: TaskRevisionFields = {
  title: 'RLS quest',
  goal: 'Goal',
  body: 'Body',
  acceptanceCriteria: ['Done'],
  repositoryId: null,
  baseSha: null,
  allowedPaths: ['src/**'],
  prohibitedPaths: [],
  requiredCommands: [],
  networkPolicy: 'none',
  secretScope: [],
  maxExecutionPermissions: [],
  expectedArtifactType: null,
};

let h: PgHarness;
let pool: ReturnType<typeof createPool>;
let service: ReturnType<typeof createPool>;
let publicProject: string;
let privateProject: string;
let published: string;
let draft: string;
let privateQuest: string;

async function insertRepository(id: string, projectId: string, providerRepositoryId: string) {
  await h.owner.query(
    `INSERT INTO repositories (id, project_id, provider, installation_id, provider_repository_id, repository_node_id, owner_provider_id,
       owner_node_id, owner_login, name, full_name, html_url, default_branch, visibility, connected_by_user_id, created_at, refreshed_at)
     VALUES ($1,$2,'github',1,$3,'R','O','O','octo','project','octo/project','https://github.com/octo/project','main','PUBLIC','owner',1,1)`,
    [id, projectId, providerRepositoryId],
  );
}

async function insertPull(id: string, projectId: string, connectionId: string, taskId: string | null, number: number) {
  await h.owner.query(
    `INSERT INTO gauntlet_pulls (id, provider, provider_repository_id, pull_number, project_id, connection_id, task_id, title, html_url,
       pull_state, draft, head_sha, author_provider_user_id, status, checks, requested_at, evaluated_at, evaluation_error,
       publish_state, publish_error, created_at, updated_at)
     VALUES ($1,'github','42',$2,$3,$4,$5,'t','https://github.com/octo/project/pull/1','open',false,$6,'700','PASSED','[]',1,1,'internal',
       'FAILED','token scope',1,1)`,
    [id, number, projectId, connectionId, taskId, 'a'.repeat(40)],
  );
}

const visible = async (actor: string | null) =>
  (await withActor(pool, actor, (tx) => tx.query<{ id: string }>('SELECT id FROM gauntlet_pulls ORDER BY id'))).rows.map((row) => row.id);

describe.skipIf(!PG_ENABLED)('Gauntlet storage boundaries (0059)', () => {
  beforeAll(async () => {
    h = await openPgHarness();
    pool = createPool(appDatabaseUrl(requiredDatabaseUrl()), { max: 3 });
    service = createServicePool(requiredDatabaseUrl(), { max: 2 });
  });
  afterAll(async () => {
    await pool?.end();
    await service?.end();
    await h?.close();
  });
  beforeEach(async () => {
    await resetHarness(h);
    for (const id of ['owner', 'member', 'outsider']) await insertUser(h.owner, { id, email: `${id}@gauntlet.test`, username: `gauntlet_${id}` });
    publicProject = (await h.app.createSeedProject('owner', projectInput('gauntlet-public'))).id;
    privateProject = (await h.app.createSeedProject('owner', projectInput('gauntlet-private', { visibility: 'PRIVATE' }))).id;
    await h.owner.query("INSERT INTO project_members(project_id,user_id,role,sponsored,created_at) VALUES($1,'member','BUILDER',false,1)", [publicProject]);
    published = (await h.app.createTask('owner', publicProject, fields)).id;
    draft = (await h.app.createTask('owner', publicProject, fields)).id;
    privateQuest = (await h.app.createTask('owner', privateProject, fields)).id;
    await h.owner.query("UPDATE task_publication_entries SET state = 'LEGACY_UNREVIEWED' WHERE task_id = ANY($1)", [[published, privateQuest]]);
    await insertRepository('conn_public', publicProject, '42');
    await insertRepository('conn_private', privateProject, '43');
    await insertPull('gpr_published', publicProject, 'conn_public', published, 1);
    await insertPull('gpr_draft', publicProject, 'conn_public', draft, 2);
    await insertPull('gpr_unlinked', publicProject, 'conn_public', null, 3);
    await insertPull('gpr_private', privateProject, 'conn_private', privateQuest, 4);
  });

  it('registers both tables with forced RLS and a Drizzle mirror', async () => {
    expect(TENANT_TABLES).toEqual(expect.arrayContaining(['quest_gauntlet_settings', 'gauntlet_pulls']));
    expect(schema.gauntletPulls).toBe(gauntletPulls);
    expect(schema.questGauntletSettings).toBe(questGauntletSettings);
    const flags = await h.owner.query(
      "SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname IN ('gauntlet_pulls','quest_gauntlet_settings') ORDER BY relname",
    );
    expect(flags.rows).toEqual([
      { relname: 'gauntlet_pulls', relrowsecurity: true, relforcerowsecurity: true },
      { relname: 'quest_gauntlet_settings', relrowsecurity: true, relforcerowsecurity: true },
    ]);
    expect((await h.owner.query("SELECT id FROM _migrations WHERE id='0059_quest_gauntlet.sql'")).rowCount).toBe(1);
  });

  it('shows a verdict exactly when its quest is readable', async () => {
    expect(await visible(null)).toEqual(['gpr_published']);
    expect(await visible('member')).toEqual(['gpr_published']);
    expect(await visible('outsider')).toEqual(['gpr_published']);
    expect(await visible('owner')).toEqual(['gpr_draft', 'gpr_private', 'gpr_published', 'gpr_unlinked']);
  });

  it('keeps provider error text, connection and author ids server-side and refuses raw writes', async () => {
    for (const column of ['evaluation_error', 'publish_error', 'connection_id', 'author_provider_user_id', 'linked_task_ids', 'check_run_id', 'lease_holder', 'lease_until', 'rerun_seq', 'rerun_attempt_seq', 'rerun_attempt_base']) {
      await expect(withActor(pool, 'owner', (tx) => tx.query(`SELECT ${column} FROM gauntlet_pulls`))).rejects.toMatchObject({ code: '42501' });
    }
    // Readers decide what is reviewable themselves (0087): they may compare the two request counters and the
    // commit the check run is on, nothing more. The run's id on GitHub stays server-side (refused above).
    await expect(withActor(pool, 'owner', (tx) => tx.query('SELECT request_seq, evaluated_seq, check_run_sha FROM gauntlet_pulls'))).resolves.toMatchObject({ rowCount: 4 });
    // The grant widens columns only: row security still decides which pull requests a reader sees.
    await h.owner.query("UPDATE gauntlet_pulls SET check_run_sha = repeat('c', 40)");
    const shas = async (actor: string | null) =>
      (await withActor(pool, actor, (tx) => tx.query<{ id: string }>('SELECT id FROM gauntlet_pulls WHERE check_run_sha IS NOT NULL ORDER BY id'))).rows.map((row) => row.id);
    expect(await shas(null)).toEqual(['gpr_published']);
    expect(await shas('outsider')).toEqual(['gpr_published']);
    const granted = await h.owner.query(
      "SELECT column_name FROM information_schema.column_privileges WHERE table_name = 'gauntlet_pulls' AND grantee = 'app_user' ORDER BY column_name",
    );
    expect(granted.rows.map((row) => row.column_name)).toEqual([
      'author_login', 'budget', 'changed_lines', 'check_run_sha', 'checks', 'created_at', 'draft', 'evaluated_at', 'evaluated_seq', 'evaluated_sha',
      'head_sha', 'html_url', 'id', 'passed_at', 'project_id', 'provider', 'provider_repository_id', 'publish_state', 'published_at', 'pull_number',
      'pull_state', 'request_seq', 'requested_at', 'status', 'task_id', 'title', 'updated_at',
    ]);
    for (const command of ["UPDATE gauntlet_pulls SET status = 'PASSED'", 'DELETE FROM gauntlet_pulls', "INSERT INTO gauntlet_pulls(id) VALUES ('x')"]) {
      await expect(withActor(pool, 'owner', (tx) => tx.query(command))).rejects.toMatchObject({ code: '42501' });
    }
  });

  it('lets only maintainers write quest rules, for their own quests, as themselves', async () => {
    const insert = (actor: string, taskId: string, projectId: string, by = actor) =>
      withActor(pool, actor, (tx) =>
        tx.query("INSERT INTO quest_gauntlet_settings (task_id, project_id, size_class, max_changed_lines, updated_by, updated_at) VALUES ($1,$2,'S',NULL,$3,1)", [taskId, projectId, by]),
      );
    await expect(insert('member', published, publicProject)).rejects.toMatchObject({ code: '42501' });
    await expect(insert('owner', published, publicProject, 'member')).rejects.toMatchObject({ code: '42501' });
    await expect(insert('owner', privateQuest, publicProject)).rejects.toMatchObject({ code: '42501' });
    await insert('owner', published, publicProject);
    await insert('owner', draft, publicProject);
    const read = async (actor: string | null) =>
      (await withActor(pool, actor, (tx) => tx.query<{ task_id: string }>('SELECT task_id FROM quest_gauntlet_settings ORDER BY task_id'))).rows.map((row) => row.task_id);
    expect(await read(null)).toEqual([published]);
    expect((await read('owner')).sort()).toEqual([draft, published].sort());
    await expect(withActor(pool, 'member', (tx) => tx.query("UPDATE quest_gauntlet_settings SET size_class = 'L'"))).resolves.toMatchObject({ rowCount: 0 });
    await expect(withActor(pool, 'member', (tx) => tx.query('DELETE FROM quest_gauntlet_settings'))).resolves.toMatchObject({ rowCount: 0 });
    await expect(
      withActor(pool, 'owner', (tx) => tx.query("INSERT INTO quest_gauntlet_settings (task_id, project_id, size_class, max_changed_lines, updated_by, updated_at) VALUES ($1,$2,'M',0,'owner',1) ON CONFLICT (task_id) DO UPDATE SET max_changed_lines = 0", [published, publicProject])),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('gives the service role only the definers it needs, and keeps verdicts inside the quest project', async () => {
    await expect(withActor(service, null, (tx) => tx.query('SELECT id FROM tasks'))).rejects.toMatchObject({ code: '42501' });
    await expect(withActor(service, null, (tx) => tx.query("UPDATE quest_gauntlet_settings SET size_class = 'L'"))).rejects.toMatchObject({ code: '42501' });
    const context = await withActor(service, null, (tx) => tx.query('SELECT gauntlet_quest_context($1) AS c', [published]));
    expect(context.rows[0].c).toMatchObject({ taskId: published, projectSlug: 'gauntlet-public', publicationState: 'LEGACY_UNREVIEWED', allowedPaths: ['src/**'], superseded: false });
    const connections = await withActor(service, null, (tx) => tx.query('SELECT id FROM gauntlet_repository_connections($1)', ['42']));
    expect(connections.rows).toEqual([{ id: 'conn_public' }]);
    await expect(withActor(pool, 'owner', (tx) => tx.query('SELECT gauntlet_quest_context($1)', [published]))).rejects.toMatchObject({ code: '42501' });
    await expect(
      withActor(service, null, (tx) => tx.query("UPDATE gauntlet_pulls SET task_id = $1 WHERE id = 'gpr_unlinked'", [privateQuest])),
    ).rejects.toMatchObject({ code: '42501' });
  });
});
