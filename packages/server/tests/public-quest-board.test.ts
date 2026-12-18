import type { TaskRevisionFields } from '@multiplayer/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectTestRepository, createTestApp, testQuery, type TestApp } from './helpers/test-app.js';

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
      await connectTestRepository(project.id, 'owner');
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

  it('searches literal commands and allowed paths before paging and never joins adjacent entries', async () => {
    const project = await app.getProjectBySlug('alpha', 'owner');
    const task = await app.createTask('owner', project.id, {
      ...fields('Keep the parser fast'),
      requiredCommands: ['pnpm check', 'pnpm exec vitest run report_100%.test.ts'],
      allowedPaths: ['src/parser/**', 'bench/run[1].ts'],
      prohibitedPaths: ['internal-only/**'],
    });
    await app.publishQuest('owner', task.id);
    await app.setQuestGauntletSettings('owner', 'alpha', task.id, { sizeClass: 'S', maxChangedLines: null, budgetReason: null });

    const found = await app.searchPublicQuests({ ...everything, q: 'PNPM', available: true, offset: 4, limit: 1 });
    expect(found.total).toBe(5);
    expect(found.quests.map((q) => q.task.id)).toEqual([task.id]);
    for (const q of ['VITEST', 'report_100%', 'Bench/run[1].ts']) {
      expect(await titles({ q, available: true, size: 'S', category: 'tools' })).toEqual(['Keep the parser fast']);
      expect(await titles({ q, category: 'science' })).toEqual([]);
      expect(await titles({ q, size: 'L' })).toEqual([]);
    }
    for (const q of ['report_1%.test', 'check pnpm', 'check", "pnpm', 'internal-only', 'Saved instructions.']) {
      expect(await titles({ q })).toEqual([]);
    }
  });

  it('treats a missing or non-list legacy field as empty, just like the quest summary', async () => {
    const project = await app.getProjectBySlug('alpha', 'owner');
    const task = await app.createTask('owner', project.id, fields('Legacy import'));
    await testQuery(
      `UPDATE tasks SET fields = fields || '{"requiredCommands":null,"allowedPaths":[{"hidden":true},"still-valid.txt"]}'::jsonb WHERE id=$1`,
      [task.id],
    );
    await testQuery("UPDATE task_publication_entries SET state='LEGACY_UNREVIEWED' WHERE task_id=$1", [task.id]);
    expect(await titles({ q: 'Legacy import' })).toEqual(['Legacy import']);
    expect(await titles({ q: 'hidden' })).toEqual([]);
    expect(await titles({ q: 'still-valid.txt' })).toEqual(['Legacy import']);
    expect(await titles({ q: 'pnpm' })).toEqual(['Alpha one', 'Beta one', 'Alpha two', 'Alpha three']);
  });

  it('does not match a command on a draft or on a private project', async () => {
    const publicProject = await app.getProjectBySlug('alpha', 'owner');
    const hidden = await app.createSeedProject('owner', { name: 'Secret', slug: 'secret', tagline: 'Fixture', descriptionMarkdown: '', visibility: 'PRIVATE', kind: 'OPEN_SOURCE' });
    await connectTestRepository(hidden.id, 'owner');
    const recipe = { ...fields('Check spelling'), requiredCommands: ['testwords check'], allowedPaths: ['hiddenwords.md'] };
    await app.createTask('owner', publicProject.id, recipe);
    const task = await app.createTask('owner', hidden.id, recipe);
    await app.publishQuest('owner', task.id);
    for (const q of ['testwords', 'hiddenwords.md']) {
      const found = await app.searchPublicQuests({ ...everything, q });
      expect(found).toEqual({ total: 0, quests: [] });
    }
  });

  it('counts every open quest and names the categories without reading them all', async () => {
    expect(await app.getPublicQuestFacets()).toEqual({ open: 4, categories: ['science', 'tools'] });
  });
});
