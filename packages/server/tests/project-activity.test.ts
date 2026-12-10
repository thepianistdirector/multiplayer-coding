import type { TaskRevisionFields } from '@multiplayer/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSeededTestApp, type TestApp } from './helpers/test-app.js';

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

describe('recent activity on a public project card', () => {
  let app: TestApp;
  let projectId: string;
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(START);
    app = await createSeededTestApp();
    projectId = (await app.getProjectBySlug('neon-colony', 'usr_bob')).id;
  });
  afterEach(() => vi.useRealTimers());

  const activity = async () => (await app.listPublicProjectCards([projectId]))[0]!.activity;

  it('is empty until a quest is published, so a draft never shows', async () => {
    await app.createTask('usr_bob', projectId, { ...fields, title: 'Unannounced work' });
    expect(await activity()).toBeNull();
  });

  it('names the latest thing that happened to a published quest', async () => {
    const task = await app.createTask('usr_bob', projectId, fields);
    await app.publishQuest('usr_bob', task.id);
    expect(await activity()).toEqual({ kind: 'added', questTitle: fields.title, at: START });

    vi.setSystemTime(START + HOUR);
    await app.claimTask('usr_alice', task.id);
    expect(await activity()).toEqual({ kind: 'claimed', questTitle: fields.title, at: START + HOUR });

    vi.setSystemTime(START + 2 * HOUR);
    await app.markQuestDone('usr_bob', task.id, 7);
    // Marking done ends the claim, so the merge is both the newest and the last thing left.
    expect(await activity()).toEqual({ kind: 'merged', questTitle: fields.title, at: START + 2 * HOUR });
  });
});
