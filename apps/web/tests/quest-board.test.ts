import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { TaskSummary } from '@multiplayer/server';
import { QuestBoard } from '../components/tanduna/QuestBoard';
import { boardForDisplay, categoryLabel, countOpenQuests, loadQuestBoard, openQuestCount, questFilterHref, readQuestFilters, type QuestBoard as Board, type QuestBoardEntry, type QuestBoardFilters } from '../lib/quest-board';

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
const entry = (slug: string, name: string, category: string, t: TaskSummary): QuestBoardEntry => ({ project: { slug, name, category }, task: { ...t, available: !t.claim }, prohibitedPaths: [], sizeClass: null });

const entries = [
  entry('motion-foundry', 'Motion Foundry', 'creative-tools', task({ id: 't1', title: 'Export the timeline to WebM', requiredCommands: ['pnpm test'], allowedPaths: ['src/export/**', 'docs/**'] })),
  entry('motion-foundry', 'Motion Foundry', 'creative-tools', task({ id: 't2', title: 'Build the first editing timeline', claim: { userId: 'u', displayName: 'Rae', claimedAt: 1, note: null } })),
  entry('grid-horizons', 'Grid Horizons', 'science', task({ id: 't3', title: 'Load the reference grid', goal: 'A reproducible baseline' })),
];
const none: QuestBoardFilters = { q: '', category: '', unclaimed: false, size: '', page: 1 };
const board = (over: Partial<Board> = {}): Board => ({
  quests: entries, categories: ['creative-tools', 'science'], open: entries.length, matching: entries.length, page: 1, pages: 1, ...over,
});

describe('quest board filters', () => {
  it('reads and writes filter URLs', () => {
    const filters = readQuestFilters({ q: ' webm ', category: 'science', open: '1' });
    expect(filters).toEqual({ q: 'webm', category: 'science', unclaimed: true, size: '', page: 1 });
    expect(readQuestFilters({ page: '3' }).page).toBe(3);
    for (const page of ['0', '-2', 'abc', '2.5', '']) expect(readQuestFilters({ page }).page).toBe(1);
    // A filter change starts again from the first page.
    expect(questFilterHref({ ...filters, page: 3 }, { unclaimed: false })).toBe('/quests?q=webm&category=science');
    expect(questFilterHref(filters, { page: 2 })).toBe('/quests?q=webm&category=science&open=1&page=2');
    expect(categoryLabel('creative-tools')).toBe('Creative tools');
    // A category made only of separators still has a name to show and to click.
    expect(categoryLabel('---')).toBe('---');
    expect(questFilterHref(filters, { category: '' })).toBe('/quests?q=webm&open=1');
    expect(questFilterHref(none, {})).toBe('/quests');
  });
});

