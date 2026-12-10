import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { TaskFilters } from '../components/tanduna/TaskFilters';
import {
  filterSavedTasks,
  hasTaskFilters,
  readTaskFilters,
  taskFilterHref,
} from '../lib/task-filters';

const tasks = [
  { id: 'tsk_3', title: 'Map keyboard paths', status: 'READY', claim: null },
  { id: 'tsk_1', title: 'Map saved drafts', status: 'BACKLOG', claim: null },
  {
    id: 'tsk_4',
    title: 'Map integration',
    status: 'CLAIMED',
    claim: { userId: 'person', displayName: 'Person', claimedAt: 1, note: null },
  },
  { id: 'tsk_2', title: 'Saved results', status: 'DONE', claim: null },
  { id: 'tsk_5', title: 'Cancelled map', status: 'CANCELLED', claim: null },
  { id: 'tsk_6', title: 'Working map', status: 'IN_PROGRESS', claim: null },
  {
    id: 'tsk_7',
    title: 'Ready with existing claim',
    status: 'READY',
    claim: { userId: 'person', displayName: 'Person', claimedAt: 1, note: null },
  },
];
const ids = (query: Parameters<typeof readTaskFilters>[0]) =>
  filterSavedTasks(tasks, readTaskFilters(query)).map((task) => task.id);

describe('saved task filters', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  it('preserves Open, Closed and All behavior without changing saved order', () => {
    expect(ids({})).toEqual(['tsk_3', 'tsk_1', 'tsk_4', 'tsk_6', 'tsk_7']);
    expect(ids({ view: 'closed' })).toEqual(['tsk_2', 'tsk_5']);
    expect(ids({ view: 'all' })).toEqual(tasks.map((task) => task.id));
    expect(tasks[0]?.id).toBe('tsk_3');
  });

  it('combines case-insensitive title or task ID search with exact saved status', () => {
    expect(ids({ q: '  MAP ', status: 'BACKLOG' })).toEqual(['tsk_1']);
    expect(ids({ view: 'all', q: 'TSK_2' })).toEqual(['tsk_2']);
    expect(ids({ q: 'map', status: 'DONE' })).toEqual([]);
    expect(ids({ view: 'closed', q: 'map', status: 'CANCELLED' })).toEqual(['tsk_5']);
  });

  it('offers only unclaimed Backlog and Ready rows for coordination claims', () => {
    expect(ids({ available: '1' })).toEqual(['tsk_3', 'tsk_1']);
    expect(ids({ available: '1', status: 'READY' })).toEqual(['tsk_3']);
    expect(ids({ view: 'closed', available: '1' })).toEqual([]);
    expect(ids({ available: '1', q: 'working' })).toEqual([]);
  });

  it('keeps drafts and quests in an unreviewed plan out of what can be claimed', () => {
    const rows = (['DRAFT', 'SUBMITTED', 'LEGACY_UNREVIEWED', 'PUBLISHED'] as const).map((state) => ({
      id: state,
      title: state,
      status: 'BACKLOG' as const,
      claim: null,
      publication: { state, publicationId: 'pub-1', reviewStatus: 'PENDING' as const, reviewEvidenceKind: null, snapshotHash: 'hash', roadmapPosition: 1, dependsOnTaskIds: [] },
    }));
    expect(filterSavedTasks(rows, readTaskFilters({ available: '1' })).map((task) => task.id)).toEqual(['LEGACY_UNREVIEWED', 'PUBLISHED']);
    expect(filterSavedTasks(rows, readTaskFilters({}))).toHaveLength(4);
  });

  it('uses the first repeated query value and resets unknown choices deterministically', () => {
    expect(
      readTaskFilters({
        view: ['closed', 'all'],
        q: ['Draft', 'Map'],
        status: ['READY', 'BACKLOG'],
        available: ['0', '1'],
      }),
    ).toEqual({ view: 'closed', q: 'Draft', status: 'READY', available: false });
    expect(readTaskFilters({ view: 'later', status: 'ready', available: 'yes' })).toEqual({
      view: 'open',
      q: '',
      status: '',
      available: false,
    });
    expect(hasTaskFilters(readTaskFilters({ q: '   ', view: 'closed' }))).toBe(false);
  });

  it('preserves all active choices when switching views and clears only the filters', () => {
    const filters = readTaskFilters({ q: 'Map & drafts', status: 'READY', available: '1' });
    const href = taskFilterHref('/p/project/tasks', { ...filters, view: 'all' });
    const url = new URL(href, 'http://localhost');
    expect(readTaskFilters(Object.fromEntries(url.searchParams))).toEqual({
      ...filters,
      view: 'all',
    });
    expect(
      taskFilterHref('/p/project/tasks', { view: 'closed', q: '', status: '', available: false }),
    ).toBe('/p/project/tasks?view=closed');
    expect(
      taskFilterHref('/p/project/tasks', { view: 'open', q: '', status: '', available: false }),
    ).toBe('/p/project/tasks');
  });

  it('renders a labeled native GET form with saved choices, clear link and coordination help', () => {
    const html = renderToStaticMarkup(
      createElement(TaskFilters, {
        base: '/p/project/tasks',
        filters: readTaskFilters({ view: 'all', q: 'Map', status: 'BACKLOG', available: '1' }),
      }),
    );
    expect(html).toContain('method="get"');
    expect(html).toContain('action="/p/project/tasks"');
    expect(html).toContain('name="view" value="all"');
    expect(html).toContain('value="Map"');
    expect(html).toContain('value="BACKLOG" selected=""');
    expect(html).toContain('checked=""');
    expect(html).toContain('for="task-search"');
    expect(html).toContain('for="task-status"');
    expect(html).toContain('href="/p/project/tasks?view=all"');
    expect(html).toContain('Unclaimed Backlog and Ready quests.');
    expect(html).toContain('>Apply</button>');
    expect(html).toMatch(/<details[^>]* open=""/);
    expect(html).toContain('<summary>Filter');
    const clear = renderToStaticMarkup(createElement(TaskFilters, { base: '/p/project/tasks', filters: readTaskFilters({}) }));
    expect(clear).toContain('<summary>Filter'); expect(clear).not.toMatch(/<details[^>]* open/);
  });
});
