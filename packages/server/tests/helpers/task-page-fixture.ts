import { hashTaskRevision, TASK_STATUSES, type TaskRevisionFields } from '@multiplayer/domain';
import { MultiplayerApp } from '../../src/app.js';
import type { Task } from '../../src/models.js';
import { createTestApp, ownerTestPool } from './test-app.js';

export const taskPageFields: TaskRevisionFields = {
  title: 'Pagination fixture',
  goal: 'Browse a bounded saved task list.',
  body: 'Local pagination fixture only.',
  acceptanceCriteria: ['The exact saved task is shown.'],
  repositoryId: null,
  baseSha: null,
  allowedPaths: ['docs/**'],
  prohibitedPaths: [],
  requiredCommands: [],
  networkPolicy: 'none',
  secretScope: [],
  maxExecutionPermissions: [],
  expectedArtifactType: 'draft_pull_request',
};

/** Local synthetic task data, never a provider review or execution result. */
export async function taskPageFixture() {
  const app = await createTestApp();
  await app.createSeedUser({
    id: 'qa22_owner',
    email: 'qa22-owner@local.test',
    username: 'qa22owner',
    displayName: 'Pagination Owner',
    password: 'password123',
  });
  const project = await app.createSeedProject('qa22_owner', {
    name: 'Pagination fixture',
    slug: 'pagination-fixture',
    tagline: '1,000 local tasks',
    descriptionMarkdown: 'Disposable local pagination evidence.',
    visibility: 'PUBLIC',
    kind: 'OPEN_SOURCE',
  });
  const rows: Task[] = await Promise.all(
    Array.from({ length: 1000 }, async (_, i) => {
      const id = `tsk_qa22_${String(i).padStart(4, '0')}`;
      const title =
        i === 0
          ? 'Literal 100%_ coverage'
          : `${i % 3 === 0 ? 'Needle' : 'Other'} task ${String(i).padStart(4, '0')}`;
      const fields = { ...taskPageFields, title };
      return {
        id,
        projectId: project.id,
        title,
        status: TASK_STATUSES[i % TASK_STATUSES.length]!,
        revision: 1,
        revisionId: `rev_qa22_${i}`,
        revisionHash: await hashTaskRevision(fields),
        fields,
        claim:
          i % 13 === 0
            ? {
                userId: 'qa22_owner',
                claimedAt: 1700000000000,
                previousStatus: 'READY' as const,
                note: 'Local fixture claim',
              }
            : null,
        modelRequirement:
          i % 11 === 0
            ? {
                allowed: [
                  { provider: 'local-fixture', model: 'fixture-model', minEffort: 'low' as const },
                ],
                note: 'Synthetic saved requirement',
              }
            : null,
        createdAt: 1700000000000 + Math.floor(i / 7),
      };
    }),
  );
  if (app instanceof MultiplayerApp) {
    // Deliberately insert in reverse order to catch accidental storage-order pagination.
    app.db.tasks.push(...[...rows].reverse());
    app.db.taskPublicationEntries.push(
      ...rows.map((task, i) => ({
        taskId: task.id,
        projectId: project.id,
        state: i % 10 === 0 ? ('DRAFT' as const) : ('LEGACY_UNREVIEWED' as const),
        publicationId: null,
      })),
    );
  } else {
    const owner = ownerTestPool()!;
    await owner.query(
      `INSERT INTO tasks(id,project_id,title,status,revision,revision_id,revision_hash,fields,claim,model_requirement,created_at)
      SELECT x.id,$2,x.title,x.status,x.revision,x."revisionId",x."revisionHash",x.fields,x.claim,x."modelRequirement",x."createdAt"
      FROM jsonb_to_recordset($1::jsonb) AS x(id text,title text,status text,revision int,"revisionId" text,"revisionHash" text,fields jsonb,claim jsonb,"modelRequirement" jsonb,"createdAt" bigint)
      ORDER BY x.id DESC`,
      [JSON.stringify(rows), project.id],
    );
    await owner.query(
      'INSERT INTO task_revisions(id,task_id,revision,revision_hash,fields,created_at) SELECT revision_id,id,revision,revision_hash,fields,created_at FROM tasks WHERE project_id=$1',
      [project.id],
    );
    await owner.query(
      "UPDATE task_publication_entries SET state='LEGACY_UNREVIEWED' WHERE project_id=$1 AND right(task_id,4)::int % 10 <> 0",
      [project.id],
    );
    // Bulk fixtures need current cardinality statistics before exercising the real scoped queries.
    // Otherwise the first pages depend on when PostgreSQL's automatic analysis happens to run.
    await owner.query('ANALYZE tasks, task_publication_entries');
  }
  return { app, project, rows };
}
