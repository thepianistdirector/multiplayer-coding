import { openHistoryHarness, type HistoryHarness } from '../helpers/history/app.js';
import { prepareTaskPlanningFixture } from '../helpers/task-planning-fixture.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { insertUser, PG_ENABLED, projectInput, resetHarness } from './harness.js';
import * as publications from '../helpers/history/publication-storage.js';
import * as governance from '../helpers/history/polls.js';
import type { PgContext } from '../../src/pg/client.js';
import { withActor } from '../../src/pg/client.js';
import type { TaskPublicationReviewAdapter } from '../helpers/history/review.js';

const fields: TaskRevisionFields = {
  title: 'Local publication draft',
  goal: 'Explain the agreed change',
  body: 'Write the help copy.',
  acceptanceCriteria: ['Copy explains joining'],
  repositoryId: null,
  baseSha: null,
  allowedPaths: ['apps/web/help'],
  prohibitedPaths: [],
  requiredCommands: ['pnpm test'],
  networkPolicy: 'none',
  secretScope: [],
  maxExecutionPermissions: [],
  expectedArtifactType: 'draft_pull_request',
};

/** Synthetic provider-shaped transcript for local persistence tests, not actual provider evidence. */
function reviewer(kind: 'provider' | 'fixture'): TaskPublicationReviewAdapter {
  return {
    mode: 'responses',
    async review(request, options) {
      await options?.onRunning?.({
        requestId: request.requestId,
        snapshotHash: request.snapshotHash,
        scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
        status: 'RUNNING',
        startedAt: 100,
      });
      return {
        requestId: request.requestId,
        snapshotHash: request.snapshotHash,
        scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
        status: 'PASSED',
        startedAt: 100,
        summary: 'Synthetic lifecycle transcript.',
        limitations: ['No provider was called.'],
        findings: [],
        evidence: {
          kind,
          responseId: 'fixture-pg-response',
          requestedModel: 'fixture-model',
          model: 'fixture-model',
          providerCreatedAtSeconds: 1,
          receivedAt: 200,
          usage: null,
        },
      };
    },
  };
}

