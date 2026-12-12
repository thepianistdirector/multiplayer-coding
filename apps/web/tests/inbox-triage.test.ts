import type { InboxNotification } from '@multiplayer/server';
import { describe, expect, it } from 'vitest';
import { guardFormAction } from '../lib/conversation-form';
import {
  CURSOR_PROBLEM,
  INBOX_EMPTY_SELECTION,
  INBOX_INVALID_REQUEST,
  INBOX_PAGE_SIZE,
  INBOX_TRANSPORT_FAILURE,
  applyArchiveResult,
  applyReadResult,
  buildInboxHref,
  categoryHref,
  classifyTargetUrl,
  describeArchiveOutcome,
  describeEmptyView,
  describeReadOutcome,
  firstPageHref,
  viewLabel,
  formatInboxMoment,
  invalidIntentRejection,
  nextPageHref,
  parseInboxSearchParams,
  readInboxIntent,
  readNotificationIds,
  reconcileRows,
  reconcileSelectionAfterArchive,
  secondaryMoment,
  serverRejection,
  stateHref,
  summarizeArchive,
  toInboxQuery,
  toInboxRowView,
  transportRejection,
  type InboxActionState,
  type InboxQueryView,
} from '../lib/inbox-triage';

function notification(
  overrides: Partial<InboxNotification> & Pick<InboxNotification, 'id' | 'createdAt'>,
): InboxNotification {
  return {
    userId: 'usr_alice',
    title: overrides.id,
    body: `${overrides.id} body`,
    read: false,
    category: null,
    targetUrl: null,
    readAt: null,
    archivedAt: null,
    ...overrides,
  };
}

function row(overrides: Partial<InboxNotification> & Pick<InboxNotification, 'id' | 'createdAt'>) {
  return toInboxRowView(notification(overrides));
}

function form(entries: Array<[string, string]>): FormData {
  const data = new FormData();
  for (const [name, value] of entries) data.append(name, value);
  return data;
}

const ALL: InboxQueryView = { state: 'ALL', category: null, cursor: null };
const UNREAD: InboxQueryView = { state: 'UNREAD', category: null, cursor: null };
const READ: InboxQueryView = { state: 'READ', category: null, cursor: null };
const ARCHIVED: InboxQueryView = { state: 'ARCHIVED', category: null, cursor: null };

