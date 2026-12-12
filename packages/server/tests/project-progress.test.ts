import { createHistoryApp, type PlanHistoryFixture } from './helpers/history/app.js';
import { PgApp } from '../src/pg/app.js';
import { withActor } from '../src/pg/client.js';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import pg from 'pg';
import { type TaskRevisionFields, type TaskStatus } from '@multiplayer/domain';
import type { Project, Task } from '../src/models.js';
import type { TaskPublication } from '../src/task-publication-types.js';
import {
  createTaskPublicationReviewRequest,
  type TaskPublicationReviewAdapter,
  type TaskPublicationSnapshot,
} from './helpers/history/review.js';
import { preparePublicationReadFixture } from './helpers/publication-read-fixture.js';
import { ownerTestPool } from './helpers/test-app.js';

const empty = { total: 0, done: 0, active: 0, blocked: 0, cancelled: 0 };
const fields: TaskRevisionFields = {
  title: 'Progress task',
  goal: 'Synthetic fixture',
  body: 'Exact frozen instructions',
  acceptanceCriteria: ['Preserve live status separately'],
  repositoryId: null,
  baseSha: null,
  allowedPaths: ['docs/**'],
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
      summary: 'Synthetic local review',
      limitations: ['No provider request'],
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

describe('current published project progress', () => {
  let app: PlanHistoryFixture, project: Project;
  beforeEach(async () => {
    app = await createHistoryApp();
    app.adapters.taskPublicationReview = reviewer;
    for (const id of ['owner', 'member', 'other'])
      await app.createSeedUser({
        id,
        email: id + '@progress.invalid',
        username: 'progress_' + id,
        displayName: id,
        password: 'local-password',
      });
    project = await app.createSeedProject('owner', {
      slug: 'progress',
      name: 'Progress',
      tagline: 'Synthetic',
      descriptionMarkdown: '',
      visibility: 'PUBLIC',
      kind: 'OPEN_SOURCE',
    });
    await app.joinCommunity('member', project.id);
    await ownerTestPool()!.query('ANALYZE manifests');
  });
  afterAll(async () => {
    await ownerTestPool()?.end();
  });
  async function createPlan(
    statuses: TaskStatus[],
    groups: { id: string; name: string; indexes: number[] }[] = [],
    state: 'published' | 'reviewed' | 'submitted' = 'published',
    dependencies: [dependent: number, prerequisite: number][] = [],
  ) {
    const tasks: Task[] = [];
    for (let index = 0; index < statuses.length; index++)
      tasks.push(await app.createTask('owner', project.id, { ...fields, title: 'Task ' + index }));
    await preparePublicationReadFixture(app, project, tasks);
    const proposal = await app.createProposal(
      'owner',
      project.id,
      'Progress plan',
      'Synthetic planned work',
    );
    const plan = await app.submitTaskPublication('owner', project.id, {
      proposalId: proposal.id,
      optionKey: 'yes',
      taskIds: tasks.map((task) => task.id),
      dependencies: dependencies.map(([child, parent]) => ({ taskId: tasks[child]!.id, dependsOnTaskIds: [tasks[parent]!.id] })),
      waves: groups.map((group) => ({
        id: group.id,
        name: group.name,
        taskIds: group.indexes.map((index) => tasks[index]!.id),
      })),
    });
    if (state !== 'submitted') await app.reviewTaskPublication('owner', plan.id);
    if (state === 'published') {
      await app.openVote('owner', proposal.id);
      await app.decideProposal('owner', proposal.id, true, 'yes');
    }
    for (let i = 0; i < tasks.length; i++) await status(tasks[i]!.id, statuses[i]!);
    return { publication: await app.getTaskPublication(project.slug, plan.id, 'owner'), tasks };
  }
  async function status(id: string, value: TaskStatus) {
    await ownerTestPool()!.query('UPDATE tasks SET status=$2 WHERE id=$1', [id, value]);
  }
  async function changeVisibility(visibility: 'PUBLIC' | 'PRIVATE' | 'UNLISTED', draft = false) {
    await ownerTestPool()!.query('UPDATE projects SET visibility=$2,status=$3 WHERE id=$1', [
        project.id,
        visibility,
        draft ? 'DRAFT' : 'ACTIVE',
      ]);
  }
  async function rebind(taskId: string, publication: TaskPublication) {
    await ownerTestPool()!.query(
        "UPDATE task_publication_entries SET publication_id=$2,proposal_id=$3,state='PUBLISHED' WHERE task_id=$1",
        [taskId, publication.id, publication.proposalId],
      );
  }
  async function historicalCopy(source: TaskPublication) {
    const poll = await app.createProposal(
      'owner',
      project.id,
      'Historical snapshot',
      'Synthetic import fixture',
    );
    const snapshot = structuredClone(source.request.snapshot) as TaskPublicationSnapshot;
    snapshot.approval.proposalId = poll.id;
    const request = await createTaskPublicationReviewRequest(
      'historical-request-' + poll.id,
      snapshot,
    );
    const review = await reviewer.review(request);
    const copy: TaskPublication = {
      ...structuredClone(source),
      id: 'historical-' + poll.id,
      proposalId: poll.id,
      request,
      review,
      publishedAt: 1,
    };
    await ownerTestPool()!.query(
        'INSERT INTO task_publications(id,project_id,proposal_id,option_key,status,request,review,created_by,created_at,published_at) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9,$10)',
        [
          copy.id,
          copy.projectId,
          copy.proposalId,
          copy.optionKey,
          copy.status,
          JSON.stringify(copy.request),
          JSON.stringify(copy.review),
          copy.createdBy,
          copy.createdAt,
          copy.publishedAt,
        ],
      );
    return copy;
  }

  it('counts DONE execution separately from active, blocked, cancelled and unpublished planning', async () => {
    await createPlan(
      ['DONE', 'CLAIMED', 'IN_PROGRESS', 'IN_REVIEW', 'BLOCKED', 'READY', 'BACKLOG', 'CANCELLED'],
      [{ id: 'wave-main', name: 'Build', indexes: [0, 1, 2, 3, 4, 5, 6, 7] }],
    );
    await createPlan(['DONE'], [], 'reviewed');
    await createPlan(['DONE'], [], 'submitted');
    const draft = await app.createTask('owner', project.id, fields);
    await status(draft.id, 'DONE');
    for (const viewer of [null, 'owner', 'member', 'other'])
      expect(await app.getProjectProgress(project.slug, viewer)).toMatchObject({
        progress: { total: 7, done: 1, active: 3, blocked: 1, cancelled: 1 },
        waves: { total: 1, done: 0 },
      });
  });
  it('counts same-named and same-ID waves separately by publication, with unassigned tasks in totals', async () => {
    const first = await createPlan(
      ['DONE', 'DONE', 'CANCELLED', 'BLOCKED'],
      [
        { id: 'shared-wave', name: 'Build', indexes: [0, 1] },
        { id: 'retired-wave', name: 'Retired', indexes: [2] },
      ],
    );
    const second = await createPlan(
      ['DONE', 'READY', 'DONE'],
      [{ id: 'shared-wave', name: 'Build', indexes: [0, 1] }],
    );
    const result = await app.getProjectProgress(project.slug, null);
    expect(result.progress).toEqual({ total: 6, done: 4, active: 0, blocked: 1, cancelled: 1 });
    expect(result.waves).toEqual({ total: 2, done: 1 });
    const headers = await app.listPublishedTaskPlanHeaders(project.slug, null);
    const a = headers.plans.find((row) => row.id === first.publication.id)!,
      b = headers.plans.find((row) => row.id === second.publication.id)!;
    expect(a.progress).toEqual({ total: 3, done: 2, active: 0, blocked: 1, cancelled: 1 });
    expect(a.unassignedProgress).toEqual({ ...empty, total: 1, blocked: 1 });
    expect(a.waves).toEqual([
      { id: 'shared-wave', name: 'Build', progress: { ...empty, total: 2, done: 2 } },
      { id: 'retired-wave', name: 'Retired', progress: { ...empty, cancelled: 1 } },
    ]);
    expect(b.waves[0]!.progress).toEqual({ ...empty, total: 2, done: 1 });
    expect(b.unassignedProgress).toEqual({ ...empty, total: 1, done: 1 });
  });

  it('keeps ready legacy entries when there is no progress row', async () => {
    const legacy = await app.createTask('owner', project.id, { ...fields, title: 'Imported' });
    await ownerTestPool()!.query("UPDATE task_publication_entries SET state='LEGACY_UNREVIEWED' WHERE task_id=$1", [legacy.id]);
    const [card] = await app.listPublicProjectCards([project.id]);
    expect(card?.available).toBe(1);
    expect(card?.progress).toEqual(await app.getProjectProgress(project.slug, null));
  });

  it('expands each candidate plan once when counting ready quests on project cards', async () => {
    const count = 16;
    await createPlan(Array.from({ length: count }, () => 'READY'), [], 'published',
      Array.from({ length: count - 1 }, (_, i) => [i + 1, 0]));
    const calls = vi.spyOn(pg.Client.prototype, 'query');
    let captured: [string, unknown[]] | undefined;
    try {
      const cards = await app.listPublicProjectCards([project.id]);
      expect(cards[0]!.available).toBe(1);
      const queries = calls.mock.calls as unknown as [string, unknown[]][];
      captured = queries.find(([sql]) => typeof sql === 'string' && sql.includes('AS available'));
    } finally {
      calls.mockRestore();
    }
    if (!captured) throw new Error('Missing project availability query');
    const [statement, parameters] = captured;
    // Measure actual plan expansions and task reads, independent of machine speed.
    const result = await withActor((app as PgApp).pool, null, (tx) =>
      tx.query(`EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON) ${statement}`, parameters));
    type Node = { 'Function Name'?: string; 'Relation Name'?: string; 'Actual Loops': number; Plans?: Node[] };
    function nodes(node: Node): Node[] {
      return [node, ...(node.Plans ?? []).flatMap(nodes)];
    }
    const plan = nodes(result.rows[0]!['QUERY PLAN'][0].Plan);
    const expansions = plan.filter((node) => node['Function Name'] === 'jsonb_array_elements');
    expect(expansions.reduce((n, node) => n + node['Actual Loops'], 0)).toBe(1);
    expect(plan.filter((node) => node['Relation Name'] === 'tasks')).toHaveLength(1);
  });

  it('expands one published plan once across the available board count and page', async () => {
    const count = 16;
    const { tasks } = await createPlan(Array.from({ length: count }, () => 'READY'), [], 'published',
      Array.from({ length: count - 1 }, (_, i) => [i + 1, 0]));
    const calls = vi.spyOn(pg.Client.prototype, 'query');
    const query = { q: '', available: true, limit: 1, offset: 0 };
    let reads: [string, unknown[]][];
    try {
      const board = await app.searchPublicQuests(query);
      expect(board.total).toBe(1);
      expect(board.quests.map(q => q.task.id)).toEqual([tasks[0]!.id]);
      const all = await app.searchPublicQuests({ ...query, available: false });
      expect(all.total).toBe(count);
      reads = (calls.mock.calls as unknown as [string, unknown[]][]).filter(
        ([sql, args]) => typeof sql === 'string' && args?.[0] === '' && typeof args[1] === 'boolean',
      );
    } finally {
      calls.mockRestore();
    }
    // Use the real anonymous query plan. Wall-clock thresholds hide this regression on small fixtures.
    type Node = { 'Function Name'?: string; 'Actual Loops': number; Plans?: Node[] };
    function expansions(node: Node, name: string): number {
      return (node['Function Name'] === name ? node['Actual Loops'] : 0)
        + (node.Plans ?? []).reduce((n, child) => n + expansions(child, name), 0);
    }
    let scans = 0;
    let lookups = 0;
    for (const [sql, parameters] of reads) {
      const result = await withActor((app as PgApp).pool, null, tx =>
        tx.query(`EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON) ${sql}`, parameters));
      const plan = result.rows[0]!['QUERY PLAN'][0].Plan;
      scans += expansions(plan, 'jsonb_array_elements');
      lookups += expansions(plan, 'jsonb_array_elements_text');
    }
    expect(scans).toBe(2);
    // A bad cardinality estimate must not turn the dependency scan into a nested loop per result.
    expect(lookups).toBeLessThanOrEqual(count * 2);
    expect(await app.searchPublicQuests({ ...query, offset: 1 })).toEqual({ total: 1, quests: [] });
  });

  it('counts ready work on the card exactly as the anonymous quest list does', async () => {
    const { tasks } = await createPlan(['READY', 'READY', 'DONE', 'CANCELLED'], [], 'published', [[1, 0]]);
    await app.createTask('owner', project.id, { ...fields, title: 'Hidden draft' });
    const sameCount = async (expected: number) => {
      const list = await app.listProjectTaskPage(project.slug, null, { available: true });
      const cards = await app.listPublicProjectCards([project.id]);
      expect(list.page.total).toBe(expected);
      expect(cards[0]!.available).toBe(expected);
    };
    await sameCount(1);
    await app.claimTask('member', tasks[0]!.id);
    await sameCount(0);
    await app.releaseTaskClaim('member', tasks[0]!.id);
    await status(tasks[0]!.id, 'DONE');
    await sameCount(1);
    await status(tasks[0]!.id, 'CANCELLED');
    await sameCount(1);
    await app.createTask('owner', project.id, { ...fields, title: 'One step' }, { publish: true });
    await sameCount(2);
    const legacy = await app.createTask('owner', project.id, { ...fields, title: 'Imported' });
    await ownerTestPool()!.query("UPDATE task_publication_entries SET state='LEGACY_UNREVIEWED' WHERE task_id=$1", [legacy.id]);
    await sameCount(3);
  });

  it('reads public discovery cards together, equal to the anonymous per-project reads', async () => {
    await createPlan(['DONE', 'READY', 'CANCELLED'], [{ id: 'wave-a', name: 'A', indexes: [0, 1, 2] }]);
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='), (c) => c.charCodeAt(0));
    const staged = await app.createStagedProjectMedia('owner', { uploadKey: crypto.randomUUID(), bytes: png, contentType: 'image/png', altText: 'Cover', caption: '', isReference: false });
    await app.updateProjectMedia('owner', project.slug, { expected: [], images: [{ id: staged.id, altText: 'Cover', caption: '', isReference: false }] });
    const seed = (slug: string, visibility: 'PUBLIC' | 'PRIVATE' | 'UNLISTED') => app.createSeedProject('owner', {
      slug, name: slug, tagline: 'Synthetic', descriptionMarkdown: '', visibility, kind: 'OPEN_SOURCE',
    });
    const bare = await seed('progress-bare', 'PUBLIC');
    const hidden = await seed('progress-hidden', 'PRIVATE');
    const unlisted = await seed('progress-unlisted', 'UNLISTED');
    const cards = await app.listPublicProjectCards([hidden.id, project.id, unlisted.id, 'missing', bare.id, project.id]);
    expect(cards.map((card) => card.progress.project.id)).toEqual([project.id, bare.id]);
    for (const [card, slug] of [[cards[0]!, project.slug], [cards[1]!, bare.slug]] as const) {
      expect(card.progress).toEqual(await app.getProjectProgress(slug, null));
      const first = (await app.listProjectMedia(slug, null))[0] ?? null;
      expect(card.cover).toEqual(first);
    }
    expect(cards[0]!.progress.progress).toMatchObject({ total: 2, done: 1, cancelled: 1 });
    expect(cards[0]!.cover).toMatchObject({ id: staged.id, position: 0 });
    expect(cards[1]!.cover).toBeNull();
    expect(cards.map((card) => card.available)).toEqual([1, 0]);
    await changeVisibility('PUBLIC', true);
    expect((await app.listPublicProjectCards([project.id, bare.id])).map((card) => card.progress.project.id)).toEqual([bare.id]);
    await changeVisibility('PRIVATE');
    expect(await app.listPublicProjectCards([project.id])).toEqual([]);
    expect(await app.listPublicProjectCards([])).toEqual([]);
  });

  it('keeps empty and all-cancelled scopes at zero task/wave denominators', async () => {
    expect(await app.getProjectProgress(project.slug, null)).toMatchObject({
      progress: empty,
      waves: { total: 0, done: 0 },
    });
    const { publication } = await createPlan(
      ['CANCELLED'],
      [{ id: 'cancelled', name: 'Cancelled plan', indexes: [0] }],
    );
    expect(await app.getProjectProgress(project.slug, null)).toMatchObject({
      progress: { ...empty, cancelled: 1 },
      waves: { total: 0, done: 0 },
    });
    const page = await app.getPublishedTaskPlanTaskPage(project.slug, publication.id, null);
    expect(page.plan.waves[0]!.progress).toEqual({ ...empty, cancelled: 1 });
    expect(page.currentTasks[0]!.status).toBe('CANCELLED');
  });
  it('does not count duplicate historical snapshots and reports missing current binding explicitly', async () => {
    const original = await createPlan(
      ['DONE', 'READY'],
      [{ id: 'shared', name: 'Shared', indexes: [0, 1] }],
    );
    const copy = await historicalCopy(original.publication);
    expect(await app.getProjectProgress(project.slug, null)).toMatchObject({
      progress: { ...empty, total: 2, done: 1 },
      waves: { total: 1, done: 0 },
    });
    const historical = await app.getPublishedTaskPlanTaskPage(project.slug, copy.id, null);
    expect(historical.currentTasks).toEqual(
      original.tasks.map((task) => ({ taskId: task.id, status: null, editedTitle: null, movedTo: null })),
    );
    expect(historical.plan.progress).toEqual(empty);
    expect(historical.tasks.map((row) => row.task)).toEqual(copy.request.snapshot.tasks);
    await rebind(original.tasks[0]!.id, copy);
    const now = await app.getProjectProgress(project.slug, null);
    expect(now.progress).toEqual({ ...empty, total: 2, done: 1 });
    expect(now.waves).toEqual({ total: 2, done: 1 });
    const first = await app.getPublishedTaskPlanTaskPage(
      project.slug,
      original.publication.id,
      null,
    );
    expect(first.currentTasks).toEqual([
      { taskId: original.tasks[0]!.id, status: null, editedTitle: null, movedTo: null },
      { taskId: original.tasks[1]!.id, status: 'READY', editedTitle: null, movedTo: null },
    ]);
  });
  it('requires matching frozen membership even when an entry points to a published plan', async () => {
    const one = await createPlan(['DONE']),
      two = await createPlan(['READY']);
    await rebind(one.tasks[0]!.id, two.publication);
    expect((await app.getProjectProgress(project.slug, null)).progress).toEqual({
      ...empty,
      total: 1,
    });
    expect(
      (await app.getPublishedTaskPlanTaskPage(project.slug, one.publication.id, null)).currentTasks,
    ).toEqual([{ taskId: one.tasks[0]!.id, status: null, editedTitle: null, movedTo: null }]);
  });
  it('confirms exactly one immutable original published scope and keeps its public projection small', async () => {
    expect((await app.getProjectProgress(project.slug, null)).originalBaseline).toBeNull();
    await expect(app.confirmProjectProgressBaseline('owner', project.slug)).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });
    const first = await createPlan(
      ['DONE', 'READY', 'CANCELLED'],
      [{ id: 'same-wave', name: 'First', indexes: [0, 1, 2] }],
    );
    await createPlan(['DONE'], [], 'reviewed');
    const pending = await app.createTask('owner', project.id, fields);
    await status(pending.id, 'DONE');
    const confirmed = await app.confirmProjectProgressBaseline('owner', project.slug);
    expect(confirmed.created).toBe(true);
    expect(confirmed.baseline).toEqual({
      projectId: project.id,
      taskCount: 2,
      waveCount: 1,
      confirmedAt: expect.any(Number),
    });
    expect((await app.getProjectProgress(project.slug, null)).originalBaseline).toEqual(
      confirmed.baseline,
    );
    await status(first.tasks[1]!.id, 'CANCELLED');
    await createPlan(
      ['DONE', 'DONE', 'DONE'],
      [{ id: 'same-wave', name: 'New scope', indexes: [0, 1, 2] }],
    );
    const current = await app.getProjectProgress(project.slug, null);
    expect(current.progress).toEqual({ ...empty, total: 4, done: 4, cancelled: 2 });
    expect(current.waves).toEqual({ total: 2, done: 2 });
    expect(current.originalBaseline).toEqual(confirmed.baseline);
    expect(current.progress.done / current.originalBaseline!.taskCount).toBe(2);
    expect(await app.confirmProjectProgressBaseline('owner', project.slug)).toEqual({
      baseline: confirmed.baseline,
      created: false,
    });
    const record =
      (
            await ownerTestPool()!.query(
              'SELECT scope,confirmed_by FROM project_progress_baselines WHERE project_id=$1',
              [project.id],
            )
          ).rows[0]!;
    expect(record.scope).toHaveLength(2);
    expect(record.scope.map((row: { taskId: string }) => row.taskId).sort()).toEqual(
      first.tasks
        .slice(0, 2)
        .map((task) => task.id)
        .sort(),
    );
    expect(Object.keys(current.originalBaseline!).sort()).toEqual([
      'confirmedAt',
      'projectId',
      'taskCount',
      'waveCount',
    ]);
  });
  it('serializes simultaneous first confirmations and excludes cancelled-only scope', async () => {
    const plan = await createPlan(['CANCELLED']);
    await expect(app.confirmProjectProgressBaseline('owner', project.slug)).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });
    await status(plan.tasks[0]!.id, 'DONE');
    const results = await Promise.all([
      app.confirmProjectProgressBaseline('owner', project.slug),
      app.confirmProjectProgressBaseline('owner', project.slug),
    ]);
    expect(results.map((row) => row.created).sort()).toEqual([false, true]);
    expect(results[0]!.baseline).toEqual(results[1]!.baseline);
  });
  it('requires current project.configure authority even for repeated confirmation', async () => {
    await createPlan(['DONE']);
    for (const actor of ['member', 'other'])
      await expect(app.confirmProjectProgressBaseline(actor, project.slug)).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
    await ownerTestPool()!.query(
        "UPDATE project_members SET role='MAINTAINER' WHERE project_id=$1 AND user_id='member'",
        [project.id],
      );
    await expect(app.confirmProjectProgressBaseline('member', project.slug)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    const confirmed = await app.confirmProjectProgressBaseline('owner', project.slug);
    await expect(app.confirmProjectProgressBaseline('other', project.slug)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await ownerTestPool()!.query(
        "UPDATE project_members SET role='ADMIN' WHERE project_id=$1 AND user_id='member'",
        [project.id],
      );
    expect(await app.confirmProjectProgressBaseline('member', project.slug)).toEqual({
      baseline: confirmed.baseline,
      created: false,
    });
    await changeVisibility('PRIVATE');
    await expect(app.confirmProjectProgressBaseline('other', project.slug)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(app.getProjectProgress(project.slug, null)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect((await app.getProjectProgress(project.slug, 'member')).originalBaseline).toEqual(
      confirmed.baseline,
    );
  });
  it.each(['ORG_OWNER', 'ORG_ADMIN'] as const)(
    'allows %s on public project content but preserves the private content boundary',
    async (role) => {
      const org = await app.createOrganization('owner', {
        name: 'Progress organization',
        slug: 'progress-org',
      });
      await ownerTestPool()!.query(
          'INSERT INTO org_members(organization_id,user_id,role) VALUES($1,$2,$3)',
          [org.id, 'other', role],
        );
        await ownerTestPool()!.query('UPDATE projects SET organization_id=$2 WHERE id=$1', [
          project.id,
          org.id,
        ]);
      await createPlan(['DONE']);
      const saved = await app.confirmProjectProgressBaseline('other', project.slug);
      expect(saved.created).toBe(true);
      await changeVisibility('PRIVATE');
      await expect(app.getProjectProgress(project.slug, 'other')).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(app.confirmProjectProgressBaseline('other', project.slug)).rejects.toMatchObject(
        { code: 'NOT_FOUND' },
      );
    },
  );
  it('excludes superseded identities from current progress and original scope even if a historical status says DONE', async () => {
    const plan = await createPlan(['DONE']);
    const task = plan.tasks[0]!;
    const supersession = {
      replacementPublicationId: plan.publication.id,
      replacementProposalId: plan.publication.proposalId,
      replacementSnapshotHash: plan.publication.request.snapshotHash,
      replacementPlanTitle: 'Replacement',
      previousStatus: 'READY' as const,
      taskRevisionId: task.revisionId,
      taskRevisionHash: task.revisionHash,
      reason: 'Synthetic historical row',
      createdBy: 'owner',
      createdAt: 1,
    };
    await ownerTestPool()!.query('UPDATE tasks SET supersession=$2::jsonb WHERE id=$1', [
        task.id,
        JSON.stringify(supersession),
      ]);
    expect((await app.getProjectProgress(project.slug, null)).progress).toEqual({
      ...empty,
      cancelled: 1,
    });
    await expect(app.confirmProjectProgressBaseline('owner', project.slug)).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });
  });
  it(
    'enforces direct SQL write denial, private RLS, provenance projection and immutable counts',
    async () => {
      await createPlan(['DONE']);
      const saved = await app.confirmProjectProgressBaseline('owner', project.slug);
      const pg = app as PgApp;
      for (const sql of [
        'UPDATE project_progress_baselines SET task_count=9',
        'DELETE FROM project_progress_baselines',
        'INSERT INTO project_progress_baselines SELECT * FROM project_progress_baselines',
        'SELECT scope FROM project_progress_baselines',
        'SELECT confirmed_by FROM project_progress_baselines',
      ])
        await expect(withActor(pg.pool, 'owner', (tx) => tx.query(sql))).rejects.toMatchObject({
          code: '42501',
        });
      await expect(
        ownerTestPool()!.query(
          'UPDATE project_progress_baselines SET confirmed_at=1 WHERE project_id=$1',
          [project.id],
        ),
      ).rejects.toMatchObject({ code: '55000' });
      expect(
        (
          await withActor(pg.pool, null, (tx) =>
            tx.query('SELECT task_count FROM project_progress_baselines'),
          )
        ).rows,
      ).toEqual([{ task_count: 1 }]);
      await changeVisibility('PRIVATE');
      expect(
        (
          await withActor(pg.pool, 'other', (tx) =>
            tx.query('SELECT task_count FROM project_progress_baselines'),
          )
        ).rows,
      ).toEqual([]);
      await expect(
        withActor(pg.pool, 'other', (tx) =>
          tx.query('SELECT * FROM confirm_project_progress_baseline($1)', [project.slug]),
        ),
      ).rejects.toMatchObject({ code: 'P0002' });
      expect((await app.getProjectProgress(project.slug, 'owner')).originalBaseline).toEqual(
        saved.baseline,
      );
    },
  );
  it.each([
    {
      scenario: 'private membership deletion before first confirmation',
      privateScope: true,
      existing: false,
      rollback: false,
      revoke: 'content',
      expectedError: 'P0002',
    },
    {
      scenario: 'private membership deletion before existing baseline read',
      privateScope: true,
      existing: true,
      rollback: false,
      revoke: 'content',
      expectedError: 'P0002',
    },
    {
      scenario: 'rolled-back private membership deletion',
      privateScope: true,
      existing: false,
      rollback: true,
      revoke: 'content',
      expectedError: null,
    },
    {
      scenario: 'organization configure authority deletion',
      privateScope: false,
      existing: false,
      rollback: false,
      revoke: 'org',
      expectedError: '42501',
    },
    {
      scenario: 'project configure authority demotion',
      privateScope: false,
      existing: false,
      rollback: false,
      revoke: 'project',
      expectedError: '42501',
    },
  ] as const)('rechecks authority after a real lock wait: $scenario', async (testCase) => {
    const org = await app.createOrganization('owner', {
      name: 'Revocation organization',
      slug: 'revocation-org',
    });
    const owner = ownerTestPool()!;
    await owner.query('UPDATE projects SET organization_id=$2 WHERE id=$1', [project.id, org.id]);
    if (testCase.revoke === 'project')
      await owner.query(
        "UPDATE project_members SET role='ADMIN' WHERE project_id=$1 AND user_id='member'",
        [project.id],
      );
    else
      await owner.query(
        "INSERT INTO org_members(organization_id,user_id,role) VALUES($1,'member','ORG_ADMIN')",
        [org.id],
      );
    await createPlan(['READY']);
    if (testCase.privateScope) await changeVisibility('PRIVATE');
    const original = testCase.existing
      ? await app.confirmProjectProgressBaseline('owner', project.slug)
      : null;
    const remover = await owner.connect(),
      actor = await (app as PgApp).pool.connect();
    let pending: Promise<{ rows: Record<string, unknown>[]; error: string | null }> | undefined;
    try {
      const removerPid = (await remover.query('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
      const actorPid = (await actor.query('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
      await actor.query('BEGIN');
      await actor.query("SELECT set_config('app.user_id','member',true)");
      expect(
        (await actor.query('SELECT can_read_project_content($1) AS can_read', [project.id]))
          .rows[0]!.can_read,
      ).toBe(true);
      await remover.query('BEGIN');
      if (testCase.revoke === 'org')
        await remover.query(
          "DELETE FROM org_members WHERE organization_id=$1 AND user_id='member'",
          [org.id],
        );
      else if (testCase.revoke === 'project')
        await remover.query(
          "UPDATE project_members SET role='MEMBER' WHERE project_id=$1 AND user_id='member'",
          [project.id],
        );
      else
        await remover.query(
          "DELETE FROM project_members WHERE project_id=$1 AND user_id='member'",
          [project.id],
        );
      let settled = false;
      pending = actor
        .query('SELECT * FROM confirm_project_progress_baseline($1)', [project.slug])
        .then(
          (result) => ({ rows: result.rows as Record<string, unknown>[], error: null }),
          (error: { code: string }) => ({ rows: [], error: error.code }),
        )
        .then((result) => {
          settled = true;
          return result;
        });
      let observed: { wait_event_type: string; blocked_by_remover: boolean } | undefined;
      const deadline = Date.now() + 2000;
      do {
        observed = (
          await owner.query(
            'SELECT wait_event_type,$2::integer=ANY(pg_blocking_pids(pid)) AS blocked_by_remover FROM pg_stat_activity WHERE pid=$1',
            [actorPid, removerPid],
          )
        ).rows[0];
        if (observed?.wait_event_type === 'Lock' && observed.blocked_by_remover) break;
        if (settled) throw Error('Confirmation settled before the expected membership lock wait');
        await new Promise((resolve) => setTimeout(resolve, 10));
      } while (Date.now() < deadline);
      expect(observed).toEqual({ wait_event_type: 'Lock', blocked_by_remover: true });
      await remover.query(testCase.rollback ? 'ROLLBACK' : 'COMMIT');
      const result = await pending;
      console.info(
        'baseline-revocation-race',
        JSON.stringify({ scenario: testCase.scenario, observed, result }),
      );
      expect(result.error).toBe(testCase.expectedError);
      if (testCase.expectedError) {
        expect(result.rows).toEqual([]);
        await actor.query('ROLLBACK');
      } else {
        expect(result.rows).toHaveLength(1);
        expect(result.rows[0]).toMatchObject({
          project_id: project.id,
          task_count: 1,
          created: true,
        });
        await actor.query('COMMIT');
      }
      const saved = (
        await owner.query(
          'SELECT task_count,confirmed_at FROM project_progress_baselines WHERE project_id=$1',
          [project.id],
        )
      ).rows;
      expect(saved).toHaveLength(original || testCase.rollback ? 1 : 0);
      if (original)
        expect(saved[0]).toEqual({
          task_count: original.baseline.taskCount,
          confirmed_at: String(original.baseline.confirmedAt),
        });
    } finally {
      // Release the deleting transaction first, even if lock observation/assertion failed.
      await remover.query('ROLLBACK');
      await pending;
      await actor.query('ROLLBACK');
      remover.release();
      actor.release();
    }
  });
  it('keeps live status metadata bounded and separate from immutable page content', async () => {
    const { publication, tasks } = await createPlan(['DONE', 'BLOCKED', 'CANCELLED', 'READY']);
    const frozen = JSON.stringify(publication.request.snapshot);
    let cursor: string | undefined;
    const seen = [];
    do {
      const page = await app.getPublishedTaskPlanTaskPage(project.slug, publication.id, null, {
        pageSize: 1,
        ...(cursor ? { cursor } : {}),
      });
      expect(page.currentTasks).toHaveLength(page.tasks.length);
      expect(page.currentTasks.map((row) => row.taskId)).toEqual(
        page.tasks.map(({ task }) => task.taskId),
      );
      expect(Object.keys(page.currentTasks[0]!).sort()).toEqual(['editedTitle', 'movedTo', 'status', 'taskId']);
      seen.push(...page.currentTasks);
      cursor = page.page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen.map((row) => row.status)).toEqual(['DONE', 'BLOCKED', 'CANCELLED', 'READY']);
    await status(tasks[3]!.id, 'DONE');
    const latest = await app.getPublishedTaskPlanTaskPage(project.slug, publication.id, null, {
      pageSize: 100,
    });
    expect(latest.currentTasks.at(-1)!.status).toBe('DONE');
    expect(
      JSON.stringify(
        (await app.getTaskPublication(project.slug, publication.id, 'owner')).request.snapshot,
      ),
    ).toBe(frozen);
  });
  it.each(['PRIVATE', 'UNLISTED', 'DRAFT'] as const)(
    'preserves %s project scope for summary, headers and task status',
    async (visibility) => {
      const { publication } = await createPlan(
        ['DONE'],
        [{ id: 'private-wave', name: 'Private wave', indexes: [0] }],
      );
      await changeVisibility(
        visibility === 'DRAFT' ? 'PUBLIC' : visibility,
        visibility === 'DRAFT',
      );
      for (const viewer of [null, 'other']) {
        await expect(app.getProjectProgress(project.slug, viewer)).rejects.toMatchObject({
          code: 'NOT_FOUND',
        });
        await expect(app.listPublishedTaskPlanHeaders(project.slug, viewer)).rejects.toMatchObject({
          code: 'NOT_FOUND',
        });
        await expect(
          app.getPublishedTaskPlanTaskPage(project.slug, publication.id, viewer),
        ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      }
      for (const viewer of ['owner', 'member'])
        expect(await app.getProjectProgress(project.slug, viewer)).toMatchObject({
          progress: { ...empty, total: 1, done: 1 },
          waves: { total: 1, done: 1 },
        });
    },
  );
});
