import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { appDatabaseUrl, createPool, createServicePool, migrate, migrationsDir } from '@multiplayer/db';
import { describe, expect, it } from 'vitest';
import { PgApp } from '../../src/pg/app.js';
import { seedApp } from '../../src/seed.js';
import { ensureTestDatabase, requiredDatabaseUrl } from '../helpers/test-app.js';

// Upgrade an existing v0034 connection; no remote provider or production database.
describe.skipIf(process.env.TEST_PG !== '1')('repository-first migration upgrade', () => {
  it('backfills prior identity/connection rows and preserves candidates and projects', async () => {
    const url = new URL(requiredDatabaseUrl());
    url.pathname += '_upgrade';
    await ensureTestDatabase(url.toString());
    const owner = createPool(url.toString(), { max: 2 });
    const appPool = createPool(appDatabaseUrl(url.toString()), { max: 2 });
    const servicePool = createServicePool(url.toString(), { max: 2 });
    try {
      // This database is dedicated to this test; never use it for an application runtime.
      await owner.query('DROP SCHEMA public CASCADE');
      await owner.query('CREATE SCHEMA public');
      await owner.query('CREATE TABLE _migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
      for (const name of (await readdir(migrationsDir())).filter((name) => name.endsWith('.sql') && name < '0043').sort()) {
        await owner.query(await readFile(path.join(migrationsDir(), name), 'utf8'));
        await owner.query('INSERT INTO _migrations(id) VALUES ($1)', [name]);
      }
      const app = new PgApp({ pool: appPool, servicePool });
      await seedApp(app);
      const project = await app.getProjectBySlug('neon-colony', 'usr_bob');
      await owner.query(`INSERT INTO github_connection_states
        (id,state_hash,user_id,project_id,created_at,expires_at,consumed_at)
        VALUES ('old_identity','identity_state','usr_alice',NULL,1,9999999999999,NULL),
        ('old_connection','connection_state','usr_bob',$1,1,9999999999999,1)`, [project.id]);
      await owner.query(`INSERT INTO github_repository_candidates
        (id,connection_id,user_id,project_id,installation_id,installation_account_id,
         installation_account_node_id,installation_account_login,repository_id,repository_node_id,
         name,full_name,owner_id,owner_node_id,owner_login,html_url,default_branch,permissions,expires_at)
        VALUES ('old_candidate','old_connection','usr_bob',$1,99,7,'U_7','octo',42,'R_42',
          'repo','octo/repo',7,'U_7','octo','https://github.com/octo/repo','main',NULL,9999999999999)`, [project.id]);
      const before = await owner.query('SELECT count(*)::int AS count FROM projects');
      await migrate(owner);
      await migrate(owner);
      expect((await owner.query('SELECT id,purpose FROM github_connection_states ORDER BY id')).rows).toEqual([
        { id: 'old_connection', purpose: 'project_connection' }, { id: 'old_identity', purpose: 'identity' },
      ]);
      expect((await owner.query('SELECT id,visibility,created_project_id,creation_input FROM github_repository_candidates')).rows).toEqual([
        { id: 'old_candidate', visibility: 'PUBLIC', created_project_id: null, creation_input: null },
      ]);
      expect((await owner.query('SELECT count(*)::int AS count FROM projects')).rows).toEqual(before.rows);
      expect((await owner.query(`SELECT has_table_privilege('app_service','public.projects','SELECT') AS project_select,
        has_table_privilege('app_service','public.users','SELECT') AS user_select,
        has_function_privilege('app_user', 'public.save_repository_connection_guarded(text,text,text,text,bigint,text,text,text,text,text,text,text,text,text,text,text,text,text,text,bigint,bigint)', 'EXECUTE') AS user_repository_write`)).rows).toEqual([
        { project_select: false, user_select: false, user_repository_write: false },
      ]);
    } finally {
      await appPool.end(); await servicePool.end(); await owner.end();
    }
  });
});
