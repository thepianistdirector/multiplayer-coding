import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import { MultiplayerApp } from '@multiplayer/server';
import { preparePublicationReadFixture } from '../../../packages/server/tests/helpers/publication-read-fixture';
import { createTestApp, ownerTestPool, type TestApp } from '../../../packages/server/tests/helpers/test-app';
import { QuestBoard } from '../components/tanduna/QuestBoard';
import { loadQuestBoard, questFilterHref, readQuestFilters, type QuestBoardFilters } from '../lib/quest-board';

// TD-211: contributors filter the public board by the quest's saved Gauntlet size class.
// createTestApp runs on the file store, and on Postgres when TEST_PG=1.
const SLUG = 'sized-quests';
const fields = (title: string): TaskRevisionFields => ({
  title, goal: `Goal of ${title}`, body: 'Saved instructions.', acceptanceCriteria: ['Done'],
  repositoryId: null, baseSha: null, allowedPaths: ['src/**'], prohibitedPaths: [], requiredCommands: ['pnpm test'],
  networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: 'pull_request',
});
const none: QuestBoardFilters = { q: '', category: '', unclaimed: false, size: '', all: false };

describe('quest board size filter', () => {
  let app: TestApp;
  const ids: Record<'small' | 'medium' | 'large' | 'unsized', string> = { small: '', medium: '', large: '', unsized: '' };

  beforeAll(() => vi.stubGlobal('React', React));
  beforeEach(async () => {
    app = await createTestApp();
    await app.createSeedUser({ id: 'owner', email: 'owner@local.test', username: 'owner', displayName: 'Owner', password: 'password123' });
    const project = await app.createSeedProject('owner', { name: 'Sized quests', slug: SLUG, tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' });
    const tasks = [];
    for (const name of Object.keys(ids) as (keyof typeof ids)[]) {
      const task = await app.createTask('owner', project.id, fields(`Quest ${name}`));
      ids[name] = task.id;
      tasks.push(task);
    }
    await preparePublicationReadFixture(app, { id: project.id }, tasks);
    for (const task of tasks) {
      if (app instanceof MultiplayerApp) app.db.taskPublicationEntries.find((entry) => entry.taskId === task.id)!.state = 'LEGACY_UNREVIEWED';
      else await ownerTestPool()!.query("UPDATE task_publication_entries SET state = 'LEGACY_UNREVIEWED' WHERE task_id = $1", [task.id]);
    }
    for (const [name, sizeClass] of [['small', 'S'], ['medium', 'M'], ['large', 'L']] as const) {
      await app.setQuestGauntletSettings('owner', SLUG, ids[name], { sizeClass, maxChangedLines: null, budgetReason: null });
    }
  });

  it('returns each quest size class from the server query, null when no Gauntlet rules are saved', async () => {
    const sizes = Object.fromEntries((await app.listPublicQuests()).map((quest) => [quest.task.id, quest.sizeClass]));
    expect(sizes).toEqual({ [ids.small]: 'S', [ids.medium]: 'M', [ids.large]: 'L', [ids.unsized]: null });
  });

  it('filters by size, and shows quests without saved rules only under All', async () => {
    const ofSize = async (size: QuestBoardFilters['size']) => (await loadQuestBoard(app, { ...none, size })).quests.map((entry) => entry.task.id).sort();
    expect(await ofSize('')).toEqual(Object.values(ids).sort());
    expect(await ofSize('S')).toEqual([ids.small]);
    expect(await ofSize('M')).toEqual([ids.medium]);
    expect(await ofSize('L')).toEqual([ids.large]);
  });

  it('keeps the size in the URL and updates the counts on the board', async () => {
    expect(readQuestFilters({ size: 'l' }).size).toBe('L');
    expect(readQuestFilters({ size: 'XL' }).size).toBe('');
    expect(questFilterHref({ ...none, category: 'tools' }, { size: 'S' })).toBe('/quests?category=tools&size=S');
    expect(questFilterHref({ ...none, size: 'S' }, { unclaimed: true })).toBe('/quests?open=1&size=S');
    expect(questFilterHref({ ...none, size: 'S' }, { size: '' })).toBe('/quests');

    const render = async (filters: QuestBoardFilters) =>
      renderToStaticMarkup(createElement(QuestBoard, { viewer: null, board: await loadQuestBoard(app, filters), filters }));
    const all = await render(none);
    expect(all).toContain('4 open quests');
    for (const size of ['S', 'M', 'L']) expect(all).toContain(`href="/quests?size=${size}"`);
    expect(all).toMatch(/<a [^>]*aria-label="All sizes"[^>]*aria-current="true"/);

    const small = await render({ ...none, size: 'S' });
    expect(small).toContain('1 of 4 open quests');
    expect(small).toMatch(/<a [^>]*aria-label="Size S"[^>]*aria-current="true"/);
    expect(small).toContain('name="size" value="S"');
    expect(small).toContain('Size S');
    expect(small).not.toContain('Quest unsized');
  });
});
