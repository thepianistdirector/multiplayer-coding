import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { InboxTriage } from '../components/tanduna/InboxTriage';
import { DEFAULT_INBOX_QUERY, type InboxRowView } from '../lib/inbox-triage';

const moment = { at: 0, iso: '2026-12-08T00:00:00.000Z', label: 'Dec 8' };
const row: InboxRowView = {
  id: 'ntf_1',
  title: 'Rae replied',
  body: 'Looks good.',
  read: false,
  category: null,
  categoryLabel: null,
  targetHref: null,
  targetExternal: false,
  created: moment,
  readAt: null,
  archivedAt: null,
};
const render = (rows: InboxRowView[]) =>
  renderToStaticMarkup(
    React.createElement(InboxTriage, {
      action: async (state) => state,
      query: DEFAULT_INBOX_QUERY,
      rows,
      nextCursor: null,
      emptyContext: rows.length === 0 ? { hasActive: false, hasArchived: false } : null,
    }),
  );

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

it('shows no selection controls on an empty Inbox page', () => {
  const html = render([]);
  expect(html).not.toContain('Select all');
  expect(html).not.toContain('Clear selection');
});

it('keeps the selection controls when there are notifications', () => {
  const html = render([row]);
  expect(html).toContain('Select all');
  expect(html).toContain('Clear selection');
  expect(html).toContain('Rae replied');
});
