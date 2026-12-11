import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { TaskFilters } from '../components/tanduna/TaskFilters';
import {
  hasTaskFilters,
  readTaskFilters,
  taskFilterHref,
} from '../lib/task-filters';

describe('saved task filters', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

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
    const href = taskFilterHref('/projects/project/quests', { ...filters, view: 'all' });
    const url = new URL(href, 'http://localhost');
    expect(readTaskFilters(Object.fromEntries(url.searchParams))).toEqual({
      ...filters,
      view: 'all',
    });
    expect(
      taskFilterHref('/projects/project/quests', { view: 'closed', q: '', status: '', available: false }),
    ).toBe('/projects/project/quests?view=closed');
    expect(
      taskFilterHref('/projects/project/quests', { view: 'open', q: '', status: '', available: false }),
    ).toBe('/projects/project/quests');
  });

  it('renders a labeled native GET form with saved choices, clear link and coordination help', () => {
    const html = renderToStaticMarkup(
      createElement(TaskFilters, {
        base: '/projects/project/quests',
        filters: readTaskFilters({ view: 'all', q: 'Map', status: 'BACKLOG', available: '1' }),
      }),
    );
    expect(html).toContain('method="get"');
    expect(html).toContain('action="/projects/project/quests"');
    expect(html).toContain('name="view" value="all"');
    expect(html).toContain('value="Map"');
    expect(html).toContain('value="BACKLOG" selected=""');
    expect(html).toContain('checked=""');
    expect(html).toContain('for="task-search"');
    expect(html).toContain('for="task-status"');
    expect(html).toContain('href="/projects/project/quests?view=all"');
    expect(html).toContain('Unclaimed quests with all prerequisites done or closed.');
    expect(html).toContain('>Apply</button>');
    expect(html).toMatch(/<details[^>]* open=""/);
    expect(html).toContain('<summary>Filter');
    const clear = renderToStaticMarkup(createElement(TaskFilters, { base: '/projects/project/quests', filters: readTaskFilters({}) }));
    expect(clear).toContain('<summary>Filter'); expect(clear).not.toMatch(/<details[^>]* open/);
  });
});