describe('inbox addresses', () => {
  it('builds state, category and cursor and omits the defaults', () => {
    expect(buildInboxHref(ALL)).toBe('/me/inbox');
    expect(buildInboxHref({ state: 'UNREAD', category: 'REVIEW', cursor: '300:ntf_a' })).toBe(
      '/me/inbox?state=unread&category=review&cursor=300%3Antf_a',
    );
    expect(buildInboxHref({ state: 'ALL', category: 'TASK', cursor: null })).toBe('/me/inbox?category=task');
  });

  it('resets the cursor when a filter changes and keeps it only for the next page', () => {
    const paged: InboxQueryView = { state: 'UNREAD', category: 'REVIEW', cursor: '300:ntf_a' };
    expect(stateHref(paged, 'READ')).toBe('/me/inbox?state=read&category=review');
    expect(stateHref(paged, 'ALL')).toBe('/me/inbox?category=review');
    expect(categoryHref(paged, 'TASK')).toBe('/me/inbox?state=unread&category=task');
    expect(categoryHref(paged, null)).toBe('/me/inbox?state=unread');
    expect(firstPageHref(paged)).toBe('/me/inbox?state=unread&category=review');
    expect(nextPageHref(paged, '200:ntf_c')).toBe('/me/inbox?state=unread&category=review&cursor=200%3Antf_c');
  });

  it('parses case-insensitive params and takes the first repeated value', () => {
    const parsed = parseInboxSearchParams({ state: 'unread', category: ['REVIEW', 'task'], cursor: '300:ntf_a' });
    expect(parsed.query).toEqual({ state: 'UNREAD', category: 'REVIEW', cursor: '300:ntf_a' });
    expect(parsed.problems).toEqual([]);
    expect(parseInboxSearchParams({}).query).toEqual(ALL);
    expect(parseInboxSearchParams({ state: '', category: '   ', cursor: '' }).query).toEqual(ALL);
  });

  it('treats an unknown view, category or marker as a recoverable problem and keeps the rest', () => {
    const parsed = parseInboxSearchParams({ state: 'starred', category: 'review', cursor: 'not-a-cursor' });
    expect(parsed.query).toEqual({ state: 'ALL', category: 'REVIEW', cursor: null });
    expect(parsed.problems).toHaveLength(2);
    expect(parsed.problems[0]).toContain('“starred”');
    expect(parsed.problems[1]).toBe(CURSOR_PROBLEM);

    const badCategory = parseInboxSearchParams({ category: 'x'.repeat(80) });
    expect(badCategory.query.category).toBeNull();
    expect(badCategory.problems[0]).toContain('…');
    expect(badCategory.problems[0]!.length).toBeLessThan(140);

    expect(parseInboxSearchParams({ cursor: ':ntf_a' }).problems).toEqual([CURSOR_PROBLEM]);
    expect(parseInboxSearchParams({ cursor: '300:' }).problems).toEqual([CURSOR_PROBLEM]);
    expect(parseInboxSearchParams({ cursor: '-1:ntf_a' }).problems).toEqual([CURSOR_PROBLEM]);
    expect(parseInboxSearchParams({ cursor: '300:%E0%A4%A' }).problems).toEqual([CURSOR_PROBLEM]);
  });

  it('ignores an old link that filters by a removed category', () => {
    for (const category of ['jam', 'release', 'proposal']) {
      const parsed = parseInboxSearchParams({ category });
      expect(parsed.query.category).toBeNull();
      expect(parsed.problems).toHaveLength(1);
    }
  });

  it('sends the server only the fields the view sets', () => {
    expect(toInboxQuery(ALL)).toEqual({ state: 'ALL', limit: INBOX_PAGE_SIZE, cursor: null });
    expect(toInboxQuery({ state: 'READ', category: 'JAM', cursor: '1:a' })).toEqual({
      state: 'READ',
      limit: INBOX_PAGE_SIZE,
      cursor: '1:a',
      category: 'JAM',
    });
    expect(Object.keys(toInboxQuery(ALL))).not.toContain('category');
  });
});

describe('form parsing', () => {
  it('reads a single read/unread intent', () => {
    expect(
      readInboxIntent(form([['intent', 'read'], ['notificationId', 'ntf_a'], ['read', 'true']])),
    ).toEqual({ kind: 'read', notificationId: 'ntf_a', read: true });
    expect(
      readInboxIntent(form([['intent', 'read'], ['notificationId', ' ntf_a '], ['read', 'false']])),
    ).toEqual({ kind: 'read', notificationId: 'ntf_a', read: false });
  });

  it('collapses duplicate and blank ids in an archive intent while keeping order', () => {
    const data = form([
      ['intent', 'archive'],
      ['notificationId', 'ntf_b'],
      ['notificationId', 'ntf_a'],
      ['notificationId', 'ntf_b'],
      ['notificationId', '   '],
      ['notificationId', ''],
      ['notificationId', 'ntf_a '],
    ]);
    expect(readNotificationIds(data)).toEqual(['ntf_b', 'ntf_a']);
    expect(readInboxIntent(data)).toEqual({ kind: 'archive', notificationIds: ['ntf_b', 'ntf_a'] });
  });

  it('explains an empty selection instead of sending it', () => {
    const intent = readInboxIntent(form([['intent', 'archive']]));
    expect(intent).toEqual({ kind: 'archive', notificationIds: [] });
    expect(invalidIntentRejection(intent)).toEqual({
      status: 'rejected',
      reason: 'invalid',
      message: INBOX_EMPTY_SELECTION,
      intent,
    });
  });

  it('returns null for anything it did not send and reports it as incomplete', () => {
    expect(readInboxIntent(form([]))).toBeNull();
    expect(readInboxIntent(form([['intent', 'delete'], ['notificationId', 'ntf_a']]))).toBeNull();
    expect(readInboxIntent(form([['intent', 'read'], ['notificationId', 'ntf_a']]))).toBeNull();
    expect(readInboxIntent(form([['intent', 'read'], ['notificationId', 'ntf_a'], ['read', 'yes']]))).toBeNull();
    expect(readInboxIntent(form([['intent', 'read'], ['read', 'true']]))).toBeNull();
    expect(invalidIntentRejection(null)).toMatchObject({ reason: 'invalid', message: INBOX_INVALID_REQUEST, intent: null });
  });
});

