import { randomBytes } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import {
  appDatabaseUrl,
  createPool,
  createServicePool,
  migrate,
  migrationsDir,
} from '@multiplayer/db';
import type { Pool, PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withActor, withService } from '../../src/pg/client.js';
import { requiredDatabaseUrl } from '../helpers/test-app.js';

// Exact legacy column lists from R24 pg/source-control.ts. Values are synthetic.
const stateSql = `INSERT INTO github_connection_states
  (id, state_hash, user_id, project_id, created_at, expires_at, consumed_at)
  VALUES ($1, $2, $3, $4, $5, $6, NULL)`;
const candidateSql = `INSERT INTO github_repository_candidates (
  id, connection_id, user_id, project_id, installation_id,
  installation_account_id, installation_account_node_id, installation_account_login,
  repository_id, repository_node_id, name, full_name, owner_id, owner_node_id,
  owner_login, html_url, default_branch, permissions, expires_at
) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
  $15, $16, $17, $18::jsonb, $19)`;
const at = 1_788_690_000_000;
const stateValues = (id: string, projectId: string | null) => [
  id,
  `${id}_hash`,
  'rollout_owner',
  projectId,
  at,
  at + 600_000,
];
const candidateValues = (
  id: string,
  stateId: string,
  projectId: string | null = 'rollout_project',
) => [
  id,
  stateId,
  'rollout_owner',
  projectId,
  99,
  7,
  'U_7',
  'fixture',
  42,
  'R_42',
  'repo',
  'fixture/repo',
  7,
  'U_7',
  'fixture',
  'https://github.com/fixture/repo',
  'main',
  null,
  at + 600_000,
];
const stateInsert = (
  tx: PoolClient,
  id: string,
  projectId: string | null,
  purpose?: string | null,
) =>
  purpose === undefined
    ? tx.query(stateSql, stateValues(id, projectId))
    : tx.query(
        `INSERT INTO github_connection_states (id,state_hash,user_id,project_id,created_at,expires_at,consumed_at,purpose)
     VALUES ($1,$2,$3,$4,$5,$6,NULL,$7)`,
        [...stateValues(id, projectId), purpose],
      );

const privilegesSql = `SELECT role, table_name,
  has_table_privilege(role, 'public.' || table_name, 'SELECT') AS can_select,
  has_table_privilege(role, 'public.' || table_name, 'INSERT') AS can_insert,
  has_table_privilege(role, 'public.' || table_name, 'UPDATE') AS can_update,
  has_table_privilege(role, 'public.' || table_name, 'DELETE') AS can_delete
  FROM unnest(ARRAY['app_user','app_service']) role
  CROSS JOIN unnest(ARRAY['github_connection_states','github_repository_candidates','users','projects']) table_name
  ORDER BY role,table_name`;

