import { beforeEach, describe, expect, it } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { seedApp } from '../src/seed.js';
import { connectTestRepository, countRows, createTestApp, testQuery, type TestApp } from './helpers/test-app.js';

// The Gauntlet only treats a pull request as a quest's when the quest names the Tanduna connection of the
// repository it was opened in. A quest published without it sits on the board and can never pass.
const fields = (repositoryId: string | null): TaskRevisionFields => ({
  title: 'Parse empty files', goal: 'An empty file parses.', body: 'Saved instructions.',
  acceptanceCriteria: ['An empty file returns an empty document'], repositoryId, baseSha: null,
  allowedPaths: ['src/**'], prohibitedPaths: [], requiredCommands: ['pnpm test'], networkPolicy: 'none',
  secretScope: [], maxExecutionPermissions: [], expectedArtifactType: 'pull_request',
});

const MISSING = { code: 'INVALID_STATE', details: { reason: 'repository-missing' } };
const MISMATCH = { code: 'INVALID_INPUT', details: { reason: 'repository-mismatch', argument: 'fields.repositoryId', nextTool: 'tanduna.projects.get' } };

describe('a quest is published only with the project\'s connected repository', () => {
  let app: TestApp;
  let projectId: string;
  let otherId: string;
  beforeEach(async () => {
    app = await createTestApp();
    await app.createSeedUser({ id: 'owner', email: 'owner@local.test', username: 'owner', displayName: 'Owner', password: 'password123' });
    const project = (slug: string) => app.createSeedProject('owner', { name: slug, slug, tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
    projectId = (await project('parser')).id;
    otherId = (await project('other')).id;
  });

  const board = async () => (await app.searchPublicQuests({ q: '', available: false, limit: 100, offset: 0 })).quests.map((quest) => quest.task.id);
  const saved = async (taskId: string) => (await app.getScopedTask('parser', taskId, 'owner')).task;
  const state = async (taskId: string) => (await testQuery<{ state: string }>('SELECT state FROM task_publication_entries WHERE task_id = $1', [taskId]))[0]?.state;
  /** What the Gauntlet reads for this quest. */
  const gauntletRepository = async (taskId: string) =>
    (await testQuery<{ context: { repositoryId: string | null } }>('SELECT gauntlet_quest_context($1) AS context', [taskId]))[0]?.context.repositoryId;

  it('refuses to create and publish in one write when no repository is connected, and saves nothing', async () => {
    const before = await countRows('tasks');
    await expect(app.createTask('owner', projectId, fields(null), { publish: true })).rejects.toMatchObject(MISSING);
    expect(await countRows('tasks')).toBe(before);
    expect(await board()).toEqual([]);
  });

  it('still saves a draft with no repository connected and none named', async () => {
    const draft = await app.createTask('owner', projectId, fields(null));
    expect(await state(draft.id)).toBe('DRAFT');
    expect((await saved(draft.id)).fields.repositoryId).toBeNull();
  });

  it('refuses to publish a draft while no repository is connected, and leaves it the same draft', async () => {
    const draft = await app.createTask('owner', projectId, fields(null));
    await expect(app.publishQuest('owner', draft.id)).rejects.toMatchObject(MISSING);
    expect(await state(draft.id)).toBe('DRAFT');
    expect(await saved(draft.id)).toMatchObject({ revision: 1, revisionHash: draft.revisionHash, fields: { repositoryId: null } });
    expect(await board()).toEqual([]);
  });

  it('names the connected repository on a quest created and published with none', async () => {
    const connectionId = await connectTestRepository(projectId, 'owner');
    const quest = await app.createTask('owner', projectId, fields(null), { publish: true });
    expect(quest.fields.repositoryId).toBe(connectionId);
    expect((await saved(quest.id)).fields.repositoryId).toBe(connectionId);
    expect(await gauntletRepository(quest.id)).toBe(connectionId);
    expect(await board()).toEqual([quest.id]);
  });

  it('names the connected repository when a draft saved without one is published later', async () => {
    const draft = await app.createTask('owner', projectId, fields(null));
    const connectionId = await connectTestRepository(projectId, 'owner');
    const published = await app.publishQuest('owner', draft.id);
    expect(published).toMatchObject({ id: draft.id, revision: 2, fields: { repositoryId: connectionId } });
    expect(published.revisionHash).not.toBe(draft.revisionHash);
    expect(await saved(draft.id)).toMatchObject({ revision: 2, revisionHash: published.revisionHash, fields: { repositoryId: connectionId } });
    expect(await gauntletRepository(draft.id)).toBe(connectionId);
    expect(await board()).toEqual([draft.id]);
  });

  it('keeps the revision of a draft that already names the connected repository', async () => {
    const connectionId = await connectTestRepository(projectId, 'owner');
    const draft = await app.createTask('owner', projectId, fields(connectionId));
    await expect(app.publishQuest('owner', draft.id)).resolves.toMatchObject({ revision: 1, revisionHash: draft.revisionHash });
    expect(await board()).toEqual([draft.id]);
  });

  it('refuses a GitHub repository ID or another project\'s connection, at creation and at draft-to-live', async () => {
    await connectTestRepository(projectId, 'owner');
    const elsewhere = await connectTestRepository(otherId, 'owner');
    const before = await countRows('tasks');
    for (const wrong of ['123456789', elsewhere]) {
      await expect(app.createTask('owner', projectId, fields(wrong), { publish: true })).rejects.toMatchObject(MISMATCH);
    }
    expect(await countRows('tasks')).toBe(before);

    const draft = await app.createTask('owner', projectId, fields('123456789'));
    await expect(app.publishQuest('owner', draft.id)).rejects.toMatchObject(MISMATCH);
    expect(await state(draft.id)).toBe('DRAFT');
    expect(await saved(draft.id)).toMatchObject({ revision: 1, fields: { repositoryId: '123456789' } });
    expect(await board()).toEqual([]);

    // The maintainer corrects the draft and publishes it.
    await app.updateTask('owner', draft.id, fields(null), 1);
    await expect(app.publishQuest('owner', draft.id)).resolves.toMatchObject({ id: draft.id });
    expect(await board()).toEqual([draft.id]);
  });

  it('gives every demo project a connected repository, so the seeded data can publish', async () => {
    const seeded = await seedApp(await createTestApp());
    const orbital = await seeded.getProjectBySlug('orbital-maps', 'usr_bob');
    const connection = await seeded.getProjectRepositoryConnection('orbital-maps', 'usr_bob');
    const quest = await seeded.createTask('usr_bob', orbital.id, fields(null), { publish: true });
    expect(quest.fields.repositoryId).toBe(connection?.id);

    // The seeded draft names its project's repository and is published as it is.
    const [draft] = (await seeded.listProjectTasks('neon-colony', 'usr_bob')).tasks;
    await expect(seeded.publishQuest('usr_bob', draft!.id)).resolves.toMatchObject({ revision: 1 });
  });

  it('changes nothing when a published quest is published again', async () => {
    await connectTestRepository(projectId, 'owner');
    const quest = await app.createTask('owner', projectId, fields(null), { publish: true });
    await expect(app.publishQuest('owner', quest.id)).resolves.toMatchObject({ revision: quest.revision, revisionHash: quest.revisionHash });
  });
});