describe('archive reconciliation', () => {
  const rows = [
    row({ id: 'ntf_b', createdAt: 300, category: 'REVIEW' }),
    row({ id: 'ntf_a', createdAt: 300, category: 'REVIEW' }),
    row({ id: 'ntf_c', createdAt: 200, category: 'TASK', read: true }),
  ];
  const intent = { kind: 'archive', notificationIds: ['ntf_b', 'ntf_c', 'ntf_missing'] } as const;
  const archived = [
    row({ id: 'ntf_b', createdAt: 300, category: 'REVIEW', archivedAt: 900 }),
    row({ id: 'ntf_c', createdAt: 200, category: 'TASK', read: true, archivedAt: 900 }),
  ];

  it('clears only the ids the server confirmed from the rows and the selection', () => {
    expect(summarizeArchive({ ...intent, notificationIds: [...intent.notificationIds] }, archived)).toEqual({
      archivedIds: ['ntf_b', 'ntf_c'],
      missingIds: ['ntf_missing'],
    });
    expect(applyArchiveResult(rows, archived, 'ALL').map((item) => item.id)).toEqual(['ntf_a']);
    expect(reconcileSelectionAfterArchive(['ntf_b', 'ntf_c', 'ntf_missing'], archived)).toEqual(['ntf_missing']);
    expect(reconcileSelectionAfterArchive(['ntf_a'], archived)).toEqual(['ntf_a']);
  });

  it('keeps archived rows visible in the Archived view with the saved record', () => {
    const archivedRows = rows.map((item) => ({ ...item, archivedAt: { at: 500, iso: '', label: 'x' } }));
    const result = applyArchiveResult(archivedRows, archived, 'ARCHIVED');
    expect(result.map((item) => item.id)).toEqual(['ntf_b', 'ntf_a', 'ntf_c']);
    expect(result[0]?.archivedAt?.at).toBe(900);
    expect(result[1]?.archivedAt?.at).toBe(500);
  });

  it('words a partial result without claiming every requested row changed', () => {
    const archiveIntent = { ...intent, notificationIds: [...intent.notificationIds] };
    const state: InboxActionState = { status: 'archived', intent: archiveIntent, archived };
    expect(reconcileRows(rows, state, ALL).map((item) => item.id)).toEqual(['ntf_a']);
    const outcome = describeArchiveOutcome(archiveIntent, archived, ALL);
    expect(outcome.tone).toBe('success');
    expect(outcome.title).toBe('Archived 2 notifications.');
    expect(outcome.detail).toContain('Nothing was deleted.');
    expect(outcome.detail).toContain('1 requested notification did not come back from the server and was not changed.');
    expect(outcome.link).toEqual({ href: '/me/inbox?state=archived', label: 'View Archived' });
    expect(outcome.rowRemains).toBe(false);
  });

  it('confirms already archived rows in the Archived view and warns when nothing came back', () => {
    const already = describeArchiveOutcome({ kind: 'archive', notificationIds: ['ntf_b'] }, [archived[0]!], ARCHIVED);
    expect(already.title).toBe('Already archived: “ntf_b”.');
    expect(already.detail).toContain('Nothing was deleted.');
    expect(already.rowRemains).toBe(true);
    expect(already.link).toBeNull();

    const none = describeArchiveOutcome({ kind: 'archive', notificationIds: ['ntf_x', 'ntf_y'] }, [], UNREAD);
    expect(none.tone).toBe('warning');
    expect(none.title).toBe('Nothing was archived.');
    expect(none.detail).toContain('2 requested notifications');
    expect(none.link?.href).toBe('/me/inbox?state=unread');
    expect(none.rowRemains).toBe(true);
  });
});