describe.skipIf(!PG_ENABLED)('ordinary task publication lifecycle pg', () => {
  let harness: HistoryHarness;
  let ctx: PgContext;
  beforeAll(async () => {
    harness = await openHistoryHarness();
  });
  beforeEach(async () => {
    await resetHarness(harness);
    await insertUser(harness.owner, {
      id: 'owner',
      email: 'pub-owner@local.test',
      username: 'pubowner',
    });
    await insertUser(harness.owner, {
      id: 'member',
      email: 'pub-member@local.test',
      username: 'pubmember',
    });
    ctx = {
      pool: harness.app.pool,
      servicePool: harness.app.servicePool,
      adapters: { ...harness.app.adapters },
    };
  });
  afterAll(async () => {
    await harness?.close();
  });

  async function fixture() {
    const project = await harness.app.createSeedProject('owner', projectInput('publication-pg'));
    await harness.app.joinCommunity('member', project.id);
    const first = await harness.app.createTask('owner', project.id, fields);
    const second = await harness.app.createTask('owner', project.id, {
      ...fields,
      title: 'Second ordered task',
    });
    await prepareTaskPlanningFixture(harness.app, project, [first, second], harness.owner);
    const proposal = await harness.app.createProposal(
      'owner',
      project.id,
      'Help copy decision',
      'Choose the actual alternative.',
    );
    const options = await harness.owner.query(
      'SELECT option_key FROM proposal_options WHERE proposal_id = $1 ORDER BY sort_order',
      [proposal.id],
    );
    const input = {
      proposalId: proposal.id,
      optionKey: String(options.rows[0]!.option_key),
      taskIds: [first.id, second.id],
      dependencies: [{ taskId: second.id, dependsOnTaskIds: [first.id] }],
    };
    return { project, first, second, proposal, input };
  }

  it('shows no submitted publication to the application role without an actor', async () => {
    const { project, input } = await fixture();
    await harness.app.submitTaskPublication('owner', project.id, input);
    const submitted = "SELECT id FROM task_publications WHERE status = 'SUBMITTED'";
    expect((await harness.owner.query(submitted)).rows).toHaveLength(1);
    expect((await withActor(harness.app.pool, null, (tx) => tx.query(submitted))).rows).toEqual([]);
  });

  it('atomically requeues only failed reviews and exposes the bound marker for reviewed polls', async () => {
    const { project, proposal, input } = await fixture();
    const publication = await harness.app.submitTaskPublication('owner', project.id, input);
    const binding = { requestId: publication.request.requestId, snapshotHash: publication.request.snapshotHash, scope: 'TEXTUAL_PREPUBLICATION_REVIEW' as const };
    const updateReview = (review: unknown) => harness.owner.query('UPDATE task_publications SET review = $2::jsonb WHERE id = $1', [publication.id, JSON.stringify(review)]);
    await updateReview({ ...binding, status: 'FAILED', reason: 'network' });
    expect((await harness.app.reviewTaskPublication('owner', publication.id, 'FAILED')).review.status).toBe('PENDING');
    for (const status of ['CHANGES_REQUESTED', 'RUNNING']) {
      await updateReview({ ...binding, status, startedAt: 1 });
      await expect(harness.app.reviewTaskPublication('owner', publication.id, 'FAILED')).rejects.toMatchObject({ code: 'CONFLICT' });
      expect((await harness.app.getTaskPublication(project.slug, publication.id, 'owner')).review.status).toBe(status);
    }
    await updateReview({ ...binding, status: 'PENDING', reason: 'disabled' });
    harness.app.adapters.taskPublicationReview = reviewer('provider');
    try {
      await harness.app.reviewTaskPublication('owner', publication.id);
      expect((await harness.app.getScopedProposalView(project.slug, proposal.id, 'member')).publicationId).toBe(publication.id);
    } finally {
      delete harness.app.adapters.taskPublicationReview;
    }
  });

  it.each(['DRAFT', 'SUBMITTED', 'PUBLISHED'] as const)('keeps overview publication state aligned with task lists for %s', async (state) => {
    const { project, first, proposal, input } = await fixture();
    if (state !== 'DRAFT') {
      const publication = await publications.submitTaskPublication(ctx, 'owner', project.id, input);
      if (state === 'PUBLISHED') {
        Object.assign(ctx.adapters, { taskPublicationReview: reviewer('provider') });
        await publications.reviewTaskPublication(ctx, 'owner', publication.id);
        await harness.app.openVote('owner', proposal.id);
        await harness.app.decideProposal('owner', proposal.id, true, input.optionKey);
      }
    }
    for (const viewer of ['owner', 'member', null]) {
      const overview = await harness.app.listPublicProjectOverview(project.slug, viewer);
      const list = await harness.app.listProjectTasks(project.slug, viewer);
      const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
      expect([...overview.tasks].sort(byId)).toEqual([...list.tasks].sort(byId));
      if (viewer === 'owner' || state === 'PUBLISHED') {
        expect(overview.tasks.find((task) => task.id === first.id)?.publication?.state).toBe(state);
      } else {
        expect(overview.tasks).toEqual([]);
      }
    }
  });

  it('creates draft entries atomically and gates ordinary lists, task details, public overview and briefs', async () => {
    const { project, first } = await fixture();
    expect((await harness.app.listProjectTasks(project.slug, 'member')).tasks).toEqual([]);
    expect((await harness.app.listPublicProjectOverview(project.slug, null)).tasks).toEqual([]);
    await expect(harness.app.getScopedTask(project.slug, first.id, 'member')).rejects.toMatchObject(
      { code: 'NOT_FOUND' },
    );
    await expect(harness.app.getScopedTaskView(project.slug, first.id, null)).rejects.toMatchObject(
      { code: 'NOT_FOUND' },
    );
    await expect(
      harness.app.getTaskWorkBrief(project.slug, first.id, 'member'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await harness.app.listProjectTasks(project.slug, 'owner')).tasks).toHaveLength(2);
    expect(
      (
        await harness.owner.query('SELECT state FROM task_publication_entries WHERE task_id = $1', [
          first.id,
        ])
      ).rows[0]!.state,
    ).toBe('DRAFT');
    const edited = await harness.app.updateTask('owner', first.id, {
      ...fields,
      title: 'Edited draft',
    });
    expect(edited.revision).toBe(first.revision + 1);
  });

  it('keeps the exact linked poll private and pending when disabled, and rejects fixture passes', async () => {
    const { project, proposal, input } = await fixture();
    const publication = await publications.submitTaskPublication(ctx, 'owner', project.id, input);
    expect(await publications.submitTaskPublication(ctx, 'owner', project.id, input)).toEqual(
      publication,
    );
    expect(
      (await publications.reviewTaskPublication(ctx, 'owner', publication.id)).review.status,
    ).toBe('PENDING');
    expect((await harness.app.listProjectProposals(project.slug, 'member')).proposals).toEqual([]);
    await expect(
      harness.app.getScopedProposal(project.slug, proposal.id, 'member'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      harness.app.getScopedProposalView(project.slug, proposal.id, null),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(harness.app.openVote('owner', proposal.id)).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });
    Object.assign(ctx.adapters, { taskPublicationReview: reviewer('fixture') });
    expect((await publications.reviewTaskPublication(ctx, 'owner', publication.id)).status).toBe(
      'SUBMITTED',
    );
    await expect(harness.app.openVote('owner', proposal.id)).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });
    await expect(
      publications.getTaskPublication(ctx, project.slug, publication.id, 'member'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('uses a provider-shaped local transcript to expose voting, then atomically publishes only the matching option', async () => {
    const { project, first, second, proposal, input } = await fixture();
    const publication = await publications.submitTaskPublication(ctx, 'owner', project.id, input);
    Object.assign(ctx.adapters, { taskPublicationReview: reviewer('provider') });
    expect((await publications.reviewTaskPublication(ctx, 'owner', publication.id)).status).toBe(
      'REVIEWED',
    );
    expect((await harness.app.listProjectProposals(project.slug, 'member')).proposals).toHaveLength(
      1,
    );
    expect((await harness.app.listProjectTasks(project.slug, 'member')).tasks).toEqual([]);
    await harness.app.openVote('owner', proposal.id);
    await expect(governance.decideProposal(ctx, 'owner', proposal.id, true)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(
      governance.decideProposal(ctx, 'owner', proposal.id, true, 'other'),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(
      (await harness.app.getScopedProposal(project.slug, proposal.id, 'owner')).proposal.status,
    ).toBe('VOTING');
    const decided = await harness.app.decideProposal('owner', proposal.id, true, input.optionKey);
    expect(decided.approvedOptionKey).toBe(input.optionKey);
    expect((await harness.app.getScopedProposalView(project.slug, proposal.id, 'member')).proposal.approvedOptionKey).toBe(input.optionKey);
    expect((await harness.app.listProjectTasks(project.slug, 'member')).tasks).toHaveLength(2);
    const brief = await harness.app.getTaskWorkBrief(project.slug, second.id, null);
    expect(brief.markdown).not.toContain('Draft:');
    expect(brief.markdown).toContain(first.id);
    // The repository location is read live; moving it never rewrites what was reviewed.
    const reviewed = async () => [
      (await harness.owner.query('SELECT * FROM task_publications WHERE project_id = $1 ORDER BY id', [project.id])).rows,
      (await harness.owner.query('SELECT * FROM task_publication_entries WHERE project_id = $1 ORDER BY task_id', [project.id])).rows,
    ];
    const before = await reviewed();
    const relocated = await harness.owner.query("UPDATE repositories SET html_url = 'https://github.com/fixture/replacement', full_name = 'fixture/replacement' WHERE project_id = $1", [project.id]);
    expect(relocated.rowCount).toBe(1);
    const moved = await harness.app.getTaskWorkBrief(project.slug, second.id, null);
    expect(moved.markdown).toContain('https://github.com/fixture/replacement');
    expect(await reviewed()).toEqual(before);
    await expect(
      harness.app.setTaskModelRequirement('owner', first.id, {
        allowed: [{ provider: 'fixture', model: 'fixture-model', minEffort: null }],
        note: 'Later requirement',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await governance.decideProposal(ctx, 'owner', proposal.id, true, input.optionKey);
    // An unclaimed published quest accepts a text edit; the reviewed record does not change.
    const saved = (await harness.app.getScopedTask(project.slug, first.id, 'owner')).task.fields;
    await harness.app.updateTask('owner', first.id, { ...saved, title: 'Changed published text' });
    const stored = await publications.getTaskPublication(
      ctx,
      project.slug,
      publication.id,
      'member',
    );
    expect(stored.status).toBe('PUBLISHED');
    expect(stored.request).toEqual(publication.request);
  });

  it('does not publish draft tasks when an unrelated poll is approved', async () => {
    const { project, proposal } = await fixture();
    await harness.app.openVote('owner', proposal.id);
    await harness.app.decideProposal('owner', proposal.id, true);
    expect((await harness.app.listProjectTasks(project.slug, 'member')).tasks).toEqual([]);
  });

  it('rejects edits after submission and preserves separate task configuration', async () => {
    const { project, first, proposal, input } = await fixture();
    const publication = await publications.submitTaskPublication(ctx, 'owner', project.id, input);
    await expect(
      harness.app.updateTask('owner', first.id, { ...fields, title: 'Later edit' }),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await expect(
      harness.app.setTaskModelRequirement('owner', first.id, {
        allowed: [{ provider: 'fixture', model: 'fixture-model', minEffort: null }],
        note: 'Later model',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await expect(
      withActor(ctx.pool, 'owner', (tx) =>
        tx.query('UPDATE proposals SET body = $2 WHERE id = $1', [
          proposal.id,
          'Later option context',
        ]),
      ),
    ).rejects.toMatchObject({ code: '22023' });
    const read = await publications.getTaskPublication(ctx, project.slug, publication.id, 'owner');
    expect(read.request).toEqual(publication.request);
    expect((await harness.app.getScopedTask(project.slug, first.id, 'owner')).task.fields).toEqual(
      first.fields,
    );
  });

  it('serializes competing submissions so one task cannot enter two frozen publications', async () => {
    const { project, input } = await fixture();
    const other = await harness.app.createProposal(
      'owner',
      project.id,
      'Second decision',
      'Competing local fixture',
    );
    const options = await harness.owner.query(
      'SELECT option_key FROM proposal_options WHERE proposal_id = $1 ORDER BY sort_order',
      [other.id],
    );
    const results = await Promise.allSettled([
      publications.submitTaskPublication(ctx, 'owner', project.id, input),
      publications.submitTaskPublication(ctx, 'owner', project.id, {
        ...input,
        proposalId: other.id,
        optionKey: String(options.rows[0]!.option_key),
      }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect((await harness.owner.query('SELECT id FROM task_publications')).rows).toHaveLength(1);
  });

  it('persists running before transport completion and rejects a competing review without overwriting it', async () => {
    const { project, input } = await fixture();
    const publication = await publications.submitTaskPublication(ctx, 'owner', project.id, input);
    let enter!: () => void;
    const entered = new Promise<void>((resolve) => {
      enter = resolve;
    });
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fixtureReviewer = reviewer('fixture');
    const paused: TaskPublicationReviewAdapter = {
      mode: 'responses',
      async review(request, options) {
        await options?.onRunning?.({
          requestId: request.requestId,
          snapshotHash: request.snapshotHash,
          scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
          status: 'RUNNING',
          startedAt: 100,
        });
        enter();
        await waiting;
        return fixtureReviewer.review(request);
      },
    };
    Object.assign(ctx.adapters, { taskPublicationReview: paused });
    const running = publications.reviewTaskPublication(ctx, 'owner', publication.id);
    await entered;
    try {
      expect(
        (
          await harness.owner.query('SELECT review FROM task_publications WHERE id = $1', [
            publication.id,
          ])
        ).rows[0]!.review.status,
      ).toBe('RUNNING');
      await expect(
        publications.reviewTaskPublication(ctx, 'owner', publication.id),
      ).rejects.toMatchObject({ code: 'CONFLICT' });
    } finally {
      release();
    }
    expect((await running).review.status).toBe('PASSED');
    expect(
      (await publications.getTaskPublication(ctx, project.slug, publication.id, 'owner')).status,
    ).toBe('SUBMITTED');
  });

  it('retains explicitly marked legacy task visibility without giving it a review', async () => {
    const { project, first } = await fixture();
    await harness.owner.query(
      "UPDATE task_publication_entries SET state = 'LEGACY_UNREVIEWED' WHERE task_id = $1",
      [first.id],
    );
    const tasks = await harness.app.listProjectTasks(project.slug, 'member');
    expect(tasks.tasks.map((task) => task.id)).toEqual([first.id]);
    const { markdown } = await harness.app.getTaskWorkBrief(project.slug, first.id, null);
    expect(markdown).not.toContain('Draft:');
    expect(markdown).not.toContain('was reviewed');
    expect((await harness.owner.query('SELECT id FROM task_publications')).rows).toEqual([]);
  });

  it('persists a retry deadline and rejects late completion from an expired replaced attempt', async () => {
    const { project, proposal, input } = await fixture();
    const publication = await publications.submitTaskPublication(ctx, 'owner', project.id, input);
    let at = 1_000;
    let enter!: () => void;
    const entered = new Promise<void>((resolve) => {
      enter = resolve;
    });
    let release!: () => void;
    const delayed = new Promise<void>((resolve) => {
      release = resolve;
    });
    const providerShape = reviewer('provider');
    const paused: TaskPublicationReviewAdapter = {
      mode: 'responses',
      async review(request, options) {
        await options?.onRunning?.({
          requestId: request.requestId,
          snapshotHash: request.snapshotHash,
          scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
          status: 'RUNNING',
          startedAt: at,
        });
        enter();
        await delayed;
        return providerShape.review(request);
      },
    };
    Object.assign(ctx.adapters, {
      taskPublicationReview: paused,
      taskPublicationReviewRecovery: { timeoutMs: 100, graceMs: 25, now: () => at },
    });
    const older = publications.reviewTaskPublication(ctx, 'owner', publication.id).then(
      (value) => ({ value, error: null }),
      (error: unknown) => ({ value: null, error }),
    );
    await entered;
    const first = await publications.getTaskPublication(ctx, project.slug, publication.id, 'owner');
    expect(first.reviewAttempt).toMatchObject({ startedAt: 1_000, retryAfter: 1_125 });
    try {
      at = 1_124;
      await expect(
        publications.reviewTaskPublication(ctx, 'owner', publication.id),
      ).rejects.toMatchObject({ code: 'CONFLICT' });
      Object.assign(ctx.adapters, { taskPublicationReview: reviewer('fixture') });
      at = 1_125;
      const newer = await publications.reviewTaskPublication(ctx, 'owner', publication.id);
      expect(newer.reviewAttempt!.id).not.toBe(first.reviewAttempt!.id);
      expect(newer.status).toBe('SUBMITTED');
      release();
      expect((await older).error).toMatchObject({ code: 'CONFLICT' });
      const saved = await publications.getTaskPublication(
        ctx,
        project.slug,
        publication.id,
        'owner',
      );
      expect(saved.request).toEqual(publication.request);
      expect(saved.reviewAttempt).toEqual(newer.reviewAttempt);
      expect(saved.review).toMatchObject({ status: 'PASSED', evidence: { kind: 'fixture' } });
      await expect(harness.app.openVote('owner', proposal.id)).rejects.toMatchObject({
        code: 'INVALID_STATE',
      });
      expect((await harness.app.listProjectTasks(project.slug, null)).tasks).toEqual([]);
    } finally {
      release();
      await older;
    }
  });

  it('recovers persisted interrupted running state with a new attempt after process restart', async () => {
    const { project, input } = await fixture();
    const publication = await publications.submitTaskPublication(ctx, 'owner', project.id, input);
    const running = {
      requestId: publication.request.requestId,
      snapshotHash: publication.request.snapshotHash,
      scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
      status: 'RUNNING',
      startedAt: 1_000,
    };
    await harness.owner.query(
      'UPDATE task_publications SET review = $2::jsonb, review_attempt = $3::jsonb WHERE id = $1',
      [
        publication.id,
        JSON.stringify(running),
        JSON.stringify({ id: 'interrupted-fixture-attempt', startedAt: 1_000, retryAfter: 1_125 }),
      ],
    );
    const restarted: PgContext = { ...ctx, adapters: { ...ctx.adapters } };
    Object.assign(restarted.adapters, {
      taskPublicationReview: reviewer('fixture'),
      taskPublicationReviewRecovery: { timeoutMs: 100, graceMs: 25, now: () => 1_125 },
    });
    const result = await publications.reviewTaskPublication(restarted, 'owner', publication.id);
    expect(result.reviewAttempt!.id).not.toBe('interrupted-fixture-attempt');
    const saved = await publications.getTaskPublication(ctx, project.slug, publication.id, 'owner');
    expect(saved.request).toEqual(publication.request);
    expect(saved.reviewAttempt).toEqual(result.reviewAttempt);
    expect(saved.status).toBe('SUBMITTED');
  });

  it('resets an expired interrupted attempt to pending when the reviewer is disabled', async () => {
    const { project, input } = await fixture();
    const publication = await publications.submitTaskPublication(ctx, 'owner', project.id, input);
    const running = {
      requestId: publication.request.requestId,
      snapshotHash: publication.request.snapshotHash,
      scope: 'TEXTUAL_PREPUBLICATION_REVIEW',
      status: 'RUNNING',
      startedAt: 100,
    };
    await harness.owner.query(
      'UPDATE task_publications SET review = $2::jsonb, review_attempt = $3::jsonb WHERE id = $1',
      [
        publication.id,
        JSON.stringify(running),
        JSON.stringify({ id: 'interrupted-fixture-attempt', startedAt: 100, retryAfter: 125 }),
      ],
    );
    Object.assign(ctx.adapters, { taskPublicationReviewRecovery: { now: () => 125 } });
    const result = await publications.reviewTaskPublication(ctx, 'owner', publication.id);
    expect(result.reviewAttempt).toBeNull();
    expect(result.review).toMatchObject({ status: 'PENDING', reason: 'disabled' });
    expect(result.request).toEqual(publication.request);
  });
});
