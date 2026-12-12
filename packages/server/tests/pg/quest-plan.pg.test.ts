import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { withActor } from '../../src/pg/client.js';
import { openPgHarness, PG_ENABLED, type PgHarness, resetHarness, insertUser, projectInput } from './harness.js';

const sources = ['build_slots', 'gauntlet_pulls', 'runs', 'task_publication_entries', 'task_publications', 'tasks'];
let h: PgHarness;
let project: string;
const actor = 'plan-owner';
const fields = {
  title: 'Plan quest',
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

describe.skipIf(!PG_ENABLED)('guarded quest plan storage', () => {
  beforeAll(async () => {
    h = await openPgHarness();
  });
  beforeEach(async () => {
    await resetHarness(h);
    await insertUser(h.owner, { id: actor, username: 'plan_owner', email: 'owner@plan.invalid' });
    project = (await h.app.createSeedProject(actor, projectInput('launch'))).id;
  });
  afterAll(async () => {
    await h?.close();
  });

  it('starts empty behind row security and exposes no direct writes, switch or generation access', async () => {
    const table = await h.owner.query("SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid=to_regclass('public.project_quest_plans')");
    expect(table.rows).toEqual([{ relrowsecurity: true, relforcerowsecurity: true }]);
    expect((await h.owner.query('SELECT 1 FROM project_quest_plans')).rows).toEqual([]);
    expect((await h.owner.query('SELECT enabled FROM quest_plan_release')).rows).toEqual([{ enabled: false }]);
    for (const role of ['app_user', 'app_service']) {
      const rights = await h.owner.query(
        `SELECT has_table_privilege($1,'project_quest_plans','INSERT,UPDATE,DELETE,TRUNCATE') AS direct,
         has_table_privilege($1,'quest_plan_release','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') AS rollout,
         has_sequence_privilege($1,'quest_plan_clock','USAGE,SELECT,UPDATE') AS clock,
         has_function_privilege($1,'stamp_quest_plan_source()','EXECUTE') AS stamp`, [role]);
      expect(rights.rows).toEqual([{ direct: false, rollout: false, clock: false, stamp: false }]);
    }
    await expect(withActor(h.app.pool, actor, (tx) => tx.query("SELECT nextval('quest_plan_clock')"))).rejects.toMatchObject({ code: '42501' });
    const [seq] = (await h.owner.query("SELECT cycle FROM pg_sequences WHERE schemaname='public' AND sequencename='quest_plan_clock'")).rows;
    expect(seq.cycle).toBe(false);
  });

  it('stamps every input last and keeps the foreign keys that serialize work starts', async () => {
    const rows = (await h.owner.query(
      `SELECT c.relname, max(t.tgname::text COLLATE "C") AS last,
              bool_or(t.tgname='zz_quest_plan_stamp' AND (t.tgtype & 20)=20 AND t.tgenabled='O') AS both
       FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
       WHERE c.relname=ANY($1) AND NOT t.tgisinternal AND (t.tgtype & 3)=3 AND (t.tgtype & 20)<>0
       GROUP BY c.relname ORDER BY c.relname`, [sources])).rows;
    expect(rows).toEqual(sources.map((relname) => ({ relname, last: 'zz_quest_plan_stamp', both: true })));
    const bound = await h.owner.query(
      `SELECT c.relname FROM pg_constraint f JOIN pg_class c ON c.oid=f.conrelid
       JOIN pg_attribute a ON a.attrelid=c.oid AND f.conkey=ARRAY[a.attnum]
       WHERE f.contype='f' AND f.confrelid='tasks'::regclass AND a.attname='task_id'
         AND c.relname IN ('runs','build_slots','gauntlet_pulls','task_publication_entries')
         AND f.convalidated AND NOT f.condeferrable ORDER BY c.relname`);
    expect(bound.rows.map((r) => r.relname)).toEqual(sources.slice(0, 4));
  });

  it('changes the version on a no-op, a plain deletion and reinsertion of the same source', async () => {
    const id = 'quest-source';
    const insert = () => h.owner.query(
      `INSERT INTO tasks (id,project_id,title,status,revision,revision_id,revision_hash,fields,created_at,quest_plan_generation)
       VALUES ($1,$2,'Visible','READY',1,'r1','h','{}',1,0) RETURNING quest_plan_generation`, [id, project]);
    const version = () => withActor(h.app.pool, actor, async (tx) =>
      (await tx.query('SELECT quest_plan_version($1) AS version', [project])).rows[0].version as string);
    const first = (await insert()).rows[0].quest_plan_generation;
    expect(BigInt(first)).toBeGreaterThan(0n);
    const a = await version();
    await h.owner.query('UPDATE tasks SET title=title WHERE id=$1', [id]);
    const b = await version();
    await h.owner.query('UPDATE tasks SET quest_plan_generation=$2 WHERE id=$1', [id, first]);
    const c = await version();
    await h.owner.query('DELETE FROM tasks WHERE id=$1', [id]);
    const d = await version();
    await insert();
    const e = await version();
    const versions = [a, b, c, d, e];
    expect(versions.every((v) => /^[a-f0-9]{64}$/.test(v))).toBe(true);
    expect(new Set(versions).size).toBe(5);
    await expect(withActor(h.app.pool, null, (tx) => tx.query('SELECT quest_plan_version($1)', [project]))).rejects.toMatchObject({ code: '42501' });
  });
  async function one(id: string) {
    await h.owner.query(
      `INSERT INTO tasks (id,project_id,title,status,revision,revision_id,revision_hash,fields,created_at)
       VALUES ($1,$2,$1,'READY',1,'r1','h',$3::jsonb,1)`, [id, project, JSON.stringify({ ...fields, title: id })]);
    await h.owner.query("UPDATE task_publication_entries SET state='PUBLISHED' WHERE task_id=$1", [id]);
  }
  async function invoke(name: 'read' | 'preview' | 'save', args: unknown[] = [], user = actor) {
    const call = { read: 'read_quest_plan($1)', preview: 'preview_quest_plan($1,$2,$3)', save: 'save_quest_plan_guarded($1,$2,$3,$4)' }[name];
    return withActor(h.app.pool, user, async (tx) =>
      (await tx.query('SELECT ' + call + ' AS answer', [project, ...args])).rows[0].answer);
  }
  const changes = {
    waves: [{ action: 'add', key: 'new:launch', name: 'Launch', startsOn: '2027-03-01' }],
    quests: [{ questId: 'b', waveKey: 'new:launch', dependsOnQuestIds: ['a'] }],
  };
  const enable = () => h.owner.query('UPDATE quest_plan_release SET enabled=true');
  afterEach(async () => {
    await h.owner.query('UPDATE quest_plan_release SET enabled=false');
  });

  it('previews without a write, requires the matching actor, version and digest, and reads back the saved plan', async () => {
    await one('a');
    await one('b');
    const stored = async () => (await h.owner.query('SELECT to_jsonb(t) FROM tasks t ORDER BY id')).rows;
    const original = await stored();
    const before = await invoke('read');
    expect(before.writesEnabled).toBe(false);
    const args = [before.version, changes];
    const preview = await invoke('preview', args);
    expect(preview.changes.quests.b.before).toMatchObject({ waveKey: null, dependsOnQuestIds: [], available: true });
    expect(preview.changes.quests.b.after).toMatchObject({ waveKey: 'new:launch', dependsOnQuestIds: ['a'], available: false });
    expect(preview.changes.waves['new:launch'].after).toMatchObject({ name: 'Launch', position: 1 });
    expect(await invoke('read')).toEqual(before);
    await expect(invoke('save', [...args, preview.digest])).rejects.toMatchObject({ code: '55000' });
    await enable();
    await expect(invoke('save', [...args, '0'.repeat(64)])).rejects.toMatchObject({ code: 'CONFLICT' });
    await insertUser(h.owner, { id: 'second', username: 'other_admin', email: 'admin@plan.invalid' });
    await h.owner.query("INSERT INTO project_members(project_id,user_id,role,created_at) VALUES ($1,'second','ADMIN',1)", [project]);
    await expect(invoke('save', [...args, preview.digest], 'second')).rejects.toMatchObject({ code: 'CONFLICT' });
    const saved = await invoke('save', [...args, preview.digest]);
    const after = await invoke('read');
    expect(saved.version).toBe(after.version);
    expect(saved.version).not.toBe(before.version);
    expect(after.quests.b).toEqual(preview.changes.quests.b.after);
    expect(after.waves['new:launch']).toMatchObject({ startsOn: '2027-03-01', name: 'Launch' });
    expect(await stored()).toEqual(original);
    await expect(invoke('save', [...args, preview.digest])).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(withActor(h.app.pool, actor, (tx) => tx.query("SELECT * FROM claim_task_guarded('b')"))).rejects.toMatchObject({ code: '22023' });
    const clear = { quests: [{ questId: 'b', dependsOnQuestIds: [] }] };
    const second = await invoke('preview', [after.version, clear]);
    await invoke('save', [after.version, clear, second.digest]);
    expect((await invoke('read')).quests.b).toMatchObject({ waveKey: 'new:launch', dependsOnQuestIds: [], available: true });
  });

  it('rejects cycles, duplicate targets, unknown keys, hidden or foreign references and impossible dates', async () => {
    await one('a');
    await one('b');
    const local = project;
    project = (await h.app.createSeedProject(actor, projectInput('other'))).id;
    await one('foreign');
    project = local;
    await one('draft');
    await h.owner.query("UPDATE task_publication_entries SET state='DRAFT' WHERE task_id='draft'");
    const { version } = await invoke('read');
    for (const bad of [
      { quests: [{ questId: 'a', dependsOnQuestIds: ['b'] }, { questId: 'b', dependsOnQuestIds: ['a'] }] },
      { quests: [{ questId: 'a', dependsOnQuestIds: ['a'] }] },
      { quests: [{ questId: 'b', dependsOnQuestIds: ['a', 'a'] }] },
      { quests: [{ questId: 'b', status: 'DONE' }] },
      { quests: [{ questId: 'b', waveKey: 'new:missing' }] },
      { waves: [{ action: 'add', key: 'new:launch', name: 'Wave', startsOn: '2027-02-29' }] },
      { waves: [{ action: 'add', key: 'new:launch', name: 'Wave', startsOn: '2027-03-21', endsOn: '2027-03-20' }] },
      { waves: changes.waves, waveOrder: ['new:launch', 'new:launch'] },
      { ...changes, quests: [...changes.quests, ...changes.quests] },
      { ...changes, force: true }, {}, null,
    ]) await expect(invoke('preview', [version, bad])).rejects.toMatchObject({ code: '22023' });
    for (const id of ['foreign', 'missing', 'draft']) {
      await expect(invoke('preview', [version, { quests: [{ questId: 'b', dependsOnQuestIds: [id] }] }]))
        .rejects.toMatchObject({ code: '22023', message: 'Unknown quest or wave' });
    }
    expect((await invoke('read')).version).toBe(version);
  });

  it('protects every occupant, keeps inherited dependencies and allows only empty wave removal', async () => {
    await one('a');
    await one('b');
    await enable();
    const { version } = await invoke('read');
    const initial = { waves: [...changes.waves, { action: 'add', key: 'new:more', name: 'More' }],
      quests: [{ questId: 'a', waveKey: 'new:launch' }, ...changes.quests] };
    const preview = await invoke('preview', [version, initial]);
    await invoke('save', [version, initial, preview.digest]);
    const move = { quests: [{ questId: 'b', waveKey: 'new:more' }] };
    const open = await invoke('read');
    const earlier = await invoke('preview', [open.version, move]);
    await withActor(h.app.pool, actor, (tx) => tx.query("SELECT * FROM claim_task_guarded('a',NULL,1)"));
    await expect(invoke('save', [open.version, move, earlier.digest])).rejects.toMatchObject({ code: 'CONFLICT' });
    const held = await invoke('read');
    expect(held.quests.a.editable).toBe(false);
    for (const change of [
      { waves: [{ action: 'edit', key: 'new:launch', name: 'Rewritten' }] },
      { waves: [{ action: 'edit', key: 'new:launch', startsOn: null }] },
      { waves: [{ action: 'remove', key: 'new:launch' }] },
      { waveOrder: ['new:more', 'new:launch'] },
      { quests: [{ questId: 'a', waveKey: 'new:more' }] },
    ]) await expect(invoke('preview', [held.version, change])).rejects.toMatchObject({ code: '22023' });
    const moved = await invoke('preview', [held.version, move]);
    expect(moved.changes.quests.b.after.dependsOnQuestIds).toEqual(['a']);
    await invoke('preview', [held.version, { waves: [{ action: 'remove', key: 'new:more' }] }]);
  });

  async function staged(edits: object = changes) {
    const { version } = await invoke('read');
    const { digest } = await invoke('preview', [version, edits]);
    return [version, edits, digest];
  }
  const saving = 'SELECT save_quest_plan_guarded($1,$2,$3,$4) AS saved';
  const claiming = "SELECT * FROM claim_task_guarded('b')";
  async function open(tx: import('pg').PoolClient) {
    await tx.query('BEGIN');
    await tx.query("SELECT set_config('app.user_id',$1,true)", [actor]);
  }

  it('orders two saves and both directions of a claim race without changing earlier work', async () => {
    await one('a');
    await one('b');
    await enable();
    const proposal = await staged();
    const held = await h.app.pool.connect();
    try {
      await open(held);
      await held.query(claiming);
      await expect(invoke('save', proposal)).rejects.toMatchObject({ code: 'CONFLICT' });
      await held.query('COMMIT');
      await expect(invoke('save', proposal)).rejects.toMatchObject({ code: 'CONFLICT' });
      await h.app.releaseTaskClaim(actor, 'b');
      await expect(invoke('save', proposal)).rejects.toMatchObject({ code: 'CONFLICT' });

      const fresh = await staged();
      await open(held);
      await held.query(saving, [project, ...fresh]);
      await expect(invoke('save', fresh)).rejects.toMatchObject({ code: 'CONFLICT' });
      const waiting = await h.app.pool.connect();
      try {
        await open(waiting);
        const pid = (await waiting.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
        const claim = waiting.query(claiming).then(() => 'unexpected', (err) => err.code);
        await waitForLock(pid);
        await held.query('COMMIT');
        expect(await claim).toBe('22023');
        await waiting.query('ROLLBACK');
      } finally {
        waiting.release(true);
      }
      expect((await invoke('read')).quests.b).toMatchObject({ available: false, status: 'READY' });
    } finally {
      held.release(true);
    }
  });

  async function waitForLock(pid: number) {
    for (let i = 0; i < 100; i++) {
      const blocked = await h.owner.query('SELECT cardinality(pg_blocking_pids($1)) AS n', [pid]);
      if (blocked.rows[0].n) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('Expected the independent transaction to be waiting for the row');
  }

  it.each(['save', 'pull'])('retains a linked pull under contention when %s wins the lock', async (first) => {
    await one('a');
    await one('b');
    await enable();
    await h.owner.query(
      `INSERT INTO repositories (id,project_id,provider,installation_id,provider_repository_id,repository_node_id,owner_provider_id,
        owner_node_id,owner_login,name,full_name,html_url,default_branch,visibility,connected_by_user_id,created_at,refreshed_at)
       VALUES ('plan-repo',$1,'github',1,'42','R','O','O','octo','project','octo/project','https://github.com/octo/project','main','PUBLIC',$2,1,1)`,
      [project, actor]);
    const proposal = await staged();
    const save = await h.app.pool.connect();
    const writer = await h.app.servicePool.connect();
    try {
      await open(save);
      await writer.query('BEGIN');
      const insert = () => writer.query(
        `INSERT INTO gauntlet_pulls (id,provider,provider_repository_id,pull_number,project_id,connection_id,linked_task_ids,
          title,html_url,pull_state,draft,head_sha,requested_at,publish_state,created_at,updated_at)
         VALUES ('plan-pull','github','42',7,$1,'plan-repo',ARRAY['b'],'linked','','open',false,repeat('a',40),1,'NONE',1,1)`, [project]);
      if (first === 'pull') {
        await insert();
        await expect(save.query(saving, [project, ...proposal])).rejects.toMatchObject({ code: '55P03' });
        await save.query('ROLLBACK');
        await writer.query('COMMIT');
        await expect(invoke('save', proposal)).rejects.toMatchObject({ code: 'CONFLICT' });
      } else {
        await save.query(saving, [project, ...proposal]);
        const pid = (await writer.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
        const incoming = insert().then(() => 'stored', (err) => err.code);
        await waitForLock(pid);
        await save.query('COMMIT');
        expect(await incoming).toBe('stored');
        await writer.query('COMMIT');
      }
      expect((await h.owner.query("SELECT linked_task_ids FROM gauntlet_pulls WHERE id='plan-pull'")).rows)
        .toEqual([{ linked_task_ids: ['b'] }]);
      const current = await invoke('read');
      expect(current.quests.b).toMatchObject({ editable: false, waveKey: first === 'save' ? 'new:launch' : null });
      await expect(invoke('preview', [current.version, { quests: [{ questId: 'b', dependsOnQuestIds: [] }] }]))
        .rejects.toMatchObject({ code: '22023' });
    } finally {
      writer.release(true);
      save.release(true);
    }
  });

  it('fails closed on the loss of direct authority, including a simultaneous revocation', async () => {
    await one('a');
    await one('b');
    await enable();
    const proposal = await staged();
    const admin = await h.owner.connect();
    try {
      await admin.query('BEGIN');
      await admin.query("UPDATE project_members SET role='MAINTAINER' WHERE project_id=$1 AND user_id=$2", [project, actor]);
      await expect(invoke('save', proposal)).rejects.toMatchObject({ code: 'CONFLICT' });
      await admin.query('COMMIT');
      for (const role of ['MAINTAINER', 'BUILDER', 'REVIEWER', 'MEMBER']) {
        await h.owner.query('UPDATE project_members SET role=$1 WHERE project_id=$2 AND user_id=$3', [role, project, actor]);
        await expect(invoke('read')).rejects.toMatchObject({ code: '42501' });
        await expect(invoke('save', proposal)).rejects.toMatchObject({ code: '42501' });
      }
      expect((await h.owner.query('SELECT 1 FROM project_quest_plans')).rowCount).toBe(0);
    } finally {
      admin.release(true);
    }
  });

  it('rejects previously valid saves after a source disappears, flips state, returns, or starts work', async () => {
    await one('a');
    await one('b');
    await one('c');
    await enable();
    for (const sql of [
      "UPDATE task_publication_entries SET state='DRAFT' WHERE task_id='c'",
      "UPDATE task_publication_entries SET state='PUBLISHED' WHERE task_id='c'",
      "DELETE FROM task_publication_entries WHERE task_id='c'",
      "INSERT INTO task_publication_entries(task_id,project_id,state) SELECT id,project_id,'PUBLISHED' FROM tasks WHERE id='c'",
      "UPDATE tasks SET status=status WHERE id='c'",
      "INSERT INTO build_slots(id,project_id,title,status,task_id,created_at) SELECT 'slot',project_id,'Slot','closed',id,1 FROM tasks WHERE id='c'",
    ]) {
      const proposal = await staged();
      expect((await h.owner.query(sql)).rowCount).toBe(1);
      await expect(invoke('save', proposal)).rejects.toMatchObject({ code: 'CONFLICT' });
    }
    expect((await invoke('read')).quests.c.editable).toBe(false);
    const proposal = await staged();
    await h.owner.query("DELETE FROM build_slots WHERE id='slot'");
    await expect(invoke('save', proposal)).rejects.toMatchObject({ code: 'CONFLICT' });
  });
  it('rejects a stale snapshot that predates a newly inserted work record or dependency', async () => {
    await one('a');
    await one('b');
    await enable();
    const pending = await staged();
    const tx = await h.app.pool.connect();
    try {
      await tx.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
      await tx.query("SELECT set_config('app.user_id',$1,true)", [actor]);
      await tx.query('SELECT read_quest_plan($1)', [project]);
      await one('late');
      await expect(tx.query(saving, [project, ...pending])).rejects.toMatchObject({ code: '40001' });
      await tx.query('ROLLBACK');
      await tx.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
      await tx.query("SELECT set_config('app.user_id',$1,true)", [actor]);
      await tx.query('SELECT read_quest_plan($1)', [project]);
      await invoke('save', await staged());
      await expect(tx.query(claiming)).rejects.toMatchObject({ code: '40001' });
    } finally {
      tx.release(true);
    }
  });
});
