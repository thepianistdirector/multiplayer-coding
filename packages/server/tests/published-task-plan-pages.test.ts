import { describe, expect, it } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { MultiplayerApp } from '../src/app.js';
import { PgApp } from '../src/pg/app.js';
import {
  createTaskPublicationReviewRequest,
  type TaskPublicationReviewAdapter,
} from '../src/task-publication-review.js';
import { buildPublicationSnapshot } from '../src/task-publications.js';
import { mapProposalOption } from '../src/pg/governance.js';
import type { TaskPublication } from '../src/task-publication-types.js';
import { preparePublicationReadFixture } from './helpers/publication-read-fixture.js';
import { createTestApp, ownerTestPool, type TestApp } from './helpers/test-app.js';
import {
  listPublishedTaskPlanHeaders as pgHeaders,
  getPublishedTaskPlanTaskPage as pgPage,
} from '../src/pg/task-publication-plans.js';
import type { Pool, PoolClient } from '../src/pg/client.js';

const fields: TaskRevisionFields = {
  title: 'Frozen task',
  goal: 'Read the approved task',
  body: 'Exact frozen instructions.\n'.repeat(40),
  acceptanceCriteria: ['Preserve the original task bytes'],
  repositoryId: null,
  baseSha: null,
  allowedPaths: ['docs/plan.md'],
  prohibitedPaths: [],
  requiredCommands: [],
  networkPolicy: 'none',
  secretScope: [],
  maxExecutionPermissions: [],
  expectedArtifactType: 'reviewed_document',
};
const reviewer: TaskPublicationReviewAdapter = {
  mode: 'responses',
  async review(request) {
    return {
      requestId: request.requestId,
      snapshotHash: request.snapshotHash,
      scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
      status: 'PASSED',
      startedAt: 1,
      summary: 'Synthetic read fixture',
      limitations: ['No actual provider or model'],
      findings: [],
      evidence: {
        kind: 'provider',
        responseId: 'synthetic',
        requestedModel: 'synthetic',
        model: 'synthetic',
        providerCreatedAtSeconds: 1,
        receivedAt: 2,
        usage: null,
      },
    };
  },
};
async function fixture(visibility: 'PUBLIC' | 'PRIVATE' = 'PUBLIC') {
  const app = await createTestApp();
  app.adapters.taskPublicationReview = reviewer;
  for (const id of ['owner', 'member', 'other'])
    await app.createSeedUser({
      id,
      username: `plan_${id}`,
      email: `${id}@pages.local.test`,
      displayName: id,
      password: 'local-password',
    });
  const project = await app.createSeedProject('owner', {
    slug: 'frozen-page',
    name: 'Frozen page',
    tagline: 'Local fixture',
    descriptionMarkdown: 'Synthetic',
    visibility,
    kind: visibility === 'PRIVATE' ? 'PRIVATE_COMMERCIAL' : 'OPEN_SOURCE',
  });
  if (visibility === 'PUBLIC') await app.joinCommunity('member', project.id);
  else if (app instanceof MultiplayerApp)
    app.db.projectMembers.push({
      projectId: project.id,
      userId: 'member',
      role: 'BUILDER',
      sponsored: false,
      createdAt: 1,
    });
  else
    await ownerTestPool()!.query(
      "INSERT INTO project_members(project_id,user_id,role,sponsored,created_at) VALUES($1,'member','BUILDER',false,1)",
      [project.id],
    );
  if (!(app instanceof MultiplayerApp)) {
    // Keep native eligibility guards, but give the planner accurate statistics for
    // this reset fixture's empty manifest table instead of compiling its estimated
    // RLS subplans with LLVM JIT once per task during bulk preparation.
    await ownerTestPool()!.query('ANALYZE manifests');
  }
  return { app, project };
}
async function plan(
  app: TestApp,
  project: { id: string; slug: string },
  count: number,
  state: 'pending' | 'reviewed' | 'published' | 'rejected' = 'published',
  version: 1 | 2 | 3 = 3,
) {
  const tasks = [];
  for (let index = 0; index < count; index++)
    tasks.push(await app.createTask('owner', project.id, { ...fields, title: `Frozen ${index}` }));
  await preparePublicationReadFixture(app, project, tasks);
  const proposal = await app.createProposal(
    'owner',
    project.id,
    'Frozen plan',
    'Local approved intent',
  );
  const ordered = [...tasks].reverse();
  const waves = [];
  for (let index = 0; index < count; index += 50)
    waves.push({
      name: `Wave ${index / 50 + 1}`,
      taskIds: ordered.slice(index, index + 50).map((task) => task.id),
    });
  const draft = await app.saveTaskPublicationDraft('owner', project.id, {
    proposalId: proposal.id,
    expectedRevision: null,
    plan: {
      optionKey: 'yes',
      waves,
      unassignedTaskIds: [],
      dependencies: ordered
        .slice(1)
        .map((task, index) => ({ taskId: task.id, dependsOnTaskIds: [ordered[index]!.id] })),
    },
  });
  if (version !== 3) {
    // Explicit historical INSERT fixture, as in the populated wave upgrade test.
    // Current submission is V3; never rewrite an existing immutable request or disable its trigger.
    const options =
      app instanceof MultiplayerApp
        ? app.db.proposalOptions.filter((option) => option.proposalId === proposal.id)
        : (
            await ownerTestPool()!.query(
              'SELECT * FROM proposal_options WHERE proposal_id=$1 ORDER BY sort_order,id',
              [proposal.id],
            )
          ).rows.map(mapProposalOption);
    const snapshot = buildPublicationSnapshot(
      project.id,
      proposal,
      options,
      tasks,
      {
        proposalId: proposal.id,
        optionKey: 'yes',
        taskIds: ordered.map((task) => task.id),
        waves: draft.plan.waves,
        dependencies: draft.plan.dependencies,
      },
      version,
    );
    const request = await createTaskPublicationReviewRequest(`historical_${proposal.id}`, snapshot);
    const publication: TaskPublication = {
      id: `historical_${proposal.id}`,
      projectId: project.id,
      proposalId: proposal.id,
      optionKey: 'yes',
      status: 'PUBLISHED',
      request,
      review: await reviewer.review(request),
      reviewAttempt: null,
      createdBy: 'owner',
      createdAt: 1,
      publishedAt: 2,
    };
    if (app instanceof MultiplayerApp) {
      app.db.taskPublications.push(publication);
      for (const entry of app.db.taskPublicationEntries)
        if (tasks.some((task) => task.id === entry.taskId))
          Object.assign(entry, { state: 'PUBLISHED', publicationId: publication.id });
    } else {
      await ownerTestPool()!.query(
        `INSERT INTO task_publications(id,project_id,proposal_id,option_key,status,request,review,created_by,created_at,published_at) VALUES($1,$2,$3,'yes','PUBLISHED',$4::jsonb,$5::jsonb,'owner',1,2)`,
        [
          publication.id,
          project.id,
          proposal.id,
          JSON.stringify(request),
          JSON.stringify(publication.review),
        ],
      );
      await ownerTestPool()!.query(
        "UPDATE task_publication_entries SET state='PUBLISHED',publication_id=$2,proposal_id=$3 WHERE task_id=ANY($1::text[])",
        [tasks.map((task) => task.id), publication.id, proposal.id],
      );
    }
    return app.getTaskPublication(project.slug, publication.id, 'owner');
  }
  const submitted = await app.submitTaskPublicationDraft('owner', project.id, {
    proposalId: proposal.id,
    expectedDraftRevision: draft.revision,
  });
  if (state !== 'pending') await app.reviewTaskPublication('owner', submitted.id);
  if (state === 'published' || state === 'rejected') {
    await app.openVote('owner', proposal.id);
    await app.decideProposal('owner', proposal.id, state === 'published', 'yes');
  }
  return app.getTaskPublication(project.slug, submitted.id, 'owner');
}
async function replacePublication(app: TestApp, publication: TaskPublication) {
  if (app instanceof MultiplayerApp)
    Object.assign(
      app.db.taskPublications.find((row) => row.id === publication.id)!,
      publication,
    );
  else
    await ownerTestPool()!.query(
      'UPDATE task_publications SET request=$2::jsonb, review=$3::jsonb, published_at=$4 WHERE id=$1',
      [
        publication.id,
        JSON.stringify(publication.request),
        JSON.stringify(publication.review),
        publication.publishedAt,
      ],
    );
}