describe('read reconciliation', () => {
  const rows = [
    row({ id: 'ntf_b', createdAt: 300 }),
    row({ id: 'ntf_a', createdAt: 300 }),
    row({ id: 'ntf_c', createdAt: 200, read: true, readAt: 250 }),
  ];

  it('removes a row that stops matching the active filter and offers the view it moved to', () => {
    const saved = row({ id: 'ntf_a', createdAt: 300, read: true, readAt: 1_000 });
    expect(applyReadResult(rows, saved, 'UNREAD').map((item) => item.id)).toEqual(['ntf_b', 'ntf_c']);
    const outcome = describeReadOutcome(saved, UNREAD);
    expect(outcome.title).toBe('Marked read: “ntf_a”.');
    expect(outcome.detail).toContain('It no longer appears under Unread.');
    expect(outcome.link).toEqual({ href: '/me/inbox?state=read', label: 'View Read' });
    expect(outcome.rowRemains).toBe(false);

    const unread = row({ id: 'ntf_c', createdAt: 200, read: false, readAt: null });
    expect(applyReadResult(rows, unread, 'READ').map((item) => item.id)).toEqual(['ntf_b', 'ntf_a']);
    expect(describeReadOutcome(unread, READ).link).toEqual({ href: '/me/inbox?state=unread', label: 'View Unread' });
  });

  it('replaces the row in place under All, keeping same-timestamp server order', () => {
    const saved = row({ id: 'ntf_a', createdAt: 300, read: true, readAt: 1_000 });
    const state: InboxActionState = { status: 'read-saved', intent: { kind: 'read', notificationId: 'ntf_a', read: true }, saved };
    const result = reconcileRows(rows, state, ALL);
    expect(result.map((item) => item.id)).toEqual(['ntf_b', 'ntf_a', 'ntf_c']);
    expect(result[1]?.read).toBe(true);
    expect(result[1]?.readAt?.at).toBe(1_000);
    const outcome = describeReadOutcome(saved, ALL);
    expect(outcome.rowRemains).toBe(true);
    expect(outcome.link).toBeNull();
    expect(outcome.detail).toBe(`Read ${saved.readAt!.label}.`);
  });

  it('never inserts a record for a row that is not on this page', () => {
    const elsewhere = row({ id: 'ntf_z', createdAt: 50, read: true });
    expect(applyReadResult(rows, elsewhere, 'ALL')).toEqual(rows);
  });

  it('repeats the same confirmation from the saved record without a new timestamp', () => {
    const first = row({ id: 'ntf_a', createdAt: 300, read: true, readAt: 1_000 });
    const again = row({ id: 'ntf_a', createdAt: 300, read: true, readAt: 1_000 });
    expect(describeReadOutcome(again, ALL)).toEqual(describeReadOutcome(first, ALL));
    expect(describeReadOutcome(again, ALL).detail).toContain(formatInboxMoment(1_000));
  });

  it('keeps archived rows in the Archived view whether read or unread', () => {
    const archivedRows = [row({ id: 'ntf_a', createdAt: 300, archivedAt: 900 })];
    const saved = row({ id: 'ntf_a', createdAt: 300, read: true, readAt: 950, archivedAt: 900 });
    expect(applyReadResult(archivedRows, saved, 'ARCHIVED')).toHaveLength(1);
    expect(describeReadOutcome(saved, ARCHIVED).rowRemains).toBe(true);
  });
});

