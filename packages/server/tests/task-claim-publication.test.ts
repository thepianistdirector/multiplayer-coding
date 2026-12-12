import { createHistoryApp, type PlanHistoryFixture } from './helpers/history/app.js';
import { preparePublicationReadFixture } from './helpers/publication-read-fixture.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import type { TaskPublicationReviewAdapter } from './helpers/history/review.js';
import { ownerTestPool } from './helpers/test-app.js';

const fields: TaskRevisionFields = {
  title: 'Ordinary claim publication fixture', goal: 'Explain the change', body: 'Saved fixture instructions',
  acceptanceCriteria: ['Instructions remain unchanged'], repositoryId: null, baseSha: null,
  allowedPaths: [], prohibitedPaths: [], requiredCommands: [], networkPolicy: 'none',
  secretScope: [], maxExecutionPermissions: [], expectedArtifactType: null,
};

// Provider-shaped local transcript tests product state only; no actual provider is called.
const reviewer: TaskPublicationReviewAdapter = {
  mode: 'responses',
  async review(request) {
    return { requestId: request.requestId, snapshotHash: request.snapshotHash,
      scope: 'TEXTUAL_PREPUBLICATION_REVIEW', status: 'PASSED', startedAt: 1,
      summary: 'Synthetic fixture', limitations: ['No provider called'], findings: [],
      evidence: { kind: 'provider', responseId: 'fixture', requestedModel: 'fixture', model: 'fixture',
        providerCreatedAtSeconds: 1, receivedAt: 2, usage: null } };
  },
};

