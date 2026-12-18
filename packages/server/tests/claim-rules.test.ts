import type { TaskRevisionFields } from '@multiplayer/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectTestRepository, createSeededTestApp, testQuery, type TestApp } from './helpers/test-app.js';

const fields: TaskRevisionFields = {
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

const HOUR = 3_600_000;
const START = Date.UTC(2026, 11, 10, 12);

describe('claiming a quest', () => {
  let app: TestApp;
  let projectId: string;
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(START);
    app = await createSeededTestApp();
    projectId = (await app.getProjectBySlug('neon-colony', 'usr_bob')).id;
    await connectTestRepository(projectId, 'usr_bob');
  });
  afterEach(() => vi.useRealTimers());

  const quest = async (title = fields.title) => {
    const task = await app.createTask('usr_bob', projectId, { ...fields, title });
    await app.publishQuest('usr_bob', task.id);
    return task;
  };
  const holder = async (taskId: string) => (await app.getScopedTask('neon-colony', taskId, 'usr_bob')).task.claim?.userId ?? null;
  const roleOf = async (userId: string) =>
    (await testQuery<{ role: string }>('SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2', [projectId, userId]))[0]?.role;

  it('joins a public project the moment someone claims, with no invitation', async () => {
    const task = await quest();
    expect(await roleOf('usr_alice')).toBeUndefined();

    await expect(app.claimTask('usr_alice', task.id)).resolves.toMatchObject({ status: 'CLAIMED' });

    expect(await roleOf('usr_alice')).toBe('MEMBER');
  });

  it('does not join anyone whose claim is refused', async () => {
    const task = await quest();
    await app.claimTask('usr_bob', task.id);

    await expect(app.claimTask('usr_alice', task.id)).rejects.toMatchObject({ code: 'INVALID_STATE' });

    expect(await roleOf('usr_alice')).toBeUndefined();
  });

  it('holds at most three claims per person in a project', async () => {
    const [one, two, three, four] = [await quest('One'), await quest('Two'), await quest('Three'), await quest('Four')];
    for (const task of [one!, two!, three!]) await app.claimTask('usr_alice', task.id);

    await expect(app.claimTask('usr_alice', four!.id)).rejects.toMatchObject({
      code: 'INVALID_STATE',
      message: expect.stringContaining('three quests'),
    });

    await app.releaseTaskClaim('usr_alice', one!.id);
    await expect(app.claimTask('usr_alice', four!.id)).resolves.toMatchObject({ status: 'CLAIMED' });
  });

  it('frees a claim 48 hours after it was made', async () => {
    const task = await quest();
    await app.claimTask('usr_alice', task.id);

    vi.setSystemTime(START + 47 * HOUR);
    await expect(app.releaseExpiredClaims()).resolves.toBe(0);
    expect(await holder(task.id)).toBe('usr_alice');

    vi.setSystemTime(START + 49 * HOUR);
    await expect(app.releaseExpiredClaims()).resolves.toBe(1);
    expect(await holder(task.id)).toBeNull();
    expect((await app.searchPublicQuests({ q: '', available: false, limit: 100, offset: 0 })).quests.find((item) => item.task.id === task.id)?.task.status).toBe('READY');
  });

  it('lets someone else take an expired claim without waiting for the sweep', async () => {
    const task = await quest();
    await app.claimTask('usr_alice', task.id);

    vi.setSystemTime(START + 49 * HOUR);
    await expect(app.claimTask('usr_bob', task.id)).resolves.toMatchObject({ status: 'CLAIMED' });
    expect(await holder(task.id)).toBe('usr_bob');
  });

  it('lets a maintainer mark a quest done with the pull request that merged it', async () => {
    const task = await quest();
    await app.claimTask('usr_alice', task.id);

    await expect(app.markQuestDone('usr_alice', task.id, 12)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(app.markQuestDone('usr_bob', task.id, 12)).resolves.toMatchObject({ status: 'DONE', claim: null });

    expect((await app.searchPublicQuests({ q: '', available: false, limit: 100, offset: 0 })).quests.map((item) => item.task.id)).not.toContain(task.id);
    // Asking again changes nothing.
    await expect(app.markQuestDone('usr_bob', task.id, 12)).resolves.toMatchObject({ status: 'DONE' });
  });
});
