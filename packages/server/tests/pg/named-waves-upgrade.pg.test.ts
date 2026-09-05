import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { appDatabaseUrl, createPool, createServicePool, migrate, migrationsDir } from '@multiplayer/db';
import { describe, expect, it } from 'vitest';
import { PgApp } from '../../src/pg/app.js';
import { hashTaskPublicationSnapshot } from '../../src/task-publication-review.js';
import { requiredDatabaseUrl } from '../helpers/test-app.js';
import { insertUser, PG_ENABLED, projectInput } from './harness.js';

describe.skipIf(!PG_ENABLED)('ordinary named-wave populated upgrade', () => {
  it('adds empty drafts while retaining legacy and version1 content/hash after migration and repeat', async () => {
    const url = new URL(requiredDatabaseUrl());
    const name = `tanduna_wave_upgrade_${process.pid}_${Date.now()}`;
    url.pathname = '/postgres';
    const admin = createPool(url.toString()); await admin.query(`CREATE DATABASE "${name}"`);
    url.pathname = `/${name}`;
    const owner = createPool(url.toString()); const pool = createPool(appDatabaseUrl(url.toString())); const servicePool = createServicePool(url.toString());
    try {
      await owner.query('CREATE TABLE _migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
      for (const file of (await readdir(migrationsDir())).filter((file) => file.endsWith('.sql') && file < '0038').sort()) {
        await owner.query(await readFile(path.join(migrationsDir(), file), 'utf8'));
        await owner.query('INSERT INTO _migrations(id) VALUES ($1)', [file]);
      }
      await insertUser(owner, { id: 'owner', email: 'owner@local.test', username: 'owner' });
      const app = new PgApp({ pool, servicePool });
      const project = await app.createProject('owner', projectInput('old-wave-content'));
      const fields = { title: 'Preserved task', goal: 'Preserve old instructions', body: 'Exact content', acceptanceCriteria: ['Unchanged'], repositoryId: null, baseSha: null, allowedPaths: [], prohibitedPaths: [], requiredCommands: [], networkPolicy: 'none' as const, secretScope: [], maxExecutionPermissions: [], expectedArtifactType: null };
      const legacy = await app.createTask('owner', project.id, fields);
      await owner.query("UPDATE task_publication_entries SET state = 'LEGACY_UNREVIEWED' WHERE task_id = $1", [legacy.id]);
      const task = await app.createTask('owner', project.id, { ...fields, title: 'Old V1 plan' });
      const poll = await app.createProposal('owner', project.id, 'Old publication', 'Exact option context');
      const publication = await app.submitTaskPublication('owner', project.id, { proposalId: poll.id, optionKey: 'yes', taskIds: [task.id] });
      expect(publication.request.snapshot.schemaVersion).toBe(1);
      const beforeTasks = (await owner.query('SELECT * FROM tasks ORDER BY id')).rows;
      const beforePublications = (await owner.query('SELECT * FROM task_publications ORDER BY id')).rows;
      await migrate(owner); await migrate(owner);
      expect((await owner.query('SELECT * FROM task_publication_drafts')).rows).toEqual([]);
      expect((await owner.query('SELECT * FROM tasks ORDER BY id')).rows).toEqual(beforeTasks);
      expect((await owner.query('SELECT * FROM task_publications ORDER BY id')).rows).toEqual(beforePublications);
      expect((await app.getScopedTaskView(project.slug, legacy.id, null)).task.publication).toMatchObject({ state: 'LEGACY_UNREVIEWED', wave: null });
      expect((await app.getScopedTaskView(project.slug, task.id, 'owner')).task.publication?.wave).toBeNull();
      expect(await hashTaskPublicationSnapshot(publication.request.snapshot)).toBe(publication.request.snapshotHash);
      expect((await app.getTaskPublication(project.slug, publication.id, 'owner')).request).toEqual(publication.request);
    } finally {
      await pool.end(); await servicePool.end(); await owner.end();
      await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`); await admin.end();
    }
  });
});