describe('failure keeps the intended action, the rows and the selection', () => {
  const rows = [row({ id: 'ntf_b', createdAt: 300 }), row({ id: 'ntf_a', createdAt: 300 })];

  it('turns a transport failure into a rejected state carrying the intent', () => {
    const data = form([
      ['intent', 'archive'],
      ['notificationId', 'ntf_b'],
      ['notificationId', 'ntf_a'],
    ]);
    const rejected = transportRejection(data);
    expect(rejected).toEqual({
      status: 'rejected',
      reason: 'transport',
      message: INBOX_TRANSPORT_FAILURE,
      intent: { kind: 'archive', notificationIds: ['ntf_b', 'ntf_a'] },
    });
    expect(reconcileRows(rows, rejected, ALL)).toEqual(rows);
    // Selection is only touched by an authoritative archive result; nothing here calls it.
    expect(reconcileSelectionAfterArchive(['ntf_b', 'ntf_a'], [])).toEqual(['ntf_b', 'ntf_a']);
  });

  it('works through the shared transport guard', async () => {
    const failing = async (): Promise<InboxActionState> => {
      throw new TypeError('Failed to fetch');
    };
    const guarded = guardFormAction<InboxActionState>(failing, (_error, formData) => transportRejection(formData));
    const data = form([['intent', 'read'], ['notificationId', 'ntf_b'], ['read', 'true']]);
    await expect(guarded({ status: 'idle' }, data)).resolves.toMatchObject({
      status: 'rejected',
      reason: 'transport',
      intent: { kind: 'read', notificationId: 'ntf_b', read: true },
    });
  });

  it('maps a typed server rejection by code only and never flips a row', () => {
    const intent = { kind: 'read', notificationId: 'ntf_b', read: true } as const;
    const notFound = serverRejection({ code: 'NOT_FOUND', message: 'internal detail' }, intent);
    expect(notFound).toMatchObject({ status: 'rejected', reason: 'server', intent });
    expect(notFound.status === 'rejected' && notFound.message).toContain('was not found');
    expect(notFound.status === 'rejected' && notFound.message).not.toContain('internal detail');
    const unknown = serverRejection(new Error('boom'), intent);
    expect(unknown.status === 'rejected' && unknown.message).toBe('The server did not accept the change.');
    expect(reconcileRows(rows, notFound, UNREAD)).toEqual(rows);
  });
});

describe('row view', () => {
  it('keeps legacy null metadata as absence and never invents a destination', () => {
    const legacy = row({ id: 'ntf_legacy', createdAt: Date.UTC(2026, 8, 4, 18, 30), read: true });
    expect(legacy.category).toBeNull();
    expect(legacy.categoryLabel).toBeNull();
    expect(legacy.targetHref).toBeNull();
    expect(legacy.readAt).toBeNull();
    expect(legacy.archivedAt).toBeNull();
    expect(legacy.created.iso).toBe('2026-09-04T18:30:00.000Z');
    expect(legacy.created.label).toContain('Sep 4, 2026');
    expect(legacy.created.label).toContain('18:30');
    expect(legacy.created.label).toContain('UTC');
  });

  it('links only same-site paths and http(s) addresses saved by the server', () => {
    expect(classifyTargetUrl('/p/neon/pulls/1')).toEqual({ href: '/p/neon/pulls/1', external: false });
    expect(classifyTargetUrl('https://github.com/org/repo/pull/1')).toEqual({
      href: 'https://github.com/org/repo/pull/1',
      external: true,
    });
    expect(classifyTargetUrl(null)).toBeNull();
    expect(classifyTargetUrl('')).toBeNull();
    expect(classifyTargetUrl('//evil.example/x')).toBeNull();
    expect(classifyTargetUrl('javascript:alert(1)')).toBeNull();
    expect(classifyTargetUrl('p/neon/tasks/1')).toBeNull();
    expect(row({ id: 'ntf_r', createdAt: 1, category: 'REVIEW', targetUrl: '/p/neon/pulls/1' })).toMatchObject({
      categoryLabel: 'Review',
      targetHref: '/p/neon/pulls/1',
      targetExternal: false,
    });
  });

  it('does not turn incomplete addresses and broken escapes into different destinations', () => {
    for (const targetUrl of ['https:/example.test/review', 'https:example.test', 'https:///example.test', '/projects/invalid%zz', '/bad%', '/a b']) {
      expect(row({ id: 'ntf_bad', createdAt: 1, targetUrl }).targetHref, targetUrl).toBeNull();
    }
    expect(classifyTargetUrl('/quests?q=map%20view')?.href).toBe('/quests?q=map%20view');
    expect(classifyTargetUrl('HTTPS://example.test/one%20two')?.href).toBe('https://example.test/one%20two');
  });

  it('shows the secondary timestamp only where it explains the view', () => {
    const item = row({ id: 'ntf_a', createdAt: 100, read: true, readAt: 200, archivedAt: 300 });
    expect(secondaryMoment(item, 'ALL')).toBeNull();
    expect(secondaryMoment(item, 'UNREAD')).toBeNull();
    expect(secondaryMoment(item, 'READ')?.label).toBe('Read');
    expect(secondaryMoment(item, 'READ')?.moment.at).toBe(200);
    expect(secondaryMoment(item, 'ARCHIVED')?.label).toBe('Archived');
    expect(secondaryMoment(item, 'ARCHIVED')?.moment.at).toBe(300);
    expect(formatInboxMoment(Number.NaN)).toBe('Unknown time');
  });
});