describe('quest board markup', () => {
  // Components compile to classic React.createElement calls under this config.
  beforeAll(() => vi.stubGlobal('React', React));
  const render = (over: Partial<Board> = {}, filters: QuestBoardFilters = none) =>
    renderToStaticMarkup(createElement(QuestBoard, { viewer: null, board: boardForDisplay(board(over)), filters }));

  it('shows each quest contract from saved fields and links to the public quest and its brief', () => {
    const html = render();
    expect(html).toContain('href="/projects/motion-foundry/quests/t1"');
    expect(html).toContain('href="/projects/motion-foundry/quests/t1/brief"');
    expect(html).toContain('2 criteria');
    expect(html).toContain('1 proof command');
    expect(html).toContain('src/export/** +1');
    expect(html).toContain('Manual check');
    expect(html).toContain('Whole repo');
    expect(html).toContain('Claimed · Rae');
    expect(html).toContain('3 open quests');
    expect(html).toContain('Ready to claim');
  });

  it('keeps the essentials in the row and the full instructions inside its preview', () => {
    const html = render({ quests: [{ ...entries[0]!, sizeClass: 'M' }] });
    const ticket = html.split('<h2').at(-1)!;
    const [row, details] = ticket.split('<details');
    expect(row).toContain('Export the timeline to WebM');
    expect(row).toContain('Ready to claim');
    expect(row).toContain('Size M');
    expect(row).toContain('/quests/t1/brief');
    expect(row).not.toContain('2 criteria');
    expect(row).not.toContain('src/export/**');
    expect(details).toContain('Make the cut');
    expect(details).toContain('2 criteria');
    expect(details).toContain('1 proof command');
    expect(details).toContain('src/export/**');
    expect(details).toContain('pnpm test');
  });

  it('lets people inspect the saved criteria and proof before leaving their filtered results', () => {
    const html = render({}, { ...none, size: 'S', q: 'timeline' });
    expect(html).toContain('href="/quests?q=timeline&amp;open=1&amp;size=S"');
    const preview = html.match(/<details[^>]*data-preview[^>]*>([\s\S]*?)<\/details>/)?.[1];
    expect(preview).toContain('One');
    expect(preview).toContain('Two');
    expect(preview).toContain('pnpm test');
    expect(preview).toContain('docs/**');
    expect(preview).toContain('href="/projects/motion-foundry/quests/t1"');
  });

  it('keeps size and category removable separately, preserving search and readiness', () => {
    const html = render({}, { ...none, size: 'S', category: 'creative-tools', unclaimed: true, q: 'export' });
    const applied = html.match(/<nav[^>]*aria-label="Applied filters"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
    expect(applied).toContain('aria-label="Remove size S"');
    expect(applied).toContain('href="/quests?q=export&amp;category=creative-tools&amp;open=1"');
    expect(applied).toContain('aria-label="Remove category Creative tools"');
    expect(applied).toContain('href="/quests?q=export&amp;open=1&amp;size=S"');
    expect(html).toContain('placeholder="Search quests"');
  });

  it('offers a direct route to small, ready quests that keeps the current search and category', () => {
    const html = render({}, { ...none, q: 'pnpm', category: 'creative-tools', page: 3 });
    expect(html).toContain('href="/quests?q=pnpm&amp;category=creative-tools&amp;open=1&amp;size=S"');
    expect(html).toContain('Small, ready quests');
    expect(html).toContain('aria-describedby="quest-search-hint"');
    expect(html).toContain('allowed file or proof command');
    expect(render({}, { ...none, unclaimed: true, size: 'S' })).not.toContain('Small, ready quests');
  });

  it('shows the matched part of the command or path without requiring the preview to open', () => {
    const result = entry('editor', 'Editor', 'tools', task({
      id: 'test', title: 'Export files', allowedPaths: ['src/**', 'docs/readme.md'],
      requiredCommands: ['pnpm lint', 'pnpm exec ViteST run <example>'],
    }));
    function summary(q: string) {
      return render({ quests: [result] }, { ...none, q }).split('<details').at(-2)?.split('<h2').at(-1);
    }
    expect(summary('vitest')).toContain('<mark>ViteST</mark> run &lt;example&gt;');
    expect(summary('README.md')).toContain('docs/<mark>readme.md</mark>');
    expect(summary('**')).toContain('src/<mark>**</mark>');
    expect(summary('.*')).not.toContain('<mark>');
    expect(summary('Export')).not.toContain('<mark>');
    expect(summary('editor')).not.toContain('<mark>');
    expect(summary('')).not.toContain('<mark>');
    const long = { ...result, task: { ...result.task, goal: 'First sentence. '.repeat(60) + 'Finish with a panorama.' } };
    const context = render({ quests: [long] }, { ...none, q: 'panorama' });
    expect(context).toContain('Finish with a <mark>panorama</mark>.');
    expect(context).not.toContain('First sentence. '.repeat(10));
  });

  it('distinguishes two unclaimed tickets with the same saved READY status', () => {
    const waiting = { ...entries[0]!, task: { ...entries[0]!.task, available: false } };
    const html = render({ quests: [waiting, entries[1]!, entries[2]!] });
    const tickets = html.split('<h2').slice(1);
    expect(tickets[0]).toContain('>Waiting<');
    expect(tickets[0]).not.toContain('>Open<');
    expect(tickets[0]).toContain('/quests/t1/brief');
    expect(tickets[1]).toContain('Claimed · Rae');
    expect(tickets[2]).toContain('>Ready to claim<');
  });

  it('links to the pages before and after this one, and to none when there is only one', () => {
    const html = render({ open: 600, matching: 600, page: 2, pages: 13 }, { ...none, page: 2 });
    expect(html).toContain('600 open quests');
    expect(html).toContain('Page 2 of 13');
    expect(html).toMatch(/<a [^>]*rel="prev"[^>]*href="\/quests"|<a [^>]*href="\/quests"[^>]*rel="prev"/);
    expect(html).toContain('href="/quests?page=3"');
    expect(render()).not.toContain('Page 1 of');
    expect(render({ open: 600, matching: 600, page: 13, pages: 13 })).not.toContain('rel="next"');
  });

  it('tells an empty filter result from an empty board', () => {
    const empty = render({ quests: [], matching: 0 }, { ...none, q: 'zzz' });
    expect(empty).toContain('No quest matches.');
    expect(empty.match(/>Clear filters</g)).toHaveLength(1);
    const waiting = render({ quests: [], matching: 0 }, { ...none, unclaimed: true });
    expect(waiting).toContain('No quests ready to claim.');
    expect(waiting).toMatch(/href="\/quests"[^>]*>View all open quests</);
    expect(waiting).not.toContain('Try another word');
    const noWork = { quests: [], open: 0, matching: 0, categories: [] };
    expect(render(noWork)).toContain('No open quests yet.');
    expect(render(noWork, { ...none, q: 'zzz' })).toContain('Clear filters');
  });
});

describe('quest board loader', () => {
  const server = (matching: number, open = matching) => ({
    searchPublicQuests: vi.fn(async ({ offset }: { offset: number }) => ({ total: matching, quests: offset < matching ? [entries[0]!] : [] })),
    getPublicQuestFacets: vi.fn(async () => ({ open, categories: ['tools'] })),
  });

  it('asks the server for one page of the matching quests', async () => {
    const app = server(130, 600);
    const result = await loadQuestBoard(app as never, { q: 'parser', category: 'tools', unclaimed: true, size: 'S', page: 3 });
    expect(app.searchPublicQuests).toHaveBeenCalledTimes(1);
    expect(app.searchPublicQuests).toHaveBeenCalledWith({ q: 'parser', category: 'tools', available: true, size: 'S', limit: 48, offset: 96 });
    expect(result).toMatchObject({ open: 600, matching: 130, page: 3, pages: 3, categories: ['tools'] });
  });

  it('shows the last page when the address asks for one past it', async () => {
    const app = server(50);
    const result = await loadQuestBoard(app as never, { ...none, page: 9 });
    expect(result).toMatchObject({ page: 2, pages: 2 });
    expect(result.quests).toHaveLength(1);
    expect(app.searchPublicQuests).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 48 }));
  });

  it('counts every open quest, however many', async () => {
    expect(await countOpenQuests(server(0, 1234) as never)).toBe(1234);
    expect(openQuestCount(1)).toBe('1 open quest');
    expect(openQuestCount(1234)).toBe('1,234 open quests');
  });
});
