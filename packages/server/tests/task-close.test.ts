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

describe('closing an open quest without a replacement plan', () => {
  let app: TestApp;
  let projectId: string;
  beforeEach(async () => {
    app = await createTestApp();
    await app.createSeedUser({ id: 'owner', email: 'owner@local.test', username: 'owner', displayName: 'Owner', password: 'password123' });
    projectId = (await app.createSeedProject('owner', { name: 'Close quests', slug: 'close-quests', tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' })).id;
    await app.createSeedUser({ id: 'member', email: 'member@local.test', username: 'member', displayName: 'Member', password: 'password123' });
    await app.joinCommunity('member', projectId);
    Object.assign(app.adapters, { taskPublicationReview: reviewer });
    if (app instanceof MultiplayerApp) registerTaskPublicationPersistence(app, async () => {});
  });

  async function submit(title: string, titles: string[]) {
    const tasks = [];
    for (const name of titles) tasks.push(await app.createTask('owner', projectId, fields(name)));
    await preparePublicationReadFixture(app, { id: projectId }, tasks);
    const poll = await app.createProposal('owner', projectId, title, 'Saved context');
    const publication = await app.submitTaskPublication('owner', projectId, { proposalId: poll.id, optionKey: 'yes', taskIds: tasks.map((task) => task.id) });
    return { poll, publication, tasks };
  }
  async function publish(title: string, titles: string[]) {
    const { poll, publication, tasks } = await submit(title, titles);
    await app.reviewTaskPublication('owner', publication.id);
    await app.openVote('owner', poll.id);
    await app.decideProposal('owner', poll.id, true, 'yes');
    const saved: Task[] = [];
    for (const task of tasks) saved.push(structuredClone((await app.getScopedTask('close-quests', task.id, 'owner')).task));
    return { poll, publication, tasks: saved };
  }
  const pledge = (taskId: string, runnerId: string) => ({
    taskId, runnerId, adapter: 'simulated' as const, capabilityLabel: 'close-test', maxDurationMs: 60_000, maxAttempts: 1,
    autoStart: true, workspaceWrite: true, networkPolicy: 'none' as const, signature: 'fixture-signature',
  });
  const expected = (task: Task) => ({ revisionId: task.revisionId, revisionHash: task.revisionHash, status: task.status as 'BACKLOG' | 'READY', modelRequirement: task.modelRequirement });

  it('closes an open published quest with a reason; it leaves the board and can never be claimed, edited or moved', async () => {
    const plan = await publish('Parser plan', ['Built elsewhere', 'Still open']);
    const quest = plan.tasks[0]!;
    const input = { taskId: quest.id, expected: expected(quest), reason: 'Already built in #131' };
    const closed = await app.closeQuest('owner', 'close-quests', input);
    expect(closed.status).toBe('CANCELLED');
    expect(closed.supersession).toMatchObject({ kind: 'closed', reason: 'Already built in #131', previousStatus: quest.status, taskRevisionId: quest.revisionId, createdBy: 'owner' });
    expect(await app.closeQuest('owner', 'close-quests', input)).toEqual(closed);
    await expect(app.closeQuest('owner', 'close-quests', { ...input, reason: 'Another reason' })).rejects.toMatchObject({ code: 'CONFLICT' });

    const next = await publish('Second plan', ['Replacement quest']);
    await expect(app.supersedeLegacyTask('owner', 'close-quests', { taskId: quest.id, expected: expected(quest), replacementPublicationId: next.publication.id, reason: 'Move it' }))
      .rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(app.claimTask('member', quest.id, 'Starting')).rejects.toThrow();
    await app.grantBuilder('owner', projectId, 'member');
    const runner = await app.pairRunner('member', { name: 'Close runner', ownership: 'PERSONAL', publicKey: 'public-key' });
    await expect(app.offerPledge('member', pledge(quest.id, runner.id))).rejects.toMatchObject({ code: 'INVALID_STATE' });
    await expect(app.updateTask('owner', quest.id, { ...quest.fields, title: 'Reopened' }, closed.revision)).rejects.toThrow();

    const stored = (await app.getScopedTask('close-quests', quest.id, 'member')).task;
    expect(stored).toMatchObject({ status: 'CANCELLED', title: 'Built elsewhere', supersession: { kind: 'closed', reason: 'Already built in #131' } });
    expect(stored.claim ?? null).toBeNull();
    const board = (await app.listPublicQuests()).map((item) => item.task.id);
    expect(board).not.toContain(quest.id);
    expect(board).toContain(plan.tasks[1]!.id);

    const brief = (await app.getTaskWorkBrief('close-quests', quest.id, null)).markdown;
    expect(brief).toContain('### Closed by a maintainer');
    expect(brief).toContain('Already built in #131');
    expect(brief).not.toContain('Replacement plan');

    const page = await app.getPublishedTaskPlanTaskPage('close-quests', plan.publication.id, 'member');
    expect(page.currentTasks).toEqual([
      { taskId: quest.id, status: 'CANCELLED', editedTitle: null, movedTo: null },
      { taskId: plan.tasks[1]!.id, status: plan.tasks[1]!.status, editedTitle: null, movedTo: null },
    ]);
    expect((await app.getTaskPublication('close-quests', plan.publication.id, 'owner')).request).toEqual(plan.publication.request);
  });

  it('refuses non-managers, claimed, stale, moved and unpublished quests', async () => {
    const plan = await publish('Parser plan', ['Claimed quest', 'Open quest', 'Moved quest']);
    const [claimedQuest, open, movedQuest] = plan.tasks as [Task, Task, Task];
    await expect(app.closeQuest('member', 'close-quests', { taskId: open.id, expected: expected(open), reason: 'Not mine' }))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });

    await app.claimTask('member', claimedQuest.id, 'Starting');
    await expect(app.closeQuest('owner', 'close-quests', { taskId: claimedQuest.id, expected: expected(claimedQuest), reason: 'Stale read' }))
      .rejects.toMatchObject({ code: 'CONFLICT' });
    const claimed = (await app.getScopedTask('close-quests', claimedQuest.id, 'owner')).task;
    await expect(app.closeQuest('owner', 'close-quests', { taskId: claimed.id, expected: { ...expected(claimed), status: 'READY' }, reason: 'Claimed' }))
      .rejects.toMatchObject({ code: 'CONFLICT' });
    expect(claimed.status).toBe('CLAIMED');

    await app.updateTask('owner', open.id, { ...open.fields, title: 'Open quest, edited' }, open.revision);
    await expect(app.closeQuest('owner', 'close-quests', { taskId: open.id, expected: expected(open), reason: 'Stale read' }))
      .rejects.toMatchObject({ code: 'CONFLICT' });

    const next = await publish('Second plan', ['Replacement quest']);
    await app.supersedeLegacyTask('owner', 'close-quests', { taskId: movedQuest.id, expected: expected(movedQuest), replacementPublicationId: next.publication.id, reason: 'Moved' });
    await expect(app.closeQuest('owner', 'close-quests', { taskId: movedQuest.id, expected: expected(movedQuest), reason: 'Close it' }))
      .rejects.toMatchObject({ code: 'CONFLICT' });

    // A pledge offered first blocks the close; a close first blocks the pledge (above).
    const pledged = (await publish('Pledged plan', ['Pledged quest'])).tasks[0]!;
    await app.grantBuilder('owner', projectId, 'member');
    const runner = await app.pairRunner('member', { name: 'Close runner', ownership: 'PERSONAL', publicKey: 'public-key' });
    await app.offerPledge('member', pledge(pledged.id, runner.id));
    await expect(app.closeQuest('owner', 'close-quests', { taskId: pledged.id, expected: expected(pledged), reason: 'Pledged' }))
      .rejects.toMatchObject({ code: 'INVALID_STATE' });

    const pending = await submit('Pending plan', ['Under review']);
    const underReview = (await app.getScopedTask('close-quests', pending.tasks[0]!.id, 'owner')).task;
    await expect(app.closeQuest('owner', 'close-quests', { taskId: underReview.id, expected: expected(underReview), reason: 'Not published' }))
      .rejects.toMatchObject({ code: 'INVALID_STATE' });
    expect((await app.getScopedTask('close-quests', underReview.id, 'owner')).task.supersession ?? null).toBeNull();
  });
});
