import { openHistoryHarness, type HistoryHarness } from '../helpers/history/app.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { prepareTaskPlanningFixture } from '../helpers/task-planning-fixture.js';
import { withActor } from '../../src/pg/client.js';
import type { TaskPublicationReviewAdapter } from '../helpers/history/review.js';
import { insertUser, PG_ENABLED, projectInput, resetHarness } from './harness.js';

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

const selfReview = { kind: 'maintainer_agent', model: 'claude-opus-5-5', reportedBy: 'owner', receivedAt: 2 };

// Reviews by a maintainer's own agent, corrected drafts and withdrawn plans: nothing writes them any
// more, and what was saved still has to read the same and stay as private.
describe.skipIf(!PG_ENABLED)('plans saved by features that are gone pg', () => {
  let harness: HistoryHarness;
  beforeAll(async () => {
    harness = await openHistoryHarness();
  });
  beforeEach(async () => {
    await resetHarness(harness);
    await insertUser(harness.owner, { id: 'owner', email: 'saved-owner@local.test', username: 'savedowner' });
    await insertUser(harness.owner, { id: 'reader', email: 'saved-reader@local.test', username: 'savedreader' });
  });
  afterAll(async () => {
    await harness?.close();
  });

  const appPool = () => (harness.app as unknown as { pool: Parameters<typeof withActor>[0] }).pool;

  async function quests() {
    const project = await harness.app.createSeedProject('owner', projectInput('saved-plans-pg'));
    await harness.app.joinCommunity('reader', project.id);
    const first = await harness.app.createTask('owner', project.id, fields);
    const second = await harness.app.createTask('owner', project.id, { ...fields, title: 'Second ordered task' });
    await prepareTaskPlanningFixture(harness.app, project, [first, second], harness.owner);
    const proposal = await harness.app.createProposal('owner', project.id, 'Help copy decision', 'Choose the actual alternative.');
    const options = await harness.owner.query('SELECT option_key FROM proposal_options WHERE proposal_id = $1 ORDER BY sort_order', [proposal.id]);
    return { project, proposal, optionKey: String(options.rows[0]!.option_key), taskIds: [first.id, second.id] };
  }

  async function submitted() {
    const saved = await quests();
    const [first, second] = saved.taskIds;
    const input = {
      proposalId: saved.proposal.id,
      optionKey: saved.optionKey,
      taskIds: saved.taskIds,
      dependencies: [{ taskId: second!, dependsOnTaskIds: [first!] }],
    };
    const publication = await harness.app.submitTaskPublication('owner', saved.project.id, input);
    return { ...saved, input, publication };
  }

  /** Writes a verdict bound to this submission, in the shape the reviewer saved it. */
  async function saveReview(publicationId: string, verdict: 'PASSED' | 'CHANGES_REQUESTED', evidence: object) {
    const row = await harness.owner.query('SELECT review FROM task_publications WHERE id = $1', [publicationId]);
    const binding = row.rows[0]!.review as Record<string, unknown>;
    const review = {
      requestId: binding.requestId,
      snapshotHash: binding.snapshotHash,
      scope: binding.scope,
      status: verdict,
      startedAt: 1,
      summary: 'The plan text was read.',
      limitations: ['Textual review only.'],
      findings: verdict === 'PASSED' ? [] : [{ taskId: null, category: 'clarity', severity: 'blocking', detail: 'Name the page.' }],
      evidence,
    };
    await harness.owner.query('UPDATE task_publications SET status = $2, review = $3::jsonb WHERE id = $1', [
      publicationId,
      verdict === 'PASSED' ? 'REVIEWED' : 'SUBMITTED',
      JSON.stringify(review),
    ]);
    // A pass also opened the poll to members.
    if (verdict === 'PASSED') {
      await harness.owner.query('UPDATE task_publication_entries SET poll_visible = true WHERE publication_id = $1', [publicationId]);
    }
    return review;
  }

  it('keeps fixture and kind-less passes hidden from ordinary readers under row security', async () => {
    const { project, publication } = await submitted();
    // Asked of the table too: the app's own guard would hide the row even if the policy did not.
    const rowsForReader = () =>
      withActor(appPool(), 'reader', async (tx) => (await tx.query('SELECT id FROM task_publications WHERE id = $1', [publication.id])).rows.length);
    for (const evidence of [{ kind: 'fixture' }, {}]) {
      await saveReview(publication.id, 'PASSED', evidence);
      await expect(harness.app.getTaskPublication(project.slug, publication.id, 'reader')).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect(await rowsForReader()).toBe(0);
    }
    await saveReview(publication.id, 'PASSED', selfReview);
    expect(await rowsForReader()).toBe(1);
  });

  it('still shows readers a saved self-review, through the vote to the published plan', async () => {
    const { project, proposal, optionKey, publication } = await submitted();
    await expect(harness.app.getTaskPublication(project.slug, publication.id, 'reader')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await saveReview(publication.id, 'PASSED', selfReview);
    expect((await harness.app.getTaskPublication(project.slug, publication.id, 'reader')).review.status).toBe('PASSED');
    await harness.app.openVote('owner', proposal.id);
    await harness.app.decideProposal('owner', proposal.id, true, optionKey);
    const plans = await harness.app.listPublishedTaskPlanHeaders(project.slug, 'reader', {});
    expect(plans.plans.map((plan) => plan.id)).toEqual([publication.id]);
    const page = await harness.app.getPublishedTaskPlanTaskPage(project.slug, publication.id, 'reader', {});
    expect(page.display.review.selfReviewModel).toBe('claude-opus-5-5');
    expect((await harness.app.getProjectProgress(project.slug, 'reader')).progress.total).toBe(2);
  });

  it('keeps a saved self-review final over the paid reviewer', async () => {
    const { publication } = await submitted();
    const saved = await saveReview(publication.id, 'CHANGES_REQUESTED', selfReview);
    const paid: TaskPublicationReviewAdapter = {
      mode: 'responses',
      review: async () => {
        throw new Error('the paid reviewer ran over a final self-review');
      },
    };
    const adapters = harness.app.adapters as unknown as Record<string, unknown>;
    adapters.taskPublicationReview = paid;
    try {
      expect((await harness.app.reviewTaskPublication('owner', publication.id)).review).toEqual(saved);
    } finally {
      delete adapters.taskPublicationReview;
    }
  });

  it("keeps a corrected draft's source through saving and submission, whatever the client sends", async () => {
    const { project, proposal, optionKey, taskIds } = await quests();
    const draft = await harness.app.saveTaskPublicationDraft('owner', project.id, {
      proposalId: proposal.id,
      expectedRevision: null,
      plan: { optionKey, waves: [], unassignedTaskIds: taskIds, dependencies: [] },
    });
    const source = { publicationId: 'pub_earlier', requestKey: 'saved-once', requestedTitle: 'Corrected plan' };
    const client = await harness.owner.connect();
    try {
      // A saved draft is frozen against edits, so the history is written past its trigger.
      await client.query('SET session_replication_role = replica');
      await client.query("UPDATE task_publication_drafts SET plan = jsonb_set(plan, '{correctionSource}', $2::jsonb) WHERE proposal_id = $1", [
        proposal.id,
        JSON.stringify(source),
      ]);
    } finally {
      // Closed rather than pooled: this connection has triggers off.
      client.release(true);
    }
    const saved = await harness.app.saveTaskPublicationDraft('owner', project.id, {
      proposalId: proposal.id,
      expectedRevision: draft.revision,
      plan: { ...draft.plan, correctionSource: { ...source, requestKey: 'forged' } } as never,
    });
    expect(saved.plan.correctionSource).toEqual(source);
    await harness.app.submitTaskPublicationDraft('owner', project.id, { proposalId: proposal.id, expectedDraftRevision: saved.revision });
    const kept = await harness.app.getTaskPublicationDraft(project.slug, proposal.id, 'owner');
    expect(kept!.plan.correctionSource).toEqual(source);
  });

  it('shows only the maintainer why a plan was withdrawn, and sends them to a new quest', async () => {
    const { project, proposal, input, publication } = await submitted();
    await saveReview(publication.id, 'CHANGES_REQUESTED', selfReview);
    const inInbox = async () => (await harness.app.listTaskReviewMessages('owner')).items.map((item) => item.publicationId);
    expect(await inInbox()).toContain(publication.id);
    // The database function that withdrew plans is still there; it is the honest way to make one.
    await withActor(appPool(), 'owner', (tx) =>
      tx.query('SELECT * FROM withdraw_task_publication_guarded($1, $2, $3)', [project.id, publication.id, 'Replaced by a newer plan']),
    );
    expect(await harness.app.getTaskPublication(project.slug, publication.id, 'owner')).toMatchObject({
      status: 'WITHDRAWN',
      withdrawn: { by: 'owner', reason: 'Replaced by a newer plan' },
    });
    expect(await inInbox()).not.toContain(publication.id);
    for (const viewer of ['reader', null]) {
      await expect(harness.app.getTaskPublication(project.slug, publication.id, viewer)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
    await expect(harness.app.getScopedProposalView(project.slug, proposal.id, 'reader')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(harness.app.submitTaskPublication('owner', project.id, input)).rejects.toMatchObject({
      code: 'INVALID_STATE',
      message: 'This plan submission was withdrawn. Create a new quest with the same text.',
      details: { nextTool: 'tanduna.quests.create' },
    });
  });
});
