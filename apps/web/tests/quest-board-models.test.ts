import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TaskRevisionFields } from '@multiplayer/domain';
import type { TaskModelRequirement } from '@multiplayer/server';
import { connectTestRepository, createTestApp, type TestApp } from '../../../packages/server/tests/helpers/test-app';
import { QuestBoard } from '../components/tanduna/QuestBoard';
import { QUEST_PAGE_SIZE, boardForDisplay, loadQuestBoard, type QuestBoardFilters } from '../lib/quest-board';

// TL-C02: the board preview shows the maintainer's saved model instructions, read by the query the
// board already runs. Only each option's provider, model and minimum effort reach the client.
const SLUG = 'model-quests';
const fields = (title: string): TaskRevisionFields => ({
  title, goal: `Goal of ${title}`, body: 'Saved instructions.', acceptanceCriteria: ['Done'],
  repositoryId: null, baseSha: null, allowedPaths: ['src/**'], prohibitedPaths: [], requiredCommands: ['pnpm test'],
  networkPolicy: 'none', secretScope: [], maxExecutionPermissions: [], expectedArtifactType: 'pull_request',
});
const none: QuestBoardFilters = { q: '', category: '', unclaimed: false, size: '', page: 1 };
const usual: TaskModelRequirement = {
  allowed: [
    { provider: 'anthropic', model: 'claude-opus-5', minEffort: 'high' },
    { provider: 'openai', model: 'gpt-6-astra', minEffort: null },
  ],
  note: 'Planning note: compare against the private tracker.',
};
// The longest identifiers a maintainer can save: 40 and 80 characters with nowhere to break.
const longest: TaskModelRequirement = {
  allowed: [{ provider: `provider-${'p'.repeat(31)}`, model: `model-${'m'.repeat(74)}`, minEffort: 'xhigh' }],
  note: null,
};

describe('quest board model instructions', () => {
  let app: TestApp;
  let projectId: string;

  beforeAll(() => vi.stubGlobal('React', React));
  beforeEach(async () => {
    app = await createTestApp();
    await app.createSeedUser({ id: 'owner', email: 'owner@local.test', username: 'owner', displayName: 'Owner', password: 'password123' });
    projectId = (await app.createSeedProject('owner', { name: 'Model quests', slug: SLUG, tagline: 'Fixture', descriptionMarkdown: 'Fixture', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' })).id;
    await connectTestRepository(projectId, 'owner');
  });

  async function publish(title: string, requirement: TaskModelRequirement | null): Promise<string> {
    const task = await app.createTask('owner', projectId, fields(title));
    if (requirement) await app.setTaskModelRequirement('owner', task.id, requirement);
    await app.publishQuest('owner', task.id);
    return task.id;
  }
  const saved = async () =>
    Object.fromEntries((await app.searchPublicQuests({ q: '', available: false, limit: QUEST_PAGE_SIZE, offset: 0 })).quests.map((quest) => [quest.task.title, quest.task.modelRequirement]));

  it('shows a signed-out visitor the saved instructions in the preview and leaves the saved values as they were', async () => {
    await publish('Quest usual', usual);
    await publish('Quest longest', longest);
    await publish('Quest plain', null);
    const before = await saved();
    expect(before).toEqual({ 'Quest usual': usual, 'Quest longest': longest, 'Quest plain': null });

    const html = renderToStaticMarkup(createElement(QuestBoard, { viewer: null, board: boardForDisplay(await loadQuestBoard(app, none)), filters: none }));
    const preview = (title: string) => html.split('<h2').find((ticket) => ticket.includes(`>${title}</a>`))!.split('<details')[1]!;
    expect(preview('Quest usual')).toContain('Model instructions');
    expect(preview('Quest usual')).toContain('Claude Opus 5');
    expect(preview('Quest usual')).toContain('Anthropic · effort high or higher');
    expect(preview('Quest usual')).toContain('GPT-6 Astra');
    expect(preview('Quest usual')).toMatch(/>OpenAI<\/span>/);
    expect(preview('Quest longest')).toContain(longest.allowed[0]!.model);
    expect(preview('Quest longest')).toContain(`${longest.allowed[0]!.provider} · effort xhigh or higher`);
    expect(preview('Quest plain')).not.toContain('Model instructions');
    expect(html).not.toContain('Planning note');
    expect(await saved()).toEqual(before);
  });

  it('adds to a full page of 48 tickets only the option fields of the quests that carry instructions', async () => {
    for (let i = 0; i < QUEST_PAGE_SIZE; i += 1) await publish(`Quest ${String(i).padStart(2, '0')}`, i % 2 ? null : i % 4 ? longest : usual);
    const display = boardForDisplay(await loadQuestBoard(app, none));
    expect(display.quests).toHaveLength(QUEST_PAGE_SIZE);
    const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
    const without = { ...display, quests: display.quests.map((quest) => ({ ...quest, task: { ...quest.task, allowedModels: undefined } })) };
    const options = display.quests.flatMap((quest) => (quest.task.allowedModels ? [quest.task.allowedModels] : []));
    expect(options).toHaveLength(QUEST_PAGE_SIZE / 2);
    expect(options).toEqual(expect.arrayContaining([usual.allowed, longest.allowed]));
    // Each instructed ticket costs its key and its options, and nothing else rides along.
    expect(bytes(display) - bytes(without)).toBe(options.reduce((sum, allowed) => sum + bytes(allowed) + ',"allowedModels":'.length, 0));
    expect(JSON.stringify(display)).not.toMatch(/note|Planning|planning|revision|userId/);
  });
});