describe('empty views', () => {
  it('distinguishes an empty inbox from an all-archived one', () => {
    expect(describeEmptyView(ALL, { hasActive: false, hasArchived: false })).toMatchObject({
      title: 'No notifications yet.',
      links: [],
    });
    const allArchived = describeEmptyView(ALL, { hasActive: false, hasArchived: true });
    expect(allArchived.title).toBe('No active notifications.');
    expect(allArchived.body).toContain('kept, not deleted');
    expect(allArchived.links).toEqual([{ href: '/me/inbox?state=archived', label: 'View Archived' }]);
  });

  it('gives each filter its own message and a way back to All', () => {
    const unread = describeEmptyView(UNREAD, { hasActive: true, hasArchived: false });
    expect(unread.title).toBe('You are caught up.');
    expect(unread.links).toEqual([{ href: '/me/inbox', label: 'View All' }]);

    const unreadReview = describeEmptyView({ ...UNREAD, category: 'REVIEW' }, { hasActive: true, hasArchived: false });
    expect(unreadReview.body).toBe('No unread notifications in Review.');
    expect(unreadReview.links.map((link) => link.href)).toEqual(['/me/inbox?state=unread', '/me/inbox?category=review']);

    const archived = describeEmptyView(ARCHIVED, { hasActive: true, hasArchived: false });
    expect(archived.title).toBe('Nothing archived.');
    expect(archived.body).toContain('Nothing is deleted.');

    const category = describeEmptyView({ ...ALL, category: 'JAM' }, { hasActive: true, hasArchived: false });
    expect(category.title).toBe('No Jam notifications.');
    expect(category.links).toEqual([{ href: '/me/inbox', label: 'Show every category' }]);
  });

  it('never reuses a stale cursor after a page is emptied or overrun', () => {
    const paged: InboxQueryView = { state: 'UNREAD', category: null, cursor: '300:ntf_a' };
    const overrun = describeEmptyView(paged, { hasActive: true, hasArchived: false });
    expect(overrun.title).toBe('No more notifications on this page.');
    expect(overrun.links.map((link) => link.href)).toEqual(['/me/inbox?state=unread', '/me/inbox']);

    const emptied = describeEmptyView(paged, null, { emptiedBy: 'archive', nextCursor: '200:ntf_c' });
    expect(emptied.title).toBe('Everything on this page was archived.');
    expect(emptied.body).toContain('Nothing was deleted.');
    expect(emptied.links.map((link) => link.href)).toEqual([
      '/me/inbox?state=unread&cursor=200%3Antf_c',
      '/me/inbox?state=unread',
      '/me/inbox?state=archived',
      '/me/inbox',
    ]);

    const readOut = describeEmptyView(UNREAD, null, { emptiedBy: 'marked-read', nextCursor: null });
    expect(readOut.title).toBe('Nothing left on this page.');
    expect(readOut.body).toContain('marked read');
    expect(readOut.links.map((link) => link.href)).toEqual(['/me/inbox?state=read', '/me/inbox']);
  });
});

describe('inbox location bar label', () => {
  it('names only a filtered view', () => {
    expect(viewLabel({ state: 'ALL', category: null, cursor: null })).toBeNull();
    expect(viewLabel({ state: 'UNREAD', category: null, cursor: null })).toBe('Unread');
    expect(viewLabel({ state: 'ALL', category: 'REVIEW', cursor: null })).toBe('All · Review');
  });
});
