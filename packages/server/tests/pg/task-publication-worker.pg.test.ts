import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  insertUser,
  openPgHarness,
  PG_ENABLED,
  projectInput,
  resetHarness,
  type PgHarness,
} from './harness.js';
import {
  createPgTaskPublicationWorkerHost,
  createPlatformPublicTaskPublicationWorkerHost,
} from '../../src/pg/task-publication-worker.js';
import { runTaskPublicationWorker } from '../../src/task-publication-worker.js';
import { createCodexTaskReviewAdapter } from '../../src/task-publication-codex.js';

const fields = {
  title: 'Ordinary queued draft',
  goal: 'Explain joining',
  body: 'Write help copy.',
  acceptanceCriteria: ['Copy explains joining'],
  repositoryId: null,
  baseSha: null,
  allowedPaths: [],
  prohibitedPaths: [],
  requiredCommands: [],
  networkPolicy: 'none' as const,
  secretScope: [],
  maxExecutionPermissions: [],
  expectedArtifactType: null,
};

describe.skipIf(!PG_ENABLED)('ordinary scheduled task publication worker pg', () => {
  let harness: PgHarness;
  beforeAll(async () => {
    harness = await openPgHarness();
  });
  beforeEach(async () => {
    await resetHarness(harness);
    harness.app.adapters.taskPublicationReview = createCodexTaskReviewAdapter();
    await insertUser(harness.owner, {
      id: 'worker-owner',
      email: 'worker@local.test',
      username: 'workerowner',
    });
  });
  afterAll(async () => {
    await harness?.close();
  });

  async function fixture(
    slug: string,
    creator = 'worker-owner',
    visibility: 'PUBLIC' | 'PRIVATE' = 'PUBLIC',
  ) {
    const project = await harness.app.createSeedProject(creator, projectInput(slug, { visibility }));
    const task = await harness.app.createTask(creator, project.id, fields);
    const poll = await harness.app.createProposal(
      creator,
      project.id,
      'Choose help copy',
      'Explain joining.',
    );
    const options = await harness.owner.query(
      'SELECT option_key FROM proposal_options WHERE proposal_id=$1 ORDER BY sort_order',
      [poll.id],
    );
    const publication = await harness.app.submitTaskPublication(creator, project.id, {
      proposalId: poll.id,
      optionKey: String(options.rows[0]!.option_key),
      taskIds: [task.id],
    });
    return { project, task, poll, publication };
  }

  it('selects only the explicitly scoped pending or expired records with a bounded query', async () => {
    const first = await fixture('worker-first');
    const second = await fixture('worker-second');
    const host = createPgTaskPublicationWorkerHost({
      pool: harness.app.pool,
      app: harness.app,
      actorId: 'worker-owner',
      projectIds: [first.project.id],
    });
    expect((await host.listDue(1, 100)).map((item) => item.id)).toEqual([first.publication.id]);
    await harness.owner.query(
      `UPDATE task_publications SET review=jsonb_set(review,'{status}','"RUNNING"'), review_attempt=$2::jsonb WHERE id=$1`,
      [first.publication.id, JSON.stringify({ id: 'interrupted', startedAt: 1, retryAfter: 101 })],
    );
    expect(await host.listDue(2, 100)).toEqual([]);
    expect((await host.listDue(2, 101)).map((item) => item.id)).toEqual([first.publication.id]);
    expect(second.publication.id).not.toBe(first.publication.id);
  });

  it('uses the existing review mutation and persists CLI fixture findings without publishing or voting', async () => {
    const { project, publication, poll, task } = await fixture('worker-fixture');
    harness.app.adapters.taskPublicationReview = createCodexTaskReviewAdapter({
      enabled: true,
      binary: '/fixture/codex',
      process: async (input) => {
        if (input.args[0] === '--version') return { exitCode: 0, stdout: 'codex-cli 0.153.4' };
        const req = publication.request;
        const output = {
          requestId: req.requestId,
          snapshotHash: req.snapshotHash,
          scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
          requestedModel: 'gpt-6-astra',
          verdict: 'CHANGES_REQUESTED',
          reviewedTaskIds: req.snapshot.tasks.map((item) => item.taskId),
          summary: 'Clarify the copy scope.',
          limitations: ['Synthetic fixture only.'],
          findings: [
            {
              taskId: task.id,
              category: 'scope',
              severity: 'blocking',
              detail: 'Specify the help copy destination.',
            },
          ],
        };
        return {
          exitCode: 0,
          stdout: [
            { type: 'thread.started', thread_id: 'fixture-pg-cli' },
            { type: 'turn.started' },
            {
              type: 'item.completed',
              item: { id: 'output', type: 'agent_message', text: JSON.stringify(output) },
            },
            {
              type: 'turn.completed',
              usage: { input_tokens: 1, cached_input_tokens: 0, output_tokens: 1 },
            },
          ]
            .map((item) => JSON.stringify(item))
            .join('\n'),
        };
      },
    });
    const host = createPgTaskPublicationWorkerHost({
      pool: harness.app.pool,
      app: harness.app,
      actorId: 'worker-owner',
      projectIds: [project.id],
    });
    expect(await runTaskPublicationWorker(host, { enabled: true })).toEqual([
      { publicationId: publication.id, outcome: 'CHANGES_REQUESTED' },
    ]);
    const saved = await harness.app.getTaskPublication(
      project.slug,
      publication.id,
      'worker-owner',
    );
    expect(saved).toMatchObject({
      status: 'SUBMITTED',
      review: {
        status: 'CHANGES_REQUESTED',
        evidence: {
          kind: 'fixture',
          source: 'codex_cli',
          runId: 'fixture-pg-cli',
          observedModel: null,
        },
      },
    });
    expect(await host.listDue(2, Date.now())).toEqual([]);
    expect(
      (await harness.owner.query('SELECT status FROM proposals WHERE id=$1', [poll.id])).rows[0]
        .status,
    ).toBe(poll.status);
    expect(
      (
        await harness.owner.query('SELECT state FROM task_publication_entries WHERE task_id=$1', [
          task.id,
        ])
      ).rows[0].state,
    ).toBe('SUBMITTED');
  });

  it('keeps disabled provider records pending on a worker sweep', async () => {
    const { project, publication } = await fixture('worker-disabled');
    const host = createPgTaskPublicationWorkerHost({
      pool: harness.app.pool,
      app: harness.app,
      actorId: 'worker-owner',
      projectIds: [project.id],
    });
    expect(await runTaskPublicationWorker(host, { enabled: true })).toEqual([
      { publicationId: publication.id, outcome: 'PENDING' },
    ]);
  });
  it('reviews a globally bounded public queue across two creators and excludes private submissions', async () => {
    await insertUser(harness.owner, {
      id: 'second-creator',
      email: 'second@local.test',
      username: 'secondcreator',
    });
    const first = await fixture('platform-first');
    const privateItem = await fixture('platform-private', 'worker-owner', 'PRIVATE');
    const second = await fixture('platform-second', 'second-creator');
    expect(first.publication.createdAt).toBeLessThanOrEqual(second.publication.createdAt);
    const review = vi.spyOn(harness.app, 'reviewTaskPublication');
    const host = createPlatformPublicTaskPublicationWorkerHost({
      queuePool: harness.owner,
      app: harness.app,
    });
    expect((await host.listDue(1, Date.now())).map((item) => item.id)).toEqual([
      first.publication.id,
    ]);
    expect(await runTaskPublicationWorker(host, { enabled: true, batchSize: 2 })).toEqual([
      { publicationId: first.publication.id, outcome: 'PENDING' },
      { publicationId: second.publication.id, outcome: 'PENDING' },
    ]);
    expect(review.mock.calls).toEqual([
      ['worker-owner', first.publication.id],
      ['second-creator', second.publication.id],
    ]);
    const stored = (
      await harness.owner.query('SELECT review FROM task_publications WHERE id=$1', [
        privateItem.publication.id,
      ])
    ).rows[0];
    expect(stored.review.status).toBe('PENDING');
    review.mockRestore();
  });

  it('honors changed creator capabilities before invoking a review provider', async () => {
    const { project, publication } = await fixture('platform-role-change');
    const run = vi.fn(async () => ({ exitCode: 0, stdout: 'codex-cli 0.153.4' }));
    harness.app.adapters.taskPublicationReview = createCodexTaskReviewAdapter({
      enabled: true,
      binary: '/fixture/codex',
      process: run,
    });
    const host = createPlatformPublicTaskPublicationWorkerHost({
      queuePool: harness.owner,
      app: harness.app,
    });
    await host.listDue(1, Date.now());
    await harness.owner.query(
      "UPDATE project_members SET role='OBSERVER' WHERE project_id=$1 AND user_id=$2",
      [project.id, 'worker-owner'],
    );
    await expect(host.review(publication.id)).rejects.toBeDefined();
    expect(run).not.toHaveBeenCalled();
    expect(
      (
        await harness.owner.query('SELECT review FROM task_publications WHERE id=$1', [
          publication.id,
        ])
      ).rows[0].review.status,
    ).toBe('PENDING');
  });

  it('does not review a candidate made private after queue selection', async () => {
    const { project, publication } = await fixture('platform-visibility-change');
    const review = vi.spyOn(harness.app, 'reviewTaskPublication');
    const host = createPlatformPublicTaskPublicationWorkerHost({
      queuePool: harness.owner,
      app: harness.app,
    });
    await host.listDue(1, Date.now());
    await harness.owner.query("UPDATE projects SET visibility='PRIVATE' WHERE id=$1", [project.id]);
    await expect(host.review(publication.id)).rejects.toThrow('public queue');
    expect(review).not.toHaveBeenCalled();
    review.mockRestore();
  });
  it('processes a later eligible creator when two older submissions lost capability before the batch limit', async () => {
    await insertUser(harness.owner, {
      id: 'eligible-creator',
      email: 'eligible@local.test',
      username: 'eligiblecreator',
    });
    const blockedFirst = await fixture('starvation-first');
    const blockedSecond = await fixture('starvation-second');
    const eligible = await fixture('starvation-eligible', 'eligible-creator');
    await harness.owner.query(
      "UPDATE project_members SET role='OBSERVER' WHERE project_id=ANY($1::text[]) AND user_id=$2",
      [[blockedFirst.project.id, blockedSecond.project.id], 'worker-owner'],
    );
    // Synthetic terminal transport failure proves the later eligible record reaches/persists the actual mutation.
    harness.app.adapters.taskPublicationReview = {
      mode: 'codex_cli',
      async review(request) {
        return {
          requestId: request.requestId,
          snapshotHash: request.snapshotHash,
          scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
          status: 'FAILED',
          reason: 'provider',
        };
      },
    };
    const review = vi.spyOn(harness.app, 'reviewTaskPublication');
    const host = createPlatformPublicTaskPublicationWorkerHost({
      queuePool: harness.owner,
      app: harness.app,
    });
    expect((await host.listDue(2, Date.now())).map((item) => item.id)).toEqual([
      eligible.publication.id,
    ]);
    expect(await runTaskPublicationWorker(host, { enabled: true, batchSize: 2 })).toEqual([
      { publicationId: eligible.publication.id, outcome: 'FAILED' },
    ]);
    expect(review.mock.calls).toEqual([['eligible-creator', eligible.publication.id]]);
    expect(await host.listDue(2, Date.now())).toEqual([]);
    const blocked = await harness.owner.query(
      'SELECT review FROM task_publications WHERE id=ANY($1::text[])',
      [[blockedFirst.publication.id, blockedSecond.publication.id]],
    );
    expect(blocked.rows.map((row) => row.review.status)).toEqual(['PENDING', 'PENDING']);
    review.mockRestore();
  });
});