describe('ordinary task claim publication state', () => {
  let app: PlanHistoryFixture;
  let projectId: string;
  beforeEach(async () => {
    app = await createHistoryApp();
    await app.createSeedUser({ id: 'owner', email: 'owner@local.test', username: 'owner', displayName: 'Owner', password: 'password123' });
    const project = await app.createSeedProject('owner', { name: 'Claim publication', slug: 'claim-publication', tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
    projectId = project.id;
    await app.createSeedUser({ id: 'member', email: 'member@local.test', username: 'member', displayName: 'Member', password: 'password123' });
    await app.joinCommunity('member', projectId);
  });

  it.each(['DRAFT', 'SUBMITTED'])('rejects maintainer claims of %s tasks without changing claim state', async (state) => {
    const task = await app.createTask('owner', projectId, fields);
    if (state === 'SUBMITTED') {
      const poll = await app.createProposal('owner', projectId, 'Fixture poll', 'Saved context');
      await app.submitTaskPublication('owner', projectId, { proposalId: poll.id, optionKey: 'yes', taskIds: [task.id] });
    }
    const before = structuredClone((await app.getScopedTask('claim-publication', task.id, 'owner')).task);
    expect((await app.getScopedTask('claim-publication', task.id, 'owner')).available).toBe(false);
    await expect(app.claimTask('owner', task.id, 'Start work')).rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect((await app.getScopedTask('claim-publication', task.id, 'owner')).task).toEqual(before);
  });

  it('keeps a reviewed but unapproved task unclaimable and preserves published claim and release', async () => {
    const task = await app.createTask('owner', projectId, fields);
    await preparePublicationReadFixture(app, { id: projectId }, [task]);
    const preparedFields = structuredClone(task.fields);
    const poll = await app.createProposal('owner', projectId, 'Fixture reviewed poll', 'Saved context');
    const publication = await app.submitTaskPublication('owner', projectId, { proposalId: poll.id, optionKey: 'yes', taskIds: [task.id] });
    Object.assign(app.adapters, { taskPublicationReview: reviewer });
    
    await app.reviewTaskPublication('owner', publication.id);
    await expect(app.claimTask('owner', task.id)).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await app.openVote('owner', poll.id);
    await app.decideProposal('owner', poll.id, true, 'yes');
    const claimed = await app.claimTask('member', task.id, 'Ordinary published claim');
    expect(claimed.claim?.userId).toBe('member');
    expect(claimed.status).toBe('CLAIMED');
    expect((await app.claimTask('member', task.id)).claim).toEqual(claimed.claim);
    const released = await app.releaseTaskClaim('member', task.id);
    expect(released).toMatchObject({ status: 'READY', claim: null });
    expect((await app.getScopedTask('claim-publication', task.id, 'owner')).task.fields).toEqual(preparedFields);
    expect((await app.getTaskPublication('claim-publication', publication.id, 'owner')).request).toEqual(publication.request);
  });

  it.each(['DONE', 'CANCELLED'])('keeps a published quest unavailable until its prerequisite is %s', async (closed) => {
    const first = await app.createTask('owner', projectId, { ...fields, title: 'Prerequisite quest' });
    const second = await app.createTask('owner', projectId, { ...fields, title: 'Dependent quest' });
    await preparePublicationReadFixture(app, { id: projectId }, [first, second]);
    const poll = await app.createProposal('owner', projectId, 'Fixture ordered poll', 'Saved context');
    const publication = await app.submitTaskPublication('owner', projectId, {
      proposalId: poll.id, optionKey: 'yes', taskIds: [first.id, second.id],
      dependencies: [{ taskId: second.id, dependsOnTaskIds: [first.id] }],
    });
    Object.assign(app.adapters, { taskPublicationReview: reviewer });
    
    await app.reviewTaskPublication('owner', publication.id);
    await app.openVote('owner', poll.id);
    await app.decideProposal('owner', poll.id, true, 'yes');
    const available = async () => (await app.listProjectTaskPage('claim-publication', 'member', { available: true })).tasks.map((task) => task.id);
    const everywhere = async () => (await app.searchPublicQuests({ q: '', available: true, limit: 25, offset: 0 })).quests.map((quest) => quest.task.id);
    const board = async () => {
      const result = await app.searchPublicQuests({ q: '', available: false, limit: 25, offset: 0 });
      const project = await app.listProjectTaskPage('claim-publication', 'member');
      const flags = Object.fromEntries(project.tasks.map((task) => [task.id, task.available]));
      expect(project.totals.available).toBe(Object.values(flags).filter(Boolean).length);
      expect(flags).toEqual(Object.fromEntries(result.quests.map(({ task }) => [task.id, task.available])));
      const overview = await app.listPublicProjectOverview('claim-publication', null);
      expect(overview.availableTaskIds).toBeDefined();
      expect(overview.availableTaskIds.sort()).toEqual(
        project.tasks.filter((task) => task.available).map((task) => task.id).sort(),
      );
      return flags;
    };
    const detail = () => app.getScopedTask('claim-publication', second.id, 'member');
    const waiting = await detail();
    expect(waiting.available).toBe(false);
    expect(await available()).toEqual([first.id]);
    expect(await everywhere()).toEqual([first.id]);
    expect(await board()).toEqual({ [first.id]: true, [second.id]: false });
    await expect(app.claimTask('member', second.id)).rejects.toMatchObject({ code: 'INVALID_STATE', message: expect.stringContaining(first.id) });
    expect((await app.getScopedTask('claim-publication', second.id, 'owner')).task.claim).toBeNull();
    await ownerTestPool()!.query('UPDATE tasks SET status = $2 WHERE id = $1', [first.id, closed]);
    expect(await detail()).toMatchObject({ available: true, task: { status: waiting.task.status, revision: waiting.task.revision } });
    expect((await app.getScopedTask('claim-publication', first.id, 'member')).available).toBe(false);
    expect(await available()).toEqual([second.id]);
    expect(await everywhere()).toEqual([second.id]);
    expect(await board()).toEqual({ [second.id]: true });
    expect((await app.claimTask('member', second.id)).status).toBe('CLAIMED');
    expect((await detail()).available).toBe(false);
    expect(await board()).toEqual({ [second.id]: false });
  });

  it('preserves explicit legacy-unreviewed claim and release without a review', async () => {
    const task = await app.createTask('owner', projectId, fields);
    // Model a pre-publication legacy row, not an ordinary newly created task.
    await ownerTestPool()!.query("UPDATE task_publication_entries SET state = 'LEGACY_UNREVIEWED' WHERE task_id = $1", [task.id]);
    expect((await app.getScopedTask('claim-publication', task.id, null)).available).toBe(true);
    expect((await app.claimTask('member', task.id)).status).toBe('CLAIMED');
    expect(await app.releaseTaskClaim('member', task.id)).toMatchObject({ status: 'READY', claim: null });
  });
});
