import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PoolClient } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  appDatabaseUrl,
  createPool,
  migrate,
  migrationsDir,
  projectNeeds,
  schema,
  TENANT_TABLES,
} from '@multiplayer/db';
import { withActor } from '../../src/pg/client.js';
import {
  openPgHarness,
  resetHarness,
  insertUser,
  projectInput,
  PG_ENABLED,
  type PgHarness,
} from './harness.js';
import { requiredDatabaseUrl } from '../helpers/test-app.js';
import type { ProjectNeedContent } from '../../src/project-needs.js';
const content: ProjectNeedContent = {
  kind: 'DESIGN',
  summary: 'Native persisted opportunity 🦉',
  skills: [' TypeScript ', 'typescript', 'Diseño'],
  destination: { kind: 'PROJECT' },
};
const slug = 'native-project-needs';
let h: PgHarness;
let pool: ReturnType<typeof createPool>;
let projectId: string;
async function sql(
  actor: string | null,
  operation = 'PUBLISH',
  patch: {
    id?: unknown;
    key?: unknown;
    expected?: unknown;
    content?: unknown;
    status?: unknown;
    projectId?: unknown;
  } = {},
) {
  const args = [
    patch.projectId ?? projectId,
    operation,
    patch.id ?? 'need_direct',
    patch.key === undefined ? (operation === 'PUBLISH' ? 'direct-request-key' : null) : patch.key,
    patch.expected === undefined ? (operation === 'PUBLISH' ? null : 1) : patch.expected,
    patch.content === undefined
      ? operation === 'STATUS'
        ? null
        : JSON.stringify(content)
      : JSON.stringify(patch.content),
    patch.status === undefined ? null : patch.status,
  ];
  return withActor(pool, actor, (tx) =>
    tx.query(
      'SELECT public.write_project_need_guarded($1,$2,$3,$4,$5,$6::jsonb,$7) AS result',
      args,
    ),
  );
}
async function waitForGuardLock(name: string) {
  const until = Date.now() + 2200;
  while (Date.now() < until) {
    const result = await h.owner.query(
      "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND usename='app_user' AND wait_event_type='Lock' AND query LIKE $1",
      [`%${name}%`],
    );
    if (result.rowCount) return;
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error('Guard did not reach the expected real row-lock wait');
}

const needFunctionSignatures = [
  'project_need_skill_key(text)',
  'normalize_project_need_content(jsonb)',
  'can_configure_project_needs(text)',
  'project_need_destination_readable(text,text,text,boolean)',
  'write_project_need_guarded(text,text,text,text,integer,jsonb,text)',
  'find_created_project_need_guarded(text,text)',
];
async function databaseSnapshot(client: PoolClient) {
  const query = async (sql: string) => (await client.query(sql)).rows as Record<string, unknown>[];
  const tables = await query(
    "SELECT relname,relrowsecurity,relforcerowsecurity,relacl::text FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' ORDER BY relname",
  );
  const rows: Record<string, unknown[]> = {};
  for (const table of tables) {
    const name = String(table.relname);
    if (!/^[a-z_]+$/.test(name)) throw new Error('Unexpected fixture table name');
    rows[name] = await query(`SELECT * FROM public."${name}" ORDER BY to_jsonb("${name}")::text`);
  }
  return JSON.parse(
    JSON.stringify({
      rows,
      tables,
      columns: await query(
        "SELECT table_name,column_name,data_type,is_nullable,column_default FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position",
      ),
      policies: await query(
        "SELECT * FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname",
      ),
      constraints: await query(
        "SELECT conname,conrelid::regclass::text relation,pg_get_constraintdef(oid) definition FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY relation,conname",
      ),
      indexes: await query(
        "SELECT * FROM pg_indexes WHERE schemaname='public' ORDER BY tablename,indexname",
      ),
      functions: await query(
        "SELECT proname AS name,oid::regprocedure::text signature,prosecdef,proacl::text,pg_get_functiondef(oid) definition FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY signature",
      ),
      defaults: await query(
        'SELECT defaclrole::regrole::text role,defaclnamespace::regnamespace::text namespace,defaclobjtype,defaclacl::text FROM pg_default_acl ORDER BY 1,2,3',
      ),
      roles: await query(
        "SELECT rolname,rolconfig,rolsuper,rolbypassrls,rolcanlogin FROM pg_roles WHERE rolname IN ('app_user','app_service') ORDER BY rolname",
      ),
    }),
  ) as { rows: Record<string, unknown[]> } & Record<
    | 'tables'
    | 'columns'
    | 'policies'
    | 'constraints'
    | 'indexes'
    | 'functions'
    | 'defaults'
    | 'roles',
    Record<string, unknown>[]
  >;
}

describe.skipIf(!PG_ENABLED)('native project-needs authority and persisted boundaries', () => {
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
    for (const id of ['owner', 'editor', 'other'])
      await insertUser(h.owner, {
        id,
        email: `${id}@native-needs.test`,
        username: `native_needs_${id}`,
      });
    projectId = (await h.app.createSeedProject('owner', projectInput(slug))).id;
    await h.owner.query(
      "INSERT INTO project_members(project_id,user_id,role,sponsored,created_at) VALUES($1,'editor','ADMIN',false,1)",
      [projectId],
    );
  });
  it('registers and forces RLS, exposes only safe columns, and revokes ordinary raw writes', async () => {
    expect(Object.hasOwn(schema, 'projectNeeds')).toBe(true);
    expect(schema.projectNeeds).toBe(projectNeeds);
    expect(TENANT_TABLES).toContain('project_needs');
    expect(
      (
        await h.owner.query(
          "SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid='public.project_needs'::regclass",
        )
      ).rows[0],
    ).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
    expect(
      (await h.owner.query("SELECT id FROM _migrations WHERE id='0058_project_needs.sql'"))
        .rowCount,
    ).toBe(1);
    const created = await sql('owner');
    const saved = created.rows[0].result.need;
    expect(saved.skills).toEqual([' TypeScript ', 'Diseño']);
    for (const column of ['creator_actor_id', 'request_key', 'creation_content']) {
      expect(saved).not.toHaveProperty(column);
      await expect(
        withActor(pool, 'owner', (tx) => tx.query(`SELECT ${column} FROM project_needs`)),
      ).rejects.toMatchObject({ code: '42501' });
    }
    for (const command of [
      "INSERT INTO project_needs(id) VALUES('illegal')",
      "UPDATE project_needs SET status='CLOSED'",
      'DELETE FROM project_needs',
    ])
      await expect(withActor(pool, 'owner', (tx) => tx.query(command))).rejects.toMatchObject({
        code: '42501',
      });
    expect(
      (await withActor(pool, null, (tx) => tx.query('SELECT id FROM project_needs'))).rows,
    ).toEqual([{ id: 'need_direct' }]);
    expect(
      (
        await h.owner.query(
          'SELECT creator_actor_id,request_key,creation_content FROM project_needs WHERE id=$1',
          [saved.id],
        )
      ).rows[0],
    ).toMatchObject({
      creator_actor_id: 'owner',
      request_key: 'direct-request-key',
      creation_content: { skills: [' TypeScript ', 'Diseño'] },
    });
  });
  it('removes inherited defaults only from new objects and preserves a populated upgrade plus rollback', async () => {
    const client = await h.owner.connect();
    const before = await databaseSnapshot(client);
    await client.query('BEGIN');
    try {
      await client.query('DROP TABLE public.project_needs');
      for (const signature of needFunctionSignatures)
        await client.query(`DROP FUNCTION public.${signature}`);
      await client.query("DELETE FROM _migrations WHERE id='0058_project_needs.sql'");
      const before57 = await databaseSnapshot(client);
      await client.query(
        'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO PUBLIC, app_user, app_service',
      );
      await client.query(
        'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO PUBLIC, app_user, app_service',
      );
      const defaults = (await databaseSnapshot(client)).defaults;
      await client.query(await readFile(join(migrationsDir(), '0058_project_needs.sql'), 'utf8'));
      const after = await databaseSnapshot(client);
      for (const [name, rows] of Object.entries(before57.rows))
        expect(after.rows[name]).toEqual(rows);
      expect(after.rows.project_needs).toEqual([]);
      expect(after.tables.filter((row) => row.relname !== 'project_needs')).toEqual(
        before57.tables,
      );
      expect(after.columns.filter((row) => row.table_name !== 'project_needs')).toEqual(
        before57.columns,
      );
      expect(after.policies.filter((row) => row.tablename !== 'project_needs')).toEqual(
        before57.policies,
      );
      expect(after.constraints.filter((row) => row.relation !== 'project_needs')).toEqual(
        before57.constraints,
      );
      expect(after.indexes.filter((row) => row.tablename !== 'project_needs')).toEqual(
        before57.indexes,
      );
      const names = new Set(needFunctionSignatures.map((signature) => signature.split('(')[0]));
      expect(after.functions.filter((row) => !names.has(String(row.name)))).toEqual(
        before57.functions,
      );
      expect(after.defaults).toEqual(defaults);
      expect(after.roles).toEqual(before57.roles);
      const tableAcl = await client.query(
        "SELECT CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS role,a.privilege_type AS privilege,a.is_grantable FROM pg_class c CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) a WHERE c.oid='project_needs'::regclass AND a.grantee<>c.relowner ORDER BY role,privilege",
      );
      expect(tableAcl.rows).toEqual(
        ['INSERT', 'SELECT', 'UPDATE'].map((privilege) => ({
          role: 'app_service',
          privilege,
          is_grantable: false,
        })),
      );
      const functionAcl = await client.query(
        "SELECT p.proname AS name,CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END AS role,a.privilege_type,a.is_grantable FROM pg_proc p CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE p.pronamespace='public'::regnamespace AND p.proname=ANY($1::text[]) AND a.grantee<>p.proowner",
        [[...names]],
      );
      expect(
        functionAcl.rows
          .map((row) => `${row.name}:${row.role}:${row.privilege_type}:${row.is_grantable}`)
          .sort(),
      ).toEqual(
        [
          'project_need_skill_key:app_user:EXECUTE:false',
          'project_need_skill_key:app_service:EXECUTE:false',
          'can_configure_project_needs:app_user:EXECUTE:false',
          'project_need_destination_readable:app_user:EXECUTE:false',
          'write_project_need_guarded:app_user:EXECUTE:false',
          'find_created_project_need_guarded:app_user:EXECUTE:false',
        ].sort(),
      );
      await client.query('SET LOCAL ROLE app_user');
      await client.query("SELECT set_config('app.user_id','owner',true)");
      await client.query(
        "SELECT write_project_need_guarded($1,'PUBLISH','need_default_acl','private-default-acl-key',NULL,$2::jsonb,NULL)",
        [projectId, JSON.stringify(content)],
      );
      await client.query("SELECT set_config('app.user_id','',true)");
      expect((await client.query('SELECT id FROM project_needs')).rows).toEqual([
        { id: 'need_default_acl' },
      ]);
      for (const command of [
        'SELECT creator_actor_id,request_key,creation_content FROM project_needs',
        "INSERT INTO project_needs(id) VALUES('illegal')",
        "UPDATE project_needs SET status='CLOSED'",
        'DELETE FROM project_needs',
        "SELECT normalize_project_need_content('{}'::jsonb)",
      ]) {
        await client.query('SAVEPOINT expected_acl_denial');
        let error: unknown;
        try {
          await client.query(command);
        } catch (caught) {
          error = caught;
        }
        await client.query('ROLLBACK TO SAVEPOINT expected_acl_denial');
        await client.query('RELEASE SAVEPOINT expected_acl_denial');
        expect(error).toMatchObject({ code: '42501' });
      }
      await client.query('RESET ROLE');
      expect(
        (await client.query('SELECT creator_actor_id,request_key FROM project_needs')).rows,
      ).toEqual([{ creator_actor_id: 'owner', request_key: 'private-default-acl-key' }]);
    } finally {
      await client.query('ROLLBACK');
      try {
        expect(await databaseSnapshot(client)).toEqual(before);
      } finally {
        client.release();
      }
    }
  });
  it('preserves real persisted records when the existing migration runner reapplies its ledger', async () => {
    const first = await h.app.publishProjectNeed('owner', slug, {
      requestKey: 'migrate-replay',
      content,
    });
    const before = (
      await h.owner.query('SELECT row_to_json(n) AS record FROM project_needs n WHERE id=$1', [
        first.need.id,
      ])
    ).rows[0].record;
    await migrate(h.owner);
    expect(
      (
        await h.owner.query('SELECT row_to_json(n) AS record FROM project_needs n WHERE id=$1', [
          first.need.id,
        ])
      ).rows[0].record,
    ).toEqual(before);
    expect(
      (await h.owner.query('SELECT count(*)::int AS count FROM _migrations')).rows[0].count,
    ).toBe(61);
  });
  it('validates direct guarded SQL inputs independently of TypeScript', async () => {
    const invalid = [
      null,
      [],
      { ...content, kind: 'MONEY' },
      { ...content, summary: '' },
      { ...content, summary: '\u00a0\n' },
      { ...content, summary: '🦉'.repeat(501) },
      { ...content, skills: ['\u3000'] },
      { ...content, skills: [4] },
      { ...content, skills: Array(13).fill('x') },
      { ...content, destination: { kind: 'PROJECT', id: null } },
      { ...content, destination: { kind: 'CHANNEL', id: '../bad' } },
      { ...content, destination: { kind: 'PROJECT', other: 1 } },
      { ...content, other: 1 },
    ];
    for (const candidate of invalid)
      await expect(sql('owner', 'PUBLISH', { content: candidate })).rejects.toMatchObject({
        code: '22023',
      });
    for (const patch of [
      { key: 'short' },
      { key: 'bad/key' },
      { expected: 1 },
      { status: 'OPEN' },
      { id: 'bad/id' },
    ])
      await expect(sql('owner', 'PUBLISH', patch)).rejects.toMatchObject({ code: '22023' });
    await expect(sql('owner', 'DELETE')).rejects.toMatchObject({ code: '22023' });
    expect(
      (await h.owner.query('SELECT count(*)::int AS count FROM project_needs')).rows[0].count,
    ).toBe(0);
    await sql('owner');
    await expect(sql('owner', 'UPDATE', { expected: 0 })).rejects.toMatchObject({ code: '22023' });
    await expect(sql('owner', 'STATUS', { status: 'SHIPPED' })).rejects.toMatchObject({
      code: '22023',
    });
    await expect(
      sql('owner', 'UPDATE', { content: { ...content, summary: '\ud800' } }),
    ).rejects.toMatchObject({ code: '22P02' });
  });
  it('cannot use another actor’s creation key for readback or replay authority', async () => {
    await sql('owner');
    expect(
      (
        await withActor(pool, 'editor', (tx) =>
          tx.query('SELECT find_created_project_need_guarded($1,$2) AS need', [
            projectId,
            'direct-request-key',
          ]),
        )
      ).rows[0].need,
    ).toBeNull();
    await expect(
      withActor(pool, 'other', (tx) =>
        tx.query('SELECT find_created_project_need_guarded($1,$2)', [
          projectId,
          'direct-request-key',
        ]),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(sql('other')).rejects.toMatchObject({ code: '42501' });
    const otherCreator = await sql('editor', 'PUBLISH', { id: 'need_editor' });
    expect(otherCreator.rows[0].result.created).toBe(true);
    expect(
      (await h.owner.query('SELECT count(*)::int AS count FROM project_needs')).rows[0].count,
    ).toBe(2);
  });
  it('honors project and organization configure roles without expanding MAINTAINER or billing authority', async () => {
    for (const role of [
      'OWNER',
      'ADMIN',
      'MAINTAINER',
      'REVIEWER',
      'BUILDER',
      'MEMBER',
      'OBSERVER',
      'SPONSOR',
    ]) {
      await h.owner.query(
        "UPDATE project_members SET role=$2 WHERE project_id=$1 AND user_id='editor'",
        [projectId, role],
      );
      const operation = sql('editor', 'PUBLISH', {
        id: `need_role_${role}`,
        key: `role-request-${role}`,
      });
      if (['OWNER', 'ADMIN'].includes(role)) await expect(operation).resolves.toBeDefined();
      else await expect(operation).rejects.toMatchObject({ code: '42501' });
    }
    await h.owner.query(
      "INSERT INTO organizations(id,name,slug,billing_account_id,created_at) VALUES('needs_org','Needs organization','needs-org','needs_billing_fixture',1)",
    );
    await h.owner.query("UPDATE projects SET organization_id='needs_org' WHERE id=$1", [projectId]);
    await h.owner.query(
      "INSERT INTO org_members(organization_id,user_id,role) VALUES('needs_org','other','ORG_OWNER')",
    );
    for (const role of ['ORG_OWNER', 'ORG_ADMIN', 'ORG_BILLING_ADMIN', 'ORG_MEMBER', 'ORG_GUEST']) {
      await h.owner.query(
        "UPDATE org_members SET role=$1 WHERE organization_id='needs_org' AND user_id='other'",
        [role],
      );
      const operation = sql('other', 'PUBLISH', { id: `need_${role}`, key: `org-request-${role}` });
      if (['ORG_OWNER', 'ORG_ADMIN'].includes(role)) await expect(operation).resolves.toBeDefined();
      else await expect(operation).rejects.toMatchObject({ code: '42501' });
    }
    await h.owner.query("DELETE FROM org_members WHERE user_id='other'");
    await h.owner.query("UPDATE users SET is_platform_admin=true WHERE id='other'");
    await expect(sql('other')).rejects.toMatchObject({ code: '42501' });
  });
  it('rechecks project, same-project target and publication scope under raw RLS reads', async () => {
    const channel = (await h.app.loadProjectWorkspace(slug, 'owner')).channels[0]!;
    await sql('owner', 'PUBLISH', {
      content: { ...content, destination: { kind: 'CHANNEL', id: channel.id } },
    });
    await h.owner.query('DELETE FROM channels WHERE id=$1', [channel.id]);
    expect(
      (await withActor(pool, null, (tx) => tx.query('SELECT id FROM project_needs'))).rows,
    ).toEqual([]);
    expect(
      (await withActor(pool, 'editor', (tx) => tx.query('SELECT id FROM project_needs'))).rows,
    ).toEqual([{ id: 'need_direct' }]);
    expect((await h.app.listPublicProjectNeeds()).items).toEqual([]);
    await sql('owner', 'STATUS', { status: 'CLOSED' });
    await expect(sql('owner', 'STATUS', { expected: 2, status: 'OPEN' })).rejects.toMatchObject({
      code: '02000',
    });
    await h.owner.query("UPDATE projects SET visibility='PRIVATE' WHERE id=$1", [projectId]);
    expect(
      (await withActor(pool, null, (tx) => tx.query('SELECT id FROM project_needs'))).rows,
    ).toEqual([]);
    await expect(
      withActor(pool, 'other', (tx) =>
        tx.query('SELECT find_created_project_need_guarded($1,$2)', [
          projectId,
          'direct-request-key',
        ]),
      ),
    ).rejects.toMatchObject({ code: '02000' });
  });
  for (const operation of ['publish', 'update', 'recovery'] as const) {
    it(`rechecks an actual membership revocation while ${operation} waits for the guarded row lock`, async () => {
      const first = await h.app.publishProjectNeed('owner', slug, {
        requestKey: 'before-revocation',
        content,
      });
      const blocker = await h.owner.connect();
      await blocker.query('BEGIN');
      try {
        await blocker.query(
          "UPDATE project_members SET role='MEMBER' WHERE project_id=$1 AND user_id='owner'",
          [projectId],
        );
        const pending =
          operation === 'publish'
            ? h.app.publishProjectNeed('owner', slug, { requestKey: 'after-revocation', content })
            : operation === 'update'
              ? h.app.updateProjectNeed('owner', slug, first.need.id, {
                  expectedRevision: 1,
                  content: { ...content, summary: 'Denied update' },
                })
              : h.app.findCreatedProjectNeed('owner', slug, 'before-revocation');
        const result = pending.catch((error) => error);
        await waitForGuardLock(
          operation === 'recovery'
            ? 'find_created_project_need_guarded'
            : 'write_project_need_guarded',
        );
        await blocker.query('COMMIT');
        expect(await result).toMatchObject({ code: 'FORBIDDEN' });
        expect((await h.owner.query('SELECT summary,revision FROM project_needs')).rows).toEqual([
          { summary: content.summary, revision: 1 },
        ]);
      } finally {
        await blocker.query('ROLLBACK');
        blocker.release();
      }
    });
  }
});
