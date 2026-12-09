import { beforeEach, describe, expect, it } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { MultiplayerApp } from '../src/app.js';
import type { Task } from '../src/models.js';
import { registerTaskPublicationPersistence } from '../src/task-publication-file-persistence.js';
import type { TaskPublicationReviewAdapter } from '../src/task-publication-review.js';
import { preparePublicationReadFixture } from './helpers/publication-read-fixture.js';
import { createTestApp, type TestApp } from './helpers/test-app.js';

const fields = (title: string): TaskRevisionFields => ({
  title, goal: 'Handle empty input', body: 'Return an empty list for empty input.',
  acceptanceCriteria: ['Empty input returns []'], repositoryId: null, baseSha: null,
  allowedPaths: [], prohibitedPaths: [], requiredCommands: [], networkPolicy: 'none',
  secretScope: [], maxExecutionPermissions: [], expectedArtifactType: null,
});

// Local transcript: tests product state only; no provider is called.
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

describe('re-planning published quests', () => {
  let app: TestApp;
  let projectId: string;
  beforeEach(async () => {
    app = await createTestApp();
    await app.createSeedUser({ id: 'owner', email: 'owner@local.test', username: 'owner', displayName: 'Owner', password: 'password123' });
    projectId = (await app.createSeedProject('owner', { name: 'Replan quests', slug: 'replan-quests', tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' })).id;
    await app.createSeedUser({ id: 'member', email: 'member@local.test', username: 'member', displayName: 'Member', password: 'password123' });
    await app.joinCommunity('member', projectId);
    Object.assign(app.adapters, { taskPublicationReview: reviewer });
    if (app instanceof MultiplayerApp) registerTaskPublicationPersistence(app, async () => {});
  });

  async function publish(title: string, titles: string[]) {
    const tasks = [];
    for (const name of titles) tasks.push(await app.createTask('owner', projectId, fields(name)));
    await preparePublicationReadFixture(app, { id: projectId }, tasks);
    const poll = await app.createProposal('owner', projectId, title, 'Saved context');
    const publication = await app.submitTaskPublication('owner', projectId, { proposalId: poll.id, optionKey: 'yes', taskIds: tasks.map((task) => task.id) });
    await app.reviewTaskPublication('owner', publication.id);
    await app.openVote('owner', poll.id);
    await app.decideProposal('owner', poll.id, true, 'yes');
    const saved: Task[] = [];
    for (const task of tasks) saved.push(structuredClone((await app.getScopedTask('replan-quests', task.id, 'owner')).task));
    return { poll, publication, tasks: saved };
  }
  const expected = (task: Task) => ({ revisionId: task.revisionId, revisionHash: task.revisionHash, status: task.status as 'BACKLOG' | 'READY', modelRequirement: task.modelRequirement });

  it('moves an open published quest to a newer published plan and the old plan shows where it went', async () => {
    const old = await publish('First parser plan', ['Old parser quest', 'Kept quest']);
    const next = await publish('Second parser plan', ['New parser quest']);
    const input = { taskId: old.tasks[0]!.id, expected: expected(old.tasks[0]!), replacementPublicationId: next.publication.id, reason: 'Split into the second plan' };
    const moved = await app.supersedeLegacyTask('owner', 'replan-quests', input);
    expect(moved.status).toBe('CANCELLED');
    expect(moved.supersession).toMatchObject({ replacementPublicationId: next.publication.id, replacementProposalId: next.poll.id, replacementPlanTitle: 'Second parser plan', previousStatus: old.tasks[0]!.status });
    expect(await app.supersedeLegacyTask('owner', 'replan-quests', input)).toEqual(moved);
    await expect(app.supersedeLegacyTask('owner', 'replan-quests', { ...input, reason: 'Another reason' })).rejects.toMatchObject({ code: 'CONFLICT' });

    const page = await app.getPublishedTaskPlanTaskPage('replan-quests', old.publication.id, 'member');
    expect(page.currentTasks).toEqual([
      { taskId: old.tasks[0]!.id, status: 'CANCELLED', editedTitle: null, movedTo: { proposalId: next.poll.id, title: 'Second parser plan' } },
      { taskId: old.tasks[1]!.id, status: old.tasks[1]!.status, editedTitle: null, movedTo: null },
    ]);
    expect((await app.getTaskPublication('replan-quests', old.publication.id, 'owner')).request).toEqual(old.publication.request);
  });

  it('never moves a claimed quest, a stale read or a quest into its own plan', async () => {
    const old = await publish('First parser plan', ['Claimed quest', 'Open quest']);
    const next = await publish('Second parser plan', ['New parser quest']);
    await app.claimTask('member', old.tasks[0]!.id, 'Starting');
    // The claim changed the quest's status, so the read the caller holds is stale; it is never moved.
    await expect(app.supersedeLegacyTask('owner', 'replan-quests', { taskId: old.tasks[0]!.id, expected: expected(old.tasks[0]!), replacementPublicationId: next.publication.id, reason: 'Move it' }))
      .rejects.toMatchObject({ code: 'CONFLICT' });
    const open = old.tasks[1]!;
    await expect(app.supersedeLegacyTask('owner', 'replan-quests', { taskId: open.id, expected: expected(open), replacementPublicationId: old.publication.id, reason: 'Same plan' }))
      .rejects.toMatchObject({ code: 'INVALID_STATE' });
    await app.updateTask('owner', open.id, { ...open.fields, title: 'Open quest, edited' }, open.revision);
    await expect(app.supersedeLegacyTask('owner', 'replan-quests', { taskId: open.id, expected: expected(open), replacementPublicationId: next.publication.id, reason: 'Stale read' }))
      .rejects.toMatchObject({ code: 'CONFLICT' });
    const claimed = (await app.getScopedTask('replan-quests', old.tasks[0]!.id, 'owner')).task;
    expect(claimed.status).toBe('CLAIMED');
    expect(claimed.supersession ?? null).toBeNull();
  });
});
