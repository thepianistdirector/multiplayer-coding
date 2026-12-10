import type { TaskRevisionFields } from '@multiplayer/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestApp, testQuery, type TestApp } from './helpers/test-app.js';

const fields = (title: string): TaskRevisionFields => ({
  title, goal: `Goal of ${title}`, body: 'Saved instructions.', acceptanceCriteria: ['Done'],
  repositoryId: null, baseSha: null, allowedPaths: ['src/**'], prohibitedPaths: [], requiredCommands: ['pnpm test'],
  networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: 'pull_request',
});
const everything = { q: '', available: false, limit: 10, offset: 0 };

describe('the public quest board read', () => {
  let app: TestApp;
  const ids: Record<string, string> = {};

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    app = await createTestApp();
    await app.createSeedUser({ id: 'owner', email: 'owner@local.test', username: 'owner', displayName: 'Owner', password: 'password123' });
    let minute = 0;
    for (const [slug, titles] of [['alpha', ['Alpha one', 'Alpha two', 'Alpha three']], ['beta', ['Beta one']]] as const) {
      const project = await app.createSeedProject('owner', { name: slug, slug, tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
      for (const title of titles) {
        vi.setSystemTime(Date.UTC(2026, 11, 10, 12, minute++));
        const task = await app.createTask('owner', project.id, fields(title));
        await app.publishQuest('owner', task.id);
        ids[title] = task.id;
      }
    }
    await testQuery("UPDATE projects SET category = CASE slug WHEN 'beta' THEN 'science' ELSE 'tools' END");
  });
  afterEach(() => vi.useRealTimers());

  const titles = async (query: object = {}) =>
    (await app.searchPublicQuests({ ...everything, ...query })).quests.map((quest) => quest.task.title);

  it('gives every project its first quest before any project’s second', async () => {
    expect(await titles()).toEqual(['Alpha one', 'Beta one', 'Alpha two', 'Alpha three']);
  });

  it('filters by category and size before paging', async () => {
    expect(await titles({ category: 'science' })).toEqual(['Beta one']);
    await app.setQuestGauntletSettings('owner', 'alpha', ids['Alpha three']!, { sizeClass: 'S', maxChangedLines: null, budgetReason: null });
    expect(await titles({ size: 'S', limit: 1 })).toEqual(['Alpha three']);
    expect((await app.searchPublicQuests({ ...everything, limit: 1 })).total).toBe(4);
  });

  it('counts every open quest and names the categories without reading them all', async () => {
    expect(await app.getPublicQuestFacets()).toEqual({ open: 4, categories: ['science', 'tools'] });
  });
});
