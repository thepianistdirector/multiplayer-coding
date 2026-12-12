import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { withActor } from '../../src/pg/client.js';
import { openPgHarness, PG_ENABLED, type PgHarness, resetHarness, insertUser, projectInput } from './harness.js';

const sources = ['build_slots', 'gauntlet_pulls', 'runs', 'task_publication_entries', 'task_publications', 'tasks'];
let h: PgHarness;
let project: string;
const actor = 'plan-owner';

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
});