describe('bounded frozen published-plan reads', () => {
  it.each([200, 1000])(
    'traverses %i tasks in exact frozen reverse order with bounded detached items',
    async (count) => {
      const { app, project } = await fixture();
      const publication = await plan(app, project, count);
      const before = JSON.stringify(
        await app.getTaskPublication(project.slug, publication.id, null),
      );
      const header = await app.listPublishedTaskPlanHeaders(project.slug, null, { limit: 1 });
      expect(header.plans).toHaveLength(1);
      expect(header.plans[0]?.taskCount).toBe(count);
      expect(Object.keys(header.plans[0]!).sort()).toEqual(
        [
          'id',
          'optionKey',
          'projectId',
          'proposalId',
          'publishedAt',
          'schemaVersion',
          'taskCount',
          'title',
          'waves',
        ].sort(),
      );
      expect(header.plans[0]).not.toHaveProperty('request');
      expect(header.plans[0]).not.toHaveProperty('tasks');
      const actual = [];
      let cursor: string | undefined;
      let pages = 0;
      do {
        const page = await app.getPublishedTaskPlanTaskPage(project.slug, publication.id, null, {
          ...(cursor ? { cursor } : {}),
        });
        expect(page.page.size).toBe(50);
        expect(page.tasks).toHaveLength(50);
        expect(page.page.reset).toBe(false);
        expect(page.tasks.map((row) => row.position)).toEqual(
          Array.from({ length: 50 }, (_, i) => pages * 50 + i + 1),
        );
        expect(page.plan).toEqual(header.plans[0]);
        actual.push(...page.tasks.map((row) => row.task));
        cursor = page.page.nextCursor ?? undefined;
        pages++;
        expect(pages).toBeLessThanOrEqual(count / 50);
      } while (cursor);
      expect(pages).toBe(count / 50);
      expect(actual).toEqual(publication.request.snapshot.tasks);
      expect(new Set(actual.map((task) => task.taskId)).size).toBe(count);
      const capped = await app.getPublishedTaskPlanTaskPage(
        project.slug,
        publication.id,
        'member',
        { pageSize: 10000 },
      );
      expect(capped.tasks).toHaveLength(100);
      expect(capped.page.size).toBe(100);
      const detached = await app.getPublishedTaskPlanTaskPage(project.slug, publication.id, null, {
        pageSize: 1,
      });
      (detached.tasks[0]!.task.fields as { title: string }).title = 'Caller mutation';
      detached.plan.waves[0]!.name = 'Caller mutation';
      expect(JSON.stringify(await app.getTaskPublication(project.slug, publication.id, null))).toBe(
        before,
      );
      expect((await app.listPublishedTaskPlans(project.slug, null)).plans[0]).toEqual(
        JSON.parse(before),
      );
    },
    180000,
  );

  it('binds forward cursors to project/publication/size and resets malformed, extra-key or terminal cursors', async () => {
    const { app, project } = await fixture();
    const first = await plan(app, project, 3);
    const second = await plan(app, project, 2);
    const page = await app.getPublishedTaskPlanTaskPage(project.slug, first.id, null, {
      pageSize: 1,
    });
    const raw = page.page.nextCursor!;
    const decoded = JSON.parse(Buffer.from(raw, 'base64url').toString());
    for (const cursor of [
      'broken',
      Buffer.from(JSON.stringify({ ...decoded, projectId: 'foreign' })).toString('base64url'),
      Buffer.from(JSON.stringify({ ...decoded, direction: 'before' })).toString('base64url'),
      Buffer.from(JSON.stringify({ ...decoded, position: 3 })).toString('base64url'),
      Buffer.from(JSON.stringify({ ...decoded, position: 1.5 })).toString('base64url'),
    ]) {
      const reset = await app.getPublishedTaskPlanTaskPage(project.slug, first.id, null, {
        pageSize: 1,
        cursor,
      });
      expect(reset.page.reset).toBe(true);
      expect(reset.tasks).toEqual(page.tasks);
    }
    expect(
      (
        await app.getPublishedTaskPlanTaskPage(project.slug, first.id, null, {
          pageSize: 2,
          cursor: raw,
        })
      ).page.reset,
    ).toBe(true);
    const foreign = await app.getPublishedTaskPlanTaskPage(project.slug, second.id, null, {
      pageSize: 1,
      cursor: raw,
    });
    expect(foreign.page.reset).toBe(true);
    expect(foreign.tasks[0]?.task).toEqual(second.request.snapshot.tasks[0]);
    const next = await app.getPublishedTaskPlanTaskPage(project.slug, first.id, null, {
      pageSize: 1,
      cursor: raw,
    });
    expect(next.tasks[0]?.position).toBe(2);
    expect(next.tasks[0]?.task).toEqual(first.request.snapshot.tasks[1]);
    for (const publication of [first, second]) {
      publication.publishedAt = 1000;
      await replacePublication(app, publication);
    }
    const headers = await app.listPublishedTaskPlanHeaders(project.slug, null, { limit: 1 });
    const more = await app.listPublishedTaskPlanHeaders(project.slug, null, {
      limit: 1,
      cursor: headers.nextCursor!,
    });
    expect([...headers.plans, ...more.plans].map((row) => row.id)).toEqual(
      [first.id, second.id].sort((a, b) => Buffer.compare(Buffer.from(b), Buffer.from(a))),
    );
    expect(more.nextCursor).toBeNull();
    expect(
      (await app.listPublishedTaskPlanHeaders(project.slug, null, { limit: 1, cursor: 'bad' }))
        .reset,
    ).toBe(true);
  });

  it('preserves exact V1/V2/V3 items and never admits other publication or review states', async () => {
    const { app, project } = await fixture();
    const valid = [];
    for (const version of [1, 2, 3] as const) {
      const publication = await plan(app, project, 2, 'published', version);
      const before = JSON.stringify(
        (await app.getTaskPublication(project.slug, publication.id, null)).request,
      );
      const page = await app.getPublishedTaskPlanTaskPage(project.slug, publication.id, null);
      expect(page.plan.schemaVersion).toBe(version);
      expect(page.tasks.map((row) => row.task)).toEqual(publication.request.snapshot.tasks);
      if (version === 1) {
        expect(page.plan.waves).toEqual([]);
        expect(page.tasks[0]?.task).not.toHaveProperty('waveId');
      }
      expect(
        JSON.stringify((await app.getTaskPublication(project.slug, publication.id, null)).request),
      ).toBe(before);
      valid.push(publication.id);
    }
    for (const state of ['pending', 'reviewed', 'rejected'] as const) {
      const hidden = await plan(app, project, 1, state);
      await expect(
        app.getPublishedTaskPlanTaskPage(project.slug, hidden.id, 'owner'),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
    const fake = await plan(app, project, 1);
    if (fake.review.status !== 'PASSED') throw Error('Expected synthetic pass');
    fake.review = { ...fake.review, evidence: { ...fake.review.evidence, kind: 'fixture' } };
    await replacePublication(app, fake);
    await expect(
      app.getPublishedTaskPlanTaskPage(project.slug, fake.id, 'owner'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(
      (await app.listPublishedTaskPlanHeaders(project.slug, null)).plans
        .map((row) => row.id)
        .sort(),
    ).toEqual(valid.sort());
  }, 30000);

  it('applies private scope before headers, task items and foreign-publication lookup', async () => {
    const { app, project } = await fixture('PRIVATE');
    const publication = await plan(app, project, 2);
    for (const actor of ['owner', 'member']) {
      expect((await app.listPublishedTaskPlanHeaders(project.slug, actor)).plans).toHaveLength(1);
      expect(
        (await app.getPublishedTaskPlanTaskPage(project.slug, publication.id, actor)).tasks,
      ).toHaveLength(2);
    }
    for (const actor of ['other', null]) {
      await expect(app.listPublishedTaskPlanHeaders(project.slug, actor)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(
        app.getPublishedTaskPlanTaskPage(project.slug, publication.id, actor),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
    const other = await app.createSeedProject('owner', {
      slug: 'public-other',
      name: 'Other',
      tagline: 'Other',
      descriptionMarkdown: 'Other',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    await expect(
      app.getPublishedTaskPlanTaskPage(other.slug, publication.id, 'owner'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it.runIf(process.env.TEST_PG === '1')(
    'projects bounded SQL rows without transferring complete request/review documents',
    async () => {
      const { app, project } = await fixture();
      const publication = await plan(app, project, 3);
      if (!(app instanceof PgApp)) throw Error('PG required');
      const queries: { sql: string; rows: Record<string, unknown>[] }[] = [];
      const pool = new Proxy(app.pool, {
        get(target, key) {
          if (key !== 'connect') {
            const value = Reflect.get(target, key);
            return typeof value === 'function' ? value.bind(target) : value;
          }
          return async () => {
            const client = await target.connect();
            return new Proxy(client, {
              get(connection, property) {
                if (property !== 'query') {
                  const value = Reflect.get(connection, property);
                  return typeof value === 'function' ? value.bind(connection) : value;
                }
                return async (...args: unknown[]) => {
                  const result = await Reflect.apply(connection.query, connection, args);
                  if (typeof args[0] === 'string' && args[0].includes('FROM task_publications p'))
                    queries.push({ sql: args[0], rows: result.rows });
                  return result;
                };
              },
            }) as PoolClient;
          };
        },
      }) as Pool;
      const ctx = { pool, servicePool: app.servicePool, adapters: app.adapters };
      await pgHeaders(ctx, project.slug, null, { limit: 1 });
      const page = await pgPage(ctx, project.slug, publication.id, null, { pageSize: 1 });
      expect(page.tasks).toHaveLength(1);
      expect(queries).toHaveLength(3);
      for (const query of queries) {
        for (const row of query.rows) {
          expect(row).not.toHaveProperty('request');
          expect(row).not.toHaveProperty('review');
        }
        expect(query.sql).not.toMatch(/SELECT\s+(?:p\.)?\*/);
      }
      const items = queries.find((query) => query.sql.includes('WITH ORDINALITY'))!;
      expect(items.rows).toHaveLength(2);
      expect(Object.keys(items.rows[0]!).sort()).toEqual(['position', 'task']);
      expect(items.sql).toMatch(/ORDER BY d.ordinality LIMIT \$4/);
    },
  );
});
