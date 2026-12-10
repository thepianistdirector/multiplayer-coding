import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import {
  appDatabaseUrl,
  createPool,
  createServicePool,
  migrate,
  migrationsDir,
} from '@multiplayer/db';
import { describe, expect, it } from 'vitest';
import { PgApp } from '../../src/pg/app.js';
import { withActor } from '../../src/pg/client.js';
import { requiredDatabaseUrl } from '../helpers/test-app.js';

const functions = [
  'task_question_scope(text,text,text)',
  'task_question_citation(text)',
  'task_question_authority(text,boolean)',
  'create_task_question_guarded(text,text,jsonb)',
  'record_task_question_decision_guarded(text,text,text,jsonb)',
];
const tables = ['task_questions', 'task_question_decisions'];

describe.skipIf(process.env.TEST_PG !== '1')('task-question migration privilege boundary', () => {
  it('closes inherited object grants without changing defaults or unrelated objects', async () => {
    const suffix = randomUUID().replaceAll('-', '').slice(0, 16);
    const database = `tanduna_t156_acl_${suffix}`;
    // New synthetic API-role names also prove the migration does not require Supabase role names.
    const roles = ['anonymous', 'authenticated', 'service'].map((kind) => `t156_${kind}_${suffix}`);
    const url = new URL(requiredDatabaseUrl());
    url.pathname = '/postgres';
    const admin = createPool(url.toString(), { max: 1 });
    await admin.query(`CREATE DATABASE "${database}"`);
    url.pathname = `/${database}`;
    const owner = createPool(url.toString(), { max: 2 });
    const pool = createPool(appDatabaseUrl(url.toString()), { max: 2 });
    const servicePool = createServicePool(url.toString(), { max: 2 });
    const createdRoles: string[] = [];
    try {
      await owner.query(
        'CREATE TABLE _migrations(id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
      );
      for (const file of (await readdir(migrationsDir()))
        .filter((file) => file.endsWith('.sql') && file < '0050')
        .sort()) {
        await owner.query(await readFile(path.join(migrationsDir(), file), 'utf8'));
        await owner.query('INSERT INTO _migrations(id) VALUES($1)', [file]);
      }
      const app = new PgApp({ pool, servicePool });
      await app.createSeedUser({
        id: 'owner',
        username: 'question_owner',
        email: 'owner@question.invalid',
        displayName: 'Owner',
        password: 'password123',
      });
      const project = await app.createSeedProject('owner', {
        slug: 'acl-question',
        name: 'ACL fixture',
        tagline: 'Synthetic',
        descriptionMarkdown: 'Local only',
        visibility: 'PUBLIC',
        kind: 'OPEN_SOURCE',
      });
      const task = await app.createTask('owner', project.id, {
        title: 'Exact old task',
        goal: 'Preserve',
        body: 'Untouched text',
        acceptanceCriteria: ['Preserve'],
        repositoryId: null,
        baseSha: null,
        allowedPaths: [],
        prohibitedPaths: [],
        requiredCommands: [],
        networkPolicy: 'none',
        secretScope: [],
        maxExecutionPermissions: [],
        expectedArtifactType: null,
      });
      const channels = await owner.query('SELECT id FROM channels WHERE project_id=$1 LIMIT 1', [project.id]);
      const channelId = channels.rows[0].id as string;
      const beforeTask = await app.getScopedTask(project.slug, task.id, 'owner');
      for (const role of roles) {
        await owner.query(`CREATE ROLE "${role}" NOLOGIN`);
        createdRoles.push(role);
        await owner.query(`GRANT USAGE ON SCHEMA public TO "${role}"`);
        await owner.query(
          `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO "${role}"`,
        );
        await owner.query(
          `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO "${role}"`,
        );
      }
      // These defaults belong only to the owner in this fresh database, not the cluster.
      await owner.query('ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC');
      await owner.query('CREATE TABLE acl_unrelated(id integer)');
      await owner.query(
        'CREATE FUNCTION acl_unrelated_function() RETURNS integer LANGUAGE sql AS $$ SELECT 1 $$',
      );
      const defaultAcl = async () =>
        (await owner.query('SELECT to_jsonb(d) AS row FROM pg_default_acl d ORDER BY oid')).rows;
      const unrelatedAcl = async () =>
        (
          await owner.query(
            "SELECT relacl::text AS acl FROM pg_class WHERE oid='acl_unrelated'::regclass UNION ALL SELECT proacl::text FROM pg_proc WHERE oid='acl_unrelated_function()'::regprocedure",
          )
        ).rows;
      const beforeDefaults = await defaultAcl();
      const beforeUnrelated = await unrelatedAcl();
      await migrate(owner);
      await migrate(owner);
      const matrix = [];
      for (const role of roles) {
        for (const table of tables) {
          const result = await owner.query('SELECT has_table_privilege($1,$2,$3) AS allowed', [
            role,
            `public.${table}`,
            'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER',
          ]);
          matrix.push({ role, object: table, allowed: result.rows[0]!.allowed });
        }
        for (const fn of functions) {
          const result = await owner.query(
            "SELECT has_function_privilege($1,$2,'EXECUTE') AS allowed",
            [role, `public.${fn}`],
          );
          matrix.push({ role, object: fn, allowed: result.rows[0]!.allowed });
        }
      }
      console.info('task-question explicit default grant matrix', JSON.stringify(matrix));
      expect(matrix.filter((row) => row.allowed)).toEqual([]);
      expect(await defaultAcl()).toEqual(beforeDefaults);
      expect(await unrelatedAcl()).toEqual(beforeUnrelated);
      expect(await app.getScopedTask(project.slug, task.id, 'owner')).toEqual(beforeTask);
      expect(
        (
          await owner.query(
            'SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid=ANY($1::regclass[])',
            [tables.map((t) => `public.${t}`)],
          )
        ).rows,
      ).toEqual([
        { relrowsecurity: true, relforcerowsecurity: true },
        { relrowsecurity: true, relforcerowsecurity: true },
      ]);
      for (const table of tables) {
        expect(
          (
            await owner.query(
              "SELECT has_table_privilege('app_user',$1,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS allowed",
              [`public.${table}`],
            )
          ).rows[0]!.allowed,
        ).toBe(false);
        // Compare actual owner ACLs, not superuser effective privileges (which bypass ACLs).
        const ownerAcl = async (name: string) =>
          (
            await owner.query(
              "SELECT a.privilege_type,a.is_grantable FROM pg_class c CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) a WHERE c.oid=$1::regclass AND a.grantee=c.relowner ORDER BY a.privilege_type",
              [name],
            )
          ).rows;
        expect(await ownerAcl(`public.${table}`)).toEqual(await ownerAcl('public.acl_unrelated'));
        const directReaders = (
          await owner.query(
            "SELECT a.grantee::regrole::text AS role,a.privilege_type FROM pg_class c CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) a WHERE c.oid=$1::regclass AND a.grantee<>c.relowner ORDER BY role,a.privilege_type",
            [`public.${table}`],
          )
        ).rows;
        expect(directReaders).toEqual(
          table === 'task_questions' ? [{ role: 'app_user', privilege_type: 'SELECT' }] : [],
        );
      }
      expect(
        (
          await owner.query(
            "SELECT has_table_privilege('app_user','task_questions','SELECT') AS allowed",
          )
        ).rows[0]!.allowed,
      ).toBe(true);
      expect(
        (
          await owner.query(
            "SELECT has_table_privilege('app_user','task_question_decisions','SELECT') AS allowed",
          )
        ).rows[0]!.allowed,
      ).toBe(false);
      const columns = (
        await owner.query(
          "SELECT attname,has_column_privilege('app_user',attrelid,attnum,'SELECT') AS allowed FROM pg_attribute WHERE attrelid='task_question_decisions'::regclass AND attnum>0 AND NOT attisdropped ORDER BY attname",
        )
      ).rows;
      expect(columns.filter((row) => row.allowed).map((row) => row.attname)).toEqual([
        'answer',
        'disposition',
        'id',
        'project_id',
        'question_id',
        'recorded_at',
        'recorded_by',
        'sequence',
      ]);
      for (const fn of functions) {
        const grants = (
          await owner.query(
            "SELECT a.grantee::regrole::text AS role,a.privilege_type FROM pg_proc p CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=$1::regprocedure AND a.grantee<>p.proowner ORDER BY role,a.privilege_type",
            [`public.${fn}`],
          )
        ).rows;
        expect(grants).toEqual(
          fn.startsWith('task_question_authority(')
            ? []
            : [{ role: 'app_user', privilege_type: 'EXECUTE' }],
        );
        const ownerAcl = async (name: string) =>
          (
            await owner.query(
              "SELECT a.privilege_type,a.is_grantable FROM pg_proc p CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=$1::regprocedure AND a.grantee=p.proowner ORDER BY a.privilege_type",
              [name],
            )
          ).rows;
        expect(await ownerAcl(`public.${fn}`)).toEqual(
          await ownerAcl('public.acl_unrelated_function()'),
        );
        expect(
          (
            await owner.query("SELECT has_function_privilege('app_user',$1,'EXECUTE') AS allowed", [
              `public.${fn}`,
            ])
          ).rows[0]!.allowed,
        ).toBe(!fn.startsWith('task_question_authority('));
      }
      // The application no longer uses these tables, but until a migration drops them
      // their saved rows stay behind row-level security.
      await app.createSeedUser({
        id: 'outsider',
        username: 'question_outsider',
        email: 'outsider@question.invalid',
        displayName: 'Outsider',
        password: 'password123',
      });
      const input = {
        taskId: task.id,
        expectedTaskRevision: task.revision,
        channelId,
        question: 'Which way?',
        blockedWork: 'Implementation',
        contextUrl: null,
        nonce: 'same',
      };
      await withActor(pool, 'owner', (tx) =>
        tx.query('SELECT public.create_task_question_guarded($1,$2,$3::jsonb)', [
          project.slug,
          'question_acl',
          JSON.stringify(input),
        ]),
      );
      await owner.query("UPDATE projects SET visibility='PRIVATE' WHERE id=$1", [project.id]);
      const visibleTo = async (actor: string | null) =>
        (await withActor(pool, actor, (tx) => tx.query('SELECT id FROM task_questions'))).rows;
      expect(await visibleTo('owner')).toEqual([{ id: 'question_acl' }]);
      expect(await visibleTo('outsider')).toEqual([]);
      expect(await visibleTo(null)).toEqual([]);
      const client = await owner.connect();
      try {
        for (const role of roles) {
          await client.query(`SET ROLE "${role}"`);
          try {
            await expect(client.query('SELECT * FROM public.task_questions')).rejects.toMatchObject(
              { code: '42501', message: expect.stringContaining('permission denied') },
            );
            await expect(
              client.query('SELECT public.task_question_authority($1,false)', [project.id]),
            ).rejects.toMatchObject({
              code: '42501',
              message: expect.stringContaining('permission denied for function'),
            });
          } finally {
            await client.query('RESET ROLE');
          }
        }
      } finally {
        client.release();
      }
    } finally {
      await Promise.all([pool.end(), servicePool.end(), owner.end()]);
      try {
        await admin.query(`DROP DATABASE "${database}"`);
      } finally {
        for (const role of createdRoles) await admin.query(`DROP ROLE "${role}"`);
        await admin.end();
      }
    }
  });
});
