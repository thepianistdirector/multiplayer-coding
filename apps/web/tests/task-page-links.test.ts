import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { TaskFilters } from '../components/tanduna/TaskFilters';
import {
  readTaskFilters,
  readTaskPageCursor,
  taskFilterHref,
  taskPageHref,
} from '../lib/task-filters';

describe('task pagination links', () => {
  it('preserves all filter choices in page links and resets cursors for views and clear', () => {
    const filters = readTaskFilters({
      view: 'all',
      q: 'Map & drafts',
      status: 'READY',
      available: '1',
    });
    const href = taskPageHref('/projects/project/quests', filters, 'opaque+/=');
    const url = new URL(href, 'http://localhost');
    const query = Object.fromEntries(url.searchParams);
    expect(readTaskFilters(query)).toEqual(filters);
    expect(readTaskPageCursor(query)).toBe('opaque+/=');
    expect(taskFilterHref('/projects/project/quests', { ...filters, view: 'closed' })).not.toContain(
      'cursor',
    );
    expect(
      taskFilterHref('/projects/project/quests', { ...filters, q: '', status: '', available: false }),
    ).toBe('/projects/project/quests?view=all');
    expect(readTaskPageCursor({ cursor: ['first', 'second'] })).toBe('first');
    expect(readTaskPageCursor({})).toBeUndefined();
  });
  it('uses a native GET filter form without a stale page cursor', () => {
    vi.stubGlobal('React', React);
    try {
      const html = renderToStaticMarkup(
        React.createElement(TaskFilters, {
          base: '/projects/project/quests',
          filters: readTaskFilters({ view: 'closed', q: 'saved' }),
        }),
      );
      expect(html).toContain('method="get"');
      expect(html).toContain('name="view" value="closed"');
      expect(html).not.toContain('name="cursor"');
      expect(html).toContain('href="/projects/project/quests?view=closed"');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
