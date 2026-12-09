import { prepareTaskPlanningFixture } from '../helpers/task-planning-fixture.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { insertUser, openPgHarness, PG_ENABLED, projectInput, resetHarness, type PgHarness } from './harness.js';
import type { MaintainerReviewBrief } from '../../src/task-publication-maintainer-review.js';
import type { TaskPublicationReviewAdapter } from '../../src/task-publication-review.js';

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

function output(brief: MaintainerReviewBrief, verdict: 'PASSED' | 'CHANGES_REQUESTED' = 'PASSED') {
  return {
    requestId: brief.request.requestId,
    snapshotHash: brief.request.snapshotHash,
    scope: brief.request.scope,
    verdict,
    reviewedTaskIds: brief.request.snapshot.tasks.map((task) => task.taskId),
    summary: 'The plan text is clear and testable.',
    limitations: ['Textual review only; no code was run.'],
    findings:
      verdict === 'PASSED'
        ? []
        : [{ taskId: brief.request.snapshot.tasks[0]!.taskId, category: 'acceptance', severity: 'blocking', detail: 'Name the page.' }],
  };
}

describe.skipIf(!PG_ENABLED)("plan review by the submitting maintainer's own agent pg", () => {
  let harness: PgHarness;
  beforeAll(async () => {
    harness = await openPgHarness();
  });
  beforeEach(async () => {
    await resetHarness(harness);
    await insertUser(harness.owner, { id: 'owner', email: 'self-owner@local.test', username: 'selfowner' });
    await insertUser(harness.owner, { id: 'other', email: 'self-other@local.test', username: 'selfother' });
    await insertUser(harness.owner, { id: 'reader', email: 'self-reader@local.test', username: 'selfreader' });
  });
  afterAll(async () => {
    await harness?.close();
  });

  async function fixture() {
    const project = await harness.app.createSeedProject('owner', projectInput('self-review-pg'));
    await harness.owner.query("INSERT INTO project_members(project_id,user_id,role,sponsored,created_at) VALUES($1,'other','MAINTAINER',false,1)", [project.id]);
    await harness.app.joinCommunity('reader', project.id);
    const first = await harness.app.createTask('owner', project.id, fields);
    const second = await harness.app.createTask('owner', project.id, { ...fields, title: 'Second ordered task' });
    await prepareTaskPlanningFixture(harness.app, project, [first, second], harness.owner);
    const proposal = await harness.app.createProposal('owner', project.id, 'Help copy decision', 'Choose the actual alternative.');
    const options = await harness.owner.query('SELECT option_key FROM proposal_options WHERE proposal_id = $1 ORDER BY sort_order', [proposal.id]);
    const optionKey = String(options.rows[0]!.option_key);
    const publication = await harness.app.submitTaskPublication('owner', project.id, {
      proposalId: proposal.id,
      optionKey,
      taskIds: [first.id, second.id],
      dependencies: [{ taskId: second.id, dependsOnTaskIds: [first.id] }],
    });
    return { project, proposal, optionKey, publication };
  }

  it('records a passing self-review that ordinary readers can see, votes on and publishes', async () => {
    const { project, proposal, optionKey, publication } = await fixture();
    await expect(harness.app.getTaskPublication(project.slug, publication.id, 'reader')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const brief = await harness.app.getMaintainerReviewBrief('owner', project.slug, publication.id);
    const reviewed = await harness.app.submitMaintainerReview('owner', project.slug, publication.id, { model: 'claude-opus-5-5', output: output(brief) });
    expect(reviewed).toMatchObject({ status: 'REVIEWED', reviewAttempt: null, review: { status: 'PASSED', evidence: { kind: 'maintainer_agent', model: 'claude-opus-5-5', reportedBy: 'owner' } } });
    expect((await harness.app.getTaskPublication(project.slug, publication.id, 'reader')).review.status).toBe('PASSED');
    await harness.app.openVote('owner', proposal.id);
    await harness.app.decideProposal('owner', proposal.id, true, optionKey);
    const plans = await harness.app.listPublishedTaskPlanHeaders(project.slug, 'reader', {});
    expect(plans.plans.map((plan) => plan.id)).toEqual([publication.id]);
    const page = await harness.app.getPublishedTaskPlanTaskPage(project.slug, publication.id, 'reader', {});
    expect(page.display.review.selfReviewModel).toBe('claude-opus-5-5');
    expect((await harness.app.getProjectProgress(project.slug, 'reader')).progress.total).toBe(2);
  });

  it('accepts only the submitting maintainer and keeps a saved verdict final over a paid retry', async () => {
    const { project, publication } = await fixture();
    await expect(harness.app.getMaintainerReviewBrief('other', project.slug, publication.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const brief = await harness.app.getMaintainerReviewBrief('owner', project.slug, publication.id);
    await expect(harness.app.submitMaintainerReview('other', project.slug, publication.id, { model: 'm', output: output(brief) })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(harness.app.submitMaintainerReview('owner', project.slug, publication.id, { model: 'm', output: { ...output(brief), snapshotHash: 'forged' } })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    const saved = await harness.app.submitMaintainerReview('owner', project.slug, publication.id, { model: 'm', output: output(brief, 'CHANGES_REQUESTED') });
    const paid: TaskPublicationReviewAdapter = { mode: 'responses', review: async () => { throw new Error('the paid reviewer ran over a final self-review'); } };
    (harness.app.adapters as unknown as Record<string, unknown>).taskPublicationReview = paid;
    try {
      expect((await harness.app.reviewTaskPublication('owner', publication.id)).review).toEqual(saved.review);
    } finally {
      delete (harness.app.adapters as unknown as Record<string, unknown>).taskPublicationReview;
    }
    await expect(harness.app.submitMaintainerReview('owner', project.slug, publication.id, { model: 'm', output: output(brief) })).rejects.toMatchObject({ code: 'INVALID_STATE' });
    const row = await harness.owner.query('SELECT status, review FROM task_publications WHERE id = $1', [publication.id]);
    expect(row.rows[0]).toMatchObject({ status: 'SUBMITTED', review: { status: 'CHANGES_REQUESTED', evidence: { kind: 'maintainer_agent' } } });
  });

  it('keeps fixture and kind-less passes hidden from ordinary readers under row security', async () => {
    const { project, publication } = await fixture();
    const row = await harness.owner.query('SELECT review FROM task_publications WHERE id = $1', [publication.id]);
    const binding = row.rows[0]!.review as Record<string, unknown>;
    const passed = { requestId: binding.requestId, snapshotHash: binding.snapshotHash, scope: binding.scope, status: 'PASSED', startedAt: 1, summary: 's', limitations: ['l'], findings: [] };
    for (const evidence of [{ kind: 'fixture' }, {}]) {
      await harness.owner.query("UPDATE task_publications SET status = 'REVIEWED', review = $2::jsonb WHERE id = $1", [publication.id, JSON.stringify({ ...passed, evidence })]);
      await expect(harness.app.getTaskPublication(project.slug, publication.id, 'reader')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
  });
});
