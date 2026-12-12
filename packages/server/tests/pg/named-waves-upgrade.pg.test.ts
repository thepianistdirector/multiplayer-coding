import { PlanHistoryFixture } from '../helpers/history/app.js';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { appDatabaseUrl, createPool, createServicePool, migrate, migrationsDir } from '@multiplayer/db';
import { describe, expect, it } from 'vitest';

import { mapProposalOption } from '../helpers/history/polls.js';
import { createTaskPublicationReviewRequest, hashTaskPublicationSnapshot } from '../helpers/history/review.js';
import { buildPublicationSnapshot } from '../helpers/history/submissions.js';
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
      const app = new PlanHistoryFixture({ pool, servicePool });
      const project = await app.createSeedProject('owner', projectInput('old-wave-content'));
      const fields = { title: 'Preserved task', goal: 'Preserve old instructions', body: 'Exact content', acceptanceCriteria: ['Unchanged'], repositoryId: null, baseSha: null, allowedPaths: [], prohibitedPaths: [], requiredCommands: [], networkPolicy: 'none' as const, secretScope: [], maxExecutionPermissions: [], expectedArtifactType: null };
      const legacy = await app.createTask('owner', project.id, fields);
      await owner.query("UPDATE task_publication_entries SET state = 'LEGACY_UNREVIEWED' WHERE task_id = $1", [legacy.id]);
      const task = await app.createTask('owner', project.id, { ...fields, title: 'Old V1 plan' });
      const poll = await app.createProposal('owner', project.id, 'Old publication', 'Exact option context');
      // Explicit historical V1 fixture. Current submission correctly creates V3;
      // it cannot stand in for a publication saved before named waves existed.
      const options = (await owner.query('SELECT * FROM proposal_options WHERE proposal_id=$1 ORDER BY sort_order, id', [poll.id])).rows.map(mapProposalOption);
      const snapshot = buildPublicationSnapshot(project.id, poll, options, [task], {
        proposalId: poll.id, optionKey: 'yes', taskIds: [task.id],
      }, 1);
      const request = await createTaskPublicationReviewRequest('tpr_upgrade_v1', snapshot);
      const publication = { id: 'tpub_upgrade_v1', request };
      const review = { requestId: request.requestId, snapshotHash: request.snapshotHash,
        scope: 'TEXTUAL_PREPUBLICATION_REVIEW', status: 'PENDING', reason: 'disabled' };
      await owner.query(`INSERT INTO task_publications
        (id, project_id, proposal_id, option_key, status, request, review, created_by, created_at)
        VALUES ($1,$2,$3,'yes','SUBMITTED',$4::jsonb,$5::jsonb,'owner',1)`,
      [publication.id, project.id, poll.id, JSON.stringify(request), JSON.stringify(review)]);
      await owner.query(`UPDATE task_publication_entries SET state='SUBMITTED', publication_id=$2,
        proposal_id=$3 WHERE task_id=$1`, [task.id, publication.id, poll.id]);
      expect(publication.request.snapshot.schemaVersion).toBe(1);
      const beforeTasks = (await owner.query('SELECT * FROM tasks ORDER BY id')).rows;
      const beforePublications = (await owner.query('SELECT * FROM task_publications ORDER BY id')).rows;
      const entries = 'SELECT * FROM task_publication_entries ORDER BY task_id';
      const beforeEntries = (await owner.query(entries)).rows;
      await migrate(owner); await migrate(owner);
      expect((await owner.query('SELECT * FROM task_publication_drafts')).rows).toEqual([]);
      expect(beforeTasks.every(row => !Object.hasOwn(row, 'supersession') &&
        !Object.hasOwn(row, 'planning_requirements') && !Object.hasOwn(row, 'planning_source_evidence') &&
        !Object.hasOwn(row, 'completion') && !Object.hasOwn(row, 'quest_plan_generation'))).toBe(true);
      expect((await owner.query('SELECT * FROM tasks ORDER BY id')).rows).toEqual(beforeTasks.map(row => ({
        ...row, supersession: null, planning_requirements: null, planning_source_evidence: null, completion: null, quest_plan_generation: '0',
      })));
      expect(beforePublications.every(row => !Object.hasOwn(row, 'withdrawn') && !Object.hasOwn(row, 'quest_plan_generation'))).toBe(true);
      expect((await owner.query('SELECT * FROM task_publications ORDER BY id')).rows).toEqual(beforePublications.map(row => ({
        ...row, withdrawn: null, quest_plan_generation: '0',
      })));
      expect(beforeEntries.every(row => !Object.hasOwn(row, 'quest_plan_generation'))).toBe(true);
      expect((await owner.query(entries)).rows).toEqual(beforeEntries.map(row => ({ ...row, quest_plan_generation: '0' })));
      expect((await app.getScopedTaskView(project.slug, legacy.id, null)).task.publication).toMatchObject({ state: 'LEGACY_UNREVIEWED', wave: null });
      expect((await app.getScopedTaskView(project.slug, task.id, 'owner')).task.publication?.wave).toBeNull();
      expect(await hashTaskPublicationSnapshot(publication.request.snapshot)).toBe(publication.request.snapshotHash);
      expect((await app.getTaskPublication(project.slug, publication.id, 'owner')).request).toEqual(publication.request);
    } finally {
      try {
        await pool.end(); await servicePool.end(); await owner.end();
        await admin.query(`DROP DATABASE "${name}"`);
      } finally {
        await admin.end();
      }
    }
  });
});
