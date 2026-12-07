import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { TaskSummary } from '@multiplayer/server';
import { QuestBoard } from '../components/tanduna/QuestBoard';
import { QUEST_PAGE_SIZE, categoryLabel, filterQuests, loadQuestBoard, questFilterHref, readQuestFilters, type QuestBoardEntry } from '../lib/quest-board';

function task(over: Partial<TaskSummary> & { id: string; title: string }): TaskSummary {
  return {
    status: 'READY',
    revision: 1,
    revisionHash: 'h',
    projectId: 'p',
    acceptanceCriteria: ['One', 'Two'],
    goal: 'Make the cut',
    requiredCommands: [],
    allowedPaths: ['**'],
    claim: null,
    modelRequirement: null,
    ...over,
  };
}
const entry = (slug: string, name: string, category: string, t: TaskSummary): QuestBoardEntry => ({ project: { slug, name, category }, task: t });

const entries = [
  entry('motion-foundry', 'Motion Foundry', 'creative-tools', task({ id: 't1', title: 'Export the timeline to WebM', requiredCommands: ['pnpm test'], allowedPaths: ['src/export/**', 'docs/**'] })),
  entry('motion-foundry', 'Motion Foundry', 'creative-tools', task({ id: 't2', title: 'Build the first editing timeline', claim: { userId: 'u', displayName: 'Rae', claimedAt: 1, note: null } })),
  entry('grid-horizons', 'Grid Horizons', 'science', task({ id: 't3', title: 'Load the reference grid', goal: 'A reproducible baseline' })),
  entry('grid-horizons', 'Grid Horizons', 'science', task({ id: 't4', title: 'Shipped already', status: 'DONE' })),
];

describe('quest board filters', () => {
  it('drops closed quests, puts unclaimed first and filters by category, claim and text', () => {
    const none = { q: '', category: '', unclaimed: false, all: false };
    expect(filterQuests(entries, none).map((e) => e.task.id)).toEqual(['t3', 't1', 't2']);
    expect(filterQuests(entries, { ...none, category: 'science' }).map((e) => e.task.id)).toEqual(['t3']);
    expect(filterQuests(entries, { ...none, unclaimed: true }).map((e) => e.task.id)).toEqual(['t3', 't1']);
    expect(filterQuests(entries, { ...none, q: 'baseline' }).map((e) => e.task.id)).toEqual(['t3']);
    expect(filterQuests(entries, { ...none, q: 'motion' }).map((e) => e.task.id)).toEqual(['t1', 't2']);
  });

  it('reads and writes filter URLs', () => {
    const filters = readQuestFilters({ q: ' webm ', category: 'science', open: '1' });
    expect(filters).toEqual({ q: 'webm', category: 'science', unclaimed: true, all: false });
    expect(questFilterHref({ ...filters, all: true }, { unclaimed: false })).toBe('/quests?q=webm&category=science');
    expect(questFilterHref(filters, { all: true })).toBe('/quests?q=webm&category=science&open=1&all=1');
    expect(categoryLabel('creative-tools')).toBe('Creative tools');
    expect(questFilterHref(filters, { category: '' })).toBe('/quests?q=webm&open=1');
    expect(questFilterHref({ q: '', category: '', unclaimed: false, all: false }, {})).toBe('/quests');
  });
});

describe('quest board markup', () => {
  // Components compile to classic React.createElement calls under this config.
  beforeAll(() => vi.stubGlobal('React', React));
  const render = (quests: QuestBoardEntry[], total: number, filters = { q: '', category: '', unclaimed: false, all: false }) =>
    renderToStaticMarkup(createElement(QuestBoard, { viewer: null, board: { quests, categories: ['creative-tools', 'science'], total }, filters }));

  it('shows each quest contract from saved fields and links to the public quest and its brief', () => {
    const html = render(filterQuests(entries, { q: '', category: '', unclaimed: false, all: false }), 3);
    expect(html).toContain('href="/projects/motion-foundry/tasks/t1"');
    expect(html).toContain('href="/p/motion-foundry/tasks/t1/brief"');
    expect(html).toContain('2 criteria');
    expect(html).toContain('1 proof command');
    expect(html).toContain('src/export/** +1');
    expect(html).toContain('Manual proof');
    expect(html).toContain('Whole repo');
    expect(html).toContain('Claimed · Rae');
    expect(html).toContain('3 open quests');
    expect(html).not.toContain('Shipped already');
  });

  it('shows the first page and a link to the rest', () => {
    const many = Array.from({ length: QUEST_PAGE_SIZE + 2 }, (_, i) => entry('p', 'P', 'science', task({ id: `m${i}`, title: `Quest ${i}` })));
    const html = render(many, many.length);
    expect(html.match(/href="\/projects\/p\/tasks\/m\d+"/g)).toHaveLength(QUEST_PAGE_SIZE);
    expect(html).toContain(`Show all ${QUEST_PAGE_SIZE + 2}`);
    expect(html).toContain('href="/quests?all=1"');
    const all = renderToStaticMarkup(createElement(QuestBoard, { viewer: null, board: { quests: many, categories: [], total: many.length }, filters: { q: '', category: '', unclaimed: false, all: true } }));
    expect(all.match(/href="\/projects\/p\/tasks\/m\d+"/g)).toHaveLength(QUEST_PAGE_SIZE + 2);
    expect(all).not.toContain('Show all');
  });

  it('tells an empty filter result from an empty board', () => {
    expect(render([], 3, { q: 'zzz', category: '', unclaimed: false, all: false })).toContain('No quest matches.');
    expect(render([], 0)).toContain('No open quests yet.');
  });
});

describe('quest board loader', () => {
  it('reads every page of every public project as an anonymous reader, whoever is signed in', async () => {
    const project = { slug: 'motion-foundry', name: 'Motion Foundry', category: 'creative-tools', visibility: 'PUBLIC', kind: 'OPEN_SOURCE' };
    const pages: Record<string, { tasks: TaskSummary[]; page: { nextCursor: string | null } }> = {
      first: { tasks: [task({ id: 't1', title: 'One' })], page: { nextCursor: 'c2' } },
      c2: { tasks: [task({ id: 't2', title: 'Two' })], page: { nextCursor: null } },
    };
    const searchProjects = vi.fn(async () => [project]);
    const listProjectTaskPage = vi.fn(async (_slug: string, _viewer: string | null, input?: { cursor?: string }) => pages[input?.cursor ?? 'first']!);
    const app = { searchProjects, listProjectTaskPage } as never;
    const board = await loadQuestBoard(app, { q: '', category: '', unclaimed: false, all: true });
    expect(board.quests.map((entry) => entry.task.id).sort()).toEqual(['t1', 't2']);
    expect(board.total).toBe(2);
    // A maintainer's own drafts must never reach the public board, so the viewer is never passed on.
    expect(searchProjects).toHaveBeenCalledWith(null, '');
    for (const call of listProjectTaskPage.mock.calls) expect(call[1]).toBeNull();
  });
});
