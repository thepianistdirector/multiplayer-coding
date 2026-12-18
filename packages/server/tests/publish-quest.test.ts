import { createSeededHistoryApp, type PlanHistoryFixture } from './helpers/history/app.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { connectTestRepository, countRows, testQuery } from './helpers/test-app.js';

const unconnected: TaskRevisionFields = {
  title: 'Add a night theme',
  goal: 'The site is readable at night.',
  body: 'Add a night theme from the same tokens.',
  acceptanceCriteria: ['Every page passes AA contrast at night.'],
  repositoryId: null,
  baseSha: null,
  allowedPaths: ['apps/web/**'],
  prohibitedPaths: [],
  requiredCommands: ['pnpm test'],
  networkPolicy: 'none',
  secretScope: [],
  maxExecutionPermissions: ['workspace-write'],
  expectedArtifactType: 'pull_request',
};

describe('publishing a quest in one step', () => {
  let app: PlanHistoryFixture;
  let projectId: string;
  let fields: TaskRevisionFields;
  beforeEach(async () => {
    app = await createSeededHistoryApp();
    projectId = (await app.getProjectBySlug('neon-colony', 'usr_bob')).id;
    // Every quest here names the project's connected repository, as publication requires.
    fields = { ...unconnected, repositoryId: await connectTestRepository(projectId, 'usr_bob') };
  });

  const draft = () => app.createTask('usr_bob', projectId, fields);
  const boardIds = async () => (await app.searchPublicQuests({ q: '', available: false, limit: 100, offset: 0 })).quests.map((quest) => quest.task.id);

  it('puts a draft on the public board with no poll, plan or review', async () => {
    const task = await draft();
    expect(await boardIds()).not.toContain(task.id);

    await app.publishQuest('usr_bob', task.id);

    const quest = (await app.searchPublicQuests({ q: '', available: false, limit: 100, offset: 0 })).quests.find((item) => item.task.id === task.id);
    expect(quest?.task.publication).toMatchObject({ state: 'PUBLISHED', publicationId: null, dependsOnTaskIds: [] });
    const brief = await app.getTaskWorkBrief('neon-colony', task.id, null);
    expect(brief.markdown).not.toContain('Draft:');
    expect(brief.markdown).not.toContain('poll option');
  });

  it('creates, sizes and publishes a quest in one write', async () => {
    const task = await app.createTask('usr_bob', projectId, fields, { sizeClass: 'S', publish: true });

    expect(await boardIds()).toContain(task.id);
    await expect(testQuery('SELECT size_class FROM quest_gauntlet_settings WHERE task_id = $1', [task.id])).resolves.toEqual([{ size_class: 'S' }]);
  });

  it('saves nothing when the size is refused', async () => {
    const before = await countRows('tasks');

    await expect(app.createTask('usr_bob', projectId, fields, { sizeClass: 'XL' as 'S', publish: true })).rejects.toMatchObject({ code: 'INVALID_INPUT' });

    expect(await countRows('tasks')).toBe(before);
  });

  it('counts toward the project progress, with no plan behind it', async () => {
    const progress = async () => (await app.getProjectProgress('neon-colony', null)).progress;
    const before = await progress();
    const task = await draft();
    expect(await progress()).toEqual(before);

    await app.publishQuest('usr_bob', task.id);
    expect(await progress()).toEqual({ ...before, total: before.total + 1 });

    await app.claimTask('usr_bob', task.id);
    expect(await progress()).toEqual({ ...before, total: before.total + 1, active: before.active + 1 });

    await app.markQuestDone('usr_bob', task.id, 7);
    const finished = { ...before, total: before.total + 1, done: before.done + 1 };
    expect(await progress()).toEqual(finished);
    const [card] = await app.listPublicProjectCards([projectId]);
    expect(card?.progress.progress).toEqual(finished);
  });

  it('tells the maintainer what to do with a quest left in an old plan that never finished review', async () => {
    const task = await draft();
    const poll = await app.createProposal('usr_bob', projectId, 'Plan poll', 'Choose.');
    await app.submitTaskPublication('usr_bob', projectId, { proposalId: poll.id, optionKey: 'yes', taskIds: [task.id] });

    // Nothing in the app can withdraw a plan any more, so the message must not ask for it.
    await expect(app.publishQuest('usr_bob', task.id)).rejects.toMatchObject({
      code: 'INVALID_STATE',
      message: 'This quest is in an old plan that never finished review, so it cannot be published. Create a new quest with the same text.',
    });
  });

  it('publishes once however often it is asked', async () => {
    const task = await draft();
    await app.publishQuest('usr_bob', task.id);
    await expect(app.publishQuest('usr_bob', task.id)).resolves.toMatchObject({ id: task.id, status: 'READY' });
    expect((await boardIds()).filter((id) => id === task.id)).toHaveLength(1);
  });

  it('refuses someone who cannot create quests, and leaves it a draft', async () => {
    const task = await draft();
    await expect(app.publishQuest('usr_observer', task.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await boardIds()).not.toContain(task.id);
  });

  it('lets a member claim the published quest', async () => {
    const task = await draft();
    await app.publishQuest('usr_bob', task.id);
    const invite = await app.inviteToProject('usr_bob', projectId, 'alice@local.test', 'MEMBER');
    await app.acceptInvite('usr_alice', invite.token);
    await expect(app.claimTask('usr_alice', task.id)).resolves.toMatchObject({ status: 'CLAIMED' });
  });

  it('freezes the fence and the proof commands, and the text once claimed', async () => {
    const task = await draft();
    await app.publishQuest('usr_bob', task.id);
    await expect(app.updateTask('usr_bob', task.id, { ...fields, allowedPaths: ['**'] })).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });
    await expect(app.updateTask('usr_bob', task.id, { ...fields, goal: 'Readable in the dark.' })).resolves.toMatchObject({
      revision: 2,
    });
    await app.claimTask('usr_bob', task.id);
    await expect(app.updateTask('usr_bob', task.id, { ...fields, goal: 'Something else.' })).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });
  });

  it('keeps the model instructions fixed once published, and says why', async () => {
    const task = await draft();
    await app.publishQuest('usr_bob', task.id);
    const instructions = { allowed: [{ provider: 'openai', model: 'gpt-6-astra', minEffort: 'high' as const }], note: 'Use high effort.' };
    await expect(app.setTaskModelRequirement('usr_bob', task.id, instructions)).rejects.toMatchObject({
      code: 'INVALID_STATE',
      message: expect.stringContaining('A published quest can change only'),
    });
  });

  it('closes like any published quest', async () => {
    const task = await draft();
    await app.publishQuest('usr_bob', task.id);
    await app.closeQuest('usr_bob', 'neon-colony', {
      taskId: task.id,
      expected: { revisionId: task.revisionId, revisionHash: task.revisionHash, status: 'READY', modelRequirement: null },
      reason: 'Done elsewhere.',
    });
    expect(await boardIds()).not.toContain(task.id);
  });
});
