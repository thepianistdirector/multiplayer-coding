import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GAUNTLET_DEFAULT_SIZE_CLASS, GAUNTLET_SIZE_BUDGETS, type TaskRevisionFields } from '@multiplayer/domain';
import { connectTestRepository, createTestApp, testQuery, type TestApp } from '../../../packages/server/tests/helpers/test-app';
import { QuestBoard } from '../components/tanduna/QuestBoard';
import { boardForDisplay, loadQuestBoard, questFilterHref, readQuestFilters, type QuestBoardFilters } from '../lib/quest-board';

// TD-211: contributors filter the public board by the quest's Gauntlet size class. A quest with no saved
// rules has the default class, the one its own page states.
const SLUG = 'sized-quests';
const fields = (title: string): TaskRevisionFields => ({
  title, goal: `Goal of ${title}`, body: 'Saved instructions.', acceptanceCriteria: ['Done'],
  repositoryId: null, baseSha: null, allowedPaths: ['src/**'], prohibitedPaths: [], requiredCommands: ['pnpm test'],
  networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: 'pull_request',
});
const none: QuestBoardFilters = { q: '', category: '', unclaimed: false, size: '', page: 1 };

describe('quest board size filter', () => {
  let app: TestApp;
  const ids: Record<'small' | 'medium' | 'large' | 'unsized', string> = { small: '', medium: '', large: '', unsized: '' };

  beforeAll(() => vi.stubGlobal('React', React));
  beforeEach(async () => {
    app = await createTestApp();
    await app.createSeedUser({ id: 'owner', email: 'owner@local.test', username: 'owner', displayName: 'Owner', password: 'password123' });
    const project = await app.createSeedProject('owner', { name: 'Sized quests', slug: SLUG, tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
    await connectTestRepository(project.id, 'owner');
    for (const name of Object.keys(ids) as (keyof typeof ids)[]) {
      const task = await app.createTask('owner', project.id, fields(`Quest ${name}`));
      ids[name] = task.id;
      await testQuery("UPDATE task_publication_entries SET state = 'LEGACY_UNREVIEWED' WHERE task_id = $1", [task.id]);
    }
    for (const [name, sizeClass] of [['small', 'S'], ['medium', 'M'], ['large', 'L']] as const) {
      await app.setQuestGauntletSettings('owner', SLUG, ids[name], { sizeClass, maxChangedLines: null, budgetReason: null });
    }
  });

  it('returns each quest size class from the server query, the default when no Gauntlet rules are saved', async () => {
    const { quests } = await app.searchPublicQuests({ q: '', available: false, limit: 48, offset: 0 });
    const sizes = Object.fromEntries(quests.map((quest) => [quest.task.id, quest.sizeClass]));
    expect(sizes).toEqual({ [ids.small]: 'S', [ids.medium]: 'M', [ids.large]: 'L', [ids.unsized]: GAUNTLET_DEFAULT_SIZE_CLASS });
  });

  it('includes exclusions in the preview even when the saved allowance covers the repository', async () => {
    const project = await app.getPublicProject(SLUG, 'owner');
    const task = await app.createTask('owner', project.id, {
      ...fields('Change any example'), allowedPaths: ['**'], prohibitedPaths: ['vendor/**', 'docs/locked.md'],
    });
    await app.publishQuest('owner', task.id);
    const filters = { ...none, q: 'Change any example' };
    const board = await loadQuestBoard(app, filters);
    expect(board.quests).toHaveLength(1);
    const html = renderToStaticMarkup(createElement(QuestBoard, { viewer: null, board: boardForDisplay(board), filters }));
    expect(html).not.toContain('Whole repo');
    expect(html).toContain('2 exclusions');
    const preview = html.match(/<details[^>]*data-preview[^>]*>([\s\S]*?)<\/details>/)?.[1];
    expect(preview).toContain('Excluded files');
    expect(preview).toContain('vendor/**');
    expect(preview).toContain('docs/locked.md');
  });

  it('filters by size, and shows a quest without saved rules under the default size', async () => {
    const ofSize = async (size: QuestBoardFilters['size']) => (await loadQuestBoard(app, { ...none, size })).quests.map((entry) => entry.task.id).sort();
    const expected = { S: [ids.small], M: [ids.medium], L: [ids.large] };
    expected[GAUNTLET_DEFAULT_SIZE_CLASS].push(ids.unsized);
    expect(await ofSize('')).toEqual(Object.values(ids).sort());
    for (const size of ['S', 'M', 'L'] as const) expect(await ofSize(size), size).toEqual(expected[size].sort());
  });

  it('shows on the card of a quest without saved rules the size its own page states', async () => {
    const detail = await app.getQuestGauntlet(SLUG, ids.unsized, null);
    expect(detail).toMatchObject({ isDefault: true, budget: GAUNTLET_SIZE_BUDGETS[GAUNTLET_DEFAULT_SIZE_CLASS], settings: { sizeClass: GAUNTLET_DEFAULT_SIZE_CLASS } });
    const filters = { ...none, q: 'Quest unsized', size: detail.settings.sizeClass };
    const board = await loadQuestBoard(app, filters);
    expect(board.quests.map((entry) => entry.task.id)).toEqual([ids.unsized]);
    const html = renderToStaticMarkup(createElement(QuestBoard, { viewer: null, board: boardForDisplay(board), filters }));
    expect(html).toContain('1 of 4 open quests');
    expect(html).toMatch(new RegExp(`<span [^>]*>Size ${detail.settings.sizeClass}</span>`));
  });

  it('keeps the size in the URL and updates the counts on the board', async () => {
    expect(readQuestFilters({ size: 'l' }).size).toBe('L');
    expect(readQuestFilters({ size: 'XL' }).size).toBe('');
    expect(questFilterHref({ ...none, category: 'tools' }, { size: 'S' })).toBe('/quests?category=tools&size=S');
    expect(questFilterHref({ ...none, size: 'S' }, { unclaimed: true })).toBe('/quests?open=1&size=S');
    expect(questFilterHref({ ...none, size: 'S' }, { size: '' })).toBe('/quests');

    const render = async (filters: QuestBoardFilters) =>
      renderToStaticMarkup(createElement(QuestBoard, { viewer: null, board: boardForDisplay(await loadQuestBoard(app, filters)), filters }));
    const all = await render(none);
    expect(all).toContain('4 open quests');
    for (const size of ['S', 'M', 'L']) expect(all).toContain(`href="/quests?size=${size}"`);
    expect(all).toMatch(/<a [^>]*aria-label="All sizes"[^>]*aria-current="true"/);

    const small = await render({ ...none, size: 'S' });
    expect(small).toContain('1 of 4 open quests');
    expect(small).toMatch(/<a [^>]*aria-label="Size S"[^>]*aria-current="true"/);
    expect(small).toContain('name="size" value="S"');
    expect(small).toMatch(/<span [^>]*>Size S<\/span>/);
    expect(small).not.toContain('Quest unsized');
  });
});