describe.skipIf(process.env.TEST_PG !== '1')(
  'R24 writes through the repository-first rollout',
  () => {
    let owner: Pool, actor: Pool, service: Pool, admin: Pool;
    let databaseName: string | undefined;
    let beforeStates: Record<string, unknown>[], beforeCandidates: Record<string, unknown>[];
    let beforeProjects: Record<string, unknown>[], beforePrivileges: Record<string, unknown>[];
    beforeAll(async () => {
      const url = new URL(requiredDatabaseUrl());
      // Always create a unique database. Never reset a caller's existing database or terminate sessions.
      databaseName = `rollout_upgrade_${Date.now()}_${randomBytes(4).toString('hex')}`;
      const adminUrl = new URL(url);
      adminUrl.pathname = '/postgres';
      admin = createPool(adminUrl.toString(), { max: 1 });
      await admin.query(`CREATE DATABASE "${databaseName}"`);
      url.pathname = `/${databaseName}`;
      owner = createPool(url.toString(), { max: 2 });
      actor = createPool(appDatabaseUrl(url.toString()), { max: 2 });
      service = createServicePool(url.toString(), { max: 2 });
      await owner.query(
        'CREATE TABLE _migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
      );
      for (const name of (await readdir(migrationsDir()))
        .filter((name) => name.endsWith('.sql') && name < '0041')
        .sort()) {
        await owner.query(await readFile(path.join(migrationsDir(), name), 'utf8'));
        await owner.query('INSERT INTO _migrations(id) VALUES ($1)', [name]);
      }
      expect(
        (await owner.query('SELECT id FROM _migrations ORDER BY id DESC LIMIT 1')).rows[0].id,
      ).toBe('0040_task_planning_supersession.sql');
      await owner.query(`INSERT INTO users (id,email,username,display_name,password_hash,created_at)
      VALUES ('rollout_owner','owner@fixture.invalid','rolloutowner','Owner','fixture-not-a-password',1),
      ('rollout_other','other@fixture.invalid','rolloutother','Other','fixture-not-a-password',1)`);
      await owner.query(`INSERT INTO projects
      (id,owner_user_id,slug,name,tagline,description_markdown,visibility,kind,status,created_at)
      VALUES ('rollout_project','rollout_owner','rollout-project','Existing project','Fixture','Existing text','PUBLIC','APP','ACTIVE',1)`);
      await owner.query(`INSERT INTO project_members (project_id,user_id,role,created_at)
      VALUES ('rollout_project','rollout_owner','OWNER',1)`);
      await withService(service, 'rollout_owner', async (tx) => {
        await tx.query(stateSql, stateValues('old_identity', null));
        await tx.query(stateSql, stateValues('old_project', 'rollout_project'));
        await tx.query('UPDATE github_connection_states SET consumed_at=$1 WHERE id=$2', [
          at,
          'old_project',
        ]);
        await tx.query(candidateSql, candidateValues('old_candidate', 'old_project'));
      });
      beforeStates = (await owner.query('SELECT * FROM github_connection_states ORDER BY id')).rows;
      beforeCandidates = (
        await owner.query('SELECT * FROM github_repository_candidates ORDER BY id')
      ).rows;
      beforeProjects = (await owner.query('SELECT * FROM projects ORDER BY id')).rows;
      beforePrivileges = (await owner.query(privilegesSql)).rows;
      await migrate(owner);
      await migrate(owner); // Normal migrator replay skips applied files; never rerun raw DDL.
    });
    afterAll(async () => {
      await Promise.all([actor?.end(), service?.end(), owner?.end()]);
      try {
        if (databaseName && admin) await admin.query(`DROP DATABASE "${databaseName}"`);
      } finally {
        await admin?.end();
      }
    });

    it('preserves populated 0040 rows and backfills only the new fields', async () => {
      const states = (
        await owner.query(
          "SELECT * FROM github_connection_states WHERE id LIKE 'old_%' ORDER BY id",
        )
      ).rows;
      expect(states.map(({ purpose: _purpose, ...row }) => row)).toEqual(beforeStates);
      expect(states.map((row) => [row.id, row.purpose])).toEqual([
        ['old_identity', 'identity'],
        ['old_project', 'project_connection'],
      ]);
      const candidates = (
        await owner.query("SELECT * FROM github_repository_candidates WHERE id='old_candidate'")
      ).rows;
      expect(
        candidates.map(
          ({
            visibility: _visibility,
            created_project_id: _created,
            creation_input: _input,
            ...row
          }) => row,
        ),
      ).toEqual(beforeCandidates);
      expect(candidates[0]).toMatchObject({
        visibility: 'PUBLIC',
        created_project_id: null,
        creation_input: null,
      });
      expect((await owner.query('SELECT * FROM projects ORDER BY id')).rows).toEqual(
        beforeProjects,
      );
    });

    it('accepts both exact R24 start INSERTs after upgrade and a public callback INSERT', async () => {
      await withService(service, 'rollout_owner', async (tx) => {
        await tx.query(stateSql, stateValues('legacy_identity', null));
        await tx.query(stateSql, stateValues('legacy_project', 'rollout_project'));
        await tx.query(
          'UPDATE github_connection_states SET consumed_at=$1,expires_at=$2 WHERE id=$3',
          [at, at + 600_000, 'legacy_project'],
        );
        await tx.query(candidateSql, candidateValues('legacy_candidate', 'legacy_project'));
      });
      expect(
        (
          await owner.query(
            "SELECT id,purpose FROM github_connection_states WHERE id LIKE 'legacy_%' ORDER BY id",
          )
        ).rows,
      ).toEqual([
        { id: 'legacy_identity', purpose: 'identity' },
        { id: 'legacy_project', purpose: 'project_connection' },
      ]);
      expect(
        (
          await owner.query(
            "SELECT visibility FROM github_repository_candidates WHERE id='legacy_candidate'",
          )
        ).rows,
      ).toEqual([{ visibility: 'PUBLIC' }]);
    });

    it('preserves explicit new intents and PUBLIC/PRIVATE candidate values', async () => {
      await withService(service, 'rollout_owner', async (tx) => {
        for (const [id, project, purpose] of [
          ['explicit_identity', null, 'identity'],
          ['explicit_creation', null, 'project_creation'],
          ['explicit_project', 'rollout_project', 'project_connection'],
        ] as const)
          await stateInsert(tx, id, project, purpose);
        for (const visibility of ['PUBLIC', 'PRIVATE']) {
          const sql = candidateSql
            .replace('permissions, expires_at', 'permissions, expires_at, visibility')
            .replace('$18::jsonb, $19)', '$18::jsonb, $19, $20)');
          // Distinct states preserve the existing installation/repository uniqueness contract.
          await stateInsert(tx, `new_${visibility}`, null, 'project_creation');
          await tx.query(sql, [
            ...candidateValues(`new_${visibility}`, `new_${visibility}`, null),
            visibility,
          ]);
        }
      });
      expect(
        (
          await owner.query(
            "SELECT purpose FROM github_connection_states WHERE id='explicit_creation'",
          )
        ).rows,
      ).toEqual([{ purpose: 'project_creation' }]);
      expect(
        (
          await owner.query(
            "SELECT visibility FROM github_repository_candidates WHERE id LIKE 'new_%' ORDER BY visibility",
          )
        ).rows,
      ).toEqual([{ visibility: 'PRIVATE' }, { visibility: 'PUBLIC' }]);
    });

    it.each([
      ['bad_project_identity', 'rollout_project', 'identity'],
      ['bad_project_creation', 'rollout_project', 'project_creation'],
      ['missing_project', null, 'project_connection'],
      ['unknown_purpose', null, 'unknown'],
      ['blank_purpose', null, ''],
    ])('rejects malformed explicit intent %s', async (id, project, purpose) => {
      await expect(
        withService(service, 'rollout_owner', (tx) => stateInsert(tx, id!, project, purpose)),
      ).rejects.toMatchObject({ code: '23514' });
      expect(
        (await owner.query('SELECT id FROM github_connection_states WHERE id=$1', [id])).rows,
      ).toEqual([]);
    });

    it('keeps explicit NULL/invalid visibility rejected and rolls back the legacy callback transaction', async () => {
      await withService(service, 'rollout_owner', (tx) =>
        tx.query(stateSql, stateValues('rollback_project', 'rollout_project')),
      );
      for (const visibility of [null, 'INTERNAL']) {
        await expect(
          withService(service, 'rollout_owner', async (tx) => {
            await tx.query('UPDATE github_connection_states SET consumed_at=$1 WHERE id=$2', [
              at,
              'rollback_project',
            ]);
            await tx.query(`INSERT INTO source_control_identities
          (id,user_id,provider,provider_user_id,provider_node_id,login,created_at,refreshed_at)
          VALUES ('rollback_identity','rollout_owner','github','7','U_7','fixture',1,1)`);
            const sql = candidateSql
              .replace('permissions, expires_at', 'permissions, expires_at, visibility')
              .replace('$18::jsonb, $19)', '$18::jsonb, $19, $20)');
            await tx.query(sql, [
              ...candidateValues('rollback_candidate', 'rollback_project'),
              visibility,
            ]);
          }),
        ).rejects.toMatchObject({ code: visibility === null ? '23502' : '23514' });
        expect(
          (
            await owner.query(
              "SELECT consumed_at FROM github_connection_states WHERE id='rollback_project'",
            )
          ).rows,
        ).toEqual([{ consumed_at: null }]);
        expect(
          (
            await owner.query(
              "SELECT id FROM source_control_identities WHERE id='rollback_identity'",
            )
          ).rows,
        ).toEqual([]);
        expect(
          (
            await owner.query(
              "SELECT id FROM github_repository_candidates WHERE id='rollback_candidate'",
            )
          ).rows,
        ).toEqual([]);
      }
    });

    it('does not widen table privileges, actor reads/writes, or trigger function authority', async () => {
      expect((await owner.query(privilegesSql)).rows).toEqual(beforePrivileges);
      for (const actorId of ['rollout_owner', 'rollout_other', null]) {
        await expect(
          withActor(actor, actorId, (tx) => tx.query('SELECT * FROM github_connection_states')),
        ).rejects.toMatchObject({ code: '42501' });
        await expect(
          withActor(actor, actorId, (tx) => tx.query('SELECT * FROM github_repository_candidates')),
        ).rejects.toMatchObject({ code: '42501' });
        await expect(
          withActor(actor, actorId, (tx) => tx.query(stateSql, stateValues('denied_start', null))),
        ).rejects.toMatchObject({ code: '42501' });
        await expect(
          withActor(actor, actorId, (tx) =>
            tx.query(candidateSql, candidateValues('denied_candidate', 'old_project')),
          ),
        ).rejects.toMatchObject({ code: '42501' });
      }
      expect(
        (
          await owner.query(
            `SELECT prosecdef FROM pg_proc WHERE oid='public.fill_legacy_github_connection_purpose()'::regprocedure`,
          )
        ).rows,
      ).toEqual([{ prosecdef: false }]);
      expect(
        (
          await owner.query(
            `SELECT has_function_privilege('app_user','public.fill_legacy_github_connection_purpose()','EXECUTE') AS actor_execute`,
          )
        ).rows,
      ).toEqual([{ actor_execute: false }]);
    });
  },
);
