import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import type { TaskReviewMessage } from '@multiplayer/server';
import { TaskReviewMessages } from '../components/tanduna/TaskReviewMessages';
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('../lib/actor', () => ({ requireActor: async () => ({ id: 'owner', displayName: 'Owner', username: 'owner', isJamHost: false }) }));
vi.mock('../lib/scoped', () => ({ listActorProjects: async () => [] }));
const readers = vi.hoisted(() => ({ listTaskReviewMessages: vi.fn(), queryInbox: vi.fn() }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => readers, saveApp: vi.fn() }));
const message: TaskReviewMessage = { id: 'publication:attempt', publicationId: 'publication', attemptId: 'attempt', projectName: 'My project', planTitle: 'Saved plan', status: 'FAILED', summary: 'The review timed out before returning a completed verdict.', findings: [], findingCount: 0, failureReason: 'timeout', fixture: false, selfReview: false, timestamp: 1000, timestampLabel: 'Review started', submittedAt: 0, targetUrl: '/projects/project', nextStep: 'Archived result. This is not a verdict on the task content.' };
const render = (items: TaskReviewMessage[] | null, olderHref: string | null = null, continuation = false) => renderToStaticMarkup(React.createElement(TaskReviewMessages, { page: items ? { items, nextCursor: null } : null, olderHref, latestHref: '/me/inbox?state=ARCHIVED', continuation }));
describe('ordinary task review messages presentation', () => {
  // Page-level cases share the hoisted readers; clearing call records between tests keeps
  // each call-count assertion about its own render only.
  beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal('React', React); }); afterEach(() => vi.unstubAllGlobals());
  it('labels technical failure honestly with current project link and stable UTC start time', () => {
    const html = render([message]); expect(html).toContain('Quest review messages'); expect(html).toContain('Review could not complete'); expect(html).toContain('not a verdict on the task content'); expect(html).toContain('href="/projects/project"'); expect(html).toContain('Review started:'); expect(html).toContain('1970-01-01T00:00:01.000Z'); expect(html).not.toContain('unread'); expect(html).not.toContain('type="checkbox"'); expect(html).not.toContain('Completed at');
  });
  it.each(['FAILED', 'CHANGES_REQUESTED'] as const)('treats %s as history without links to retired actions', status => {
    const html = render([{ ...message, status, findingCount: 5 }]);
    expect(html).toContain('Saved plan');
    expect(html).toContain('href="/projects/project"');
    expect(html).toContain('View project');
    expect(html).not.toMatch(/open (?:the )?saved (?:plan|review)|\/proposals\/|retry when ready|<form|<button/i);
    expect(html).toContain('5 findings recorded');
  });

  it('shows real changes, fixture limitation, bounded finding count, and escapes submitted text', () => {
    const html = render([{ ...message, status: 'CHANGES_REQUESTED', summary: '<script>not instructions</script>', findings: [{ taskId: 'task', severity: 'blocking', detail: 'Name the output.' }], findingCount: 5, fixture: true, timestampLabel: 'Submitted' }]);
    expect(html).toContain('Changes requested'); expect(html).toContain('Fixture result'); expect(html).toContain('Required change: Name the output.'); expect(html).toContain('5 findings recorded'); expect(html).toContain('&lt;script&gt;'); expect(html).toContain('Submitted:');
  });
  it('names a verdict recorded by the submitting maintainer\'s own agent as a self-review', () => {
    const html = render([{ ...message, status: 'CHANGES_REQUESTED', selfReview: true, failureReason: null }]);
    expect(html).toContain('Self-review requested changes'); expect(html).not.toContain('>Changes requested<');
  });
  it('keeps empty separate from unavailable and offers a real full-load retry', () => {
    expect(render([])).toBe(''); const failed = render(null); expect(failed).toContain('Could not load'); expect(failed).toContain('href="/me/inbox?state=ARCHIVED"'); expect(failed).not.toContain('Nothing on this page');
  });
  it('hides only an empty initial page and keeps just the Latest link on an empty continuation', () => {
    // A bookmarked or stale reviewCursor legitimately returns nothing; the way back must survive
    // as the one essential control, without a box, heading or explanatory sentence.
    const stale = render([], null, true);
    expect(stale).toContain('>Latest<'); expect(stale).toContain('href="/me/inbox?state=ARCHIVED"'); expect(stale).not.toContain('>Older<');
    expect(stale).not.toContain('Quest review messages'); expect(stale).not.toContain('Nothing on this page'); expect(stale).not.toContain('<p'); expect(stale).not.toContain('<h2');
    expect(render([], null, false)).toBe('');
  });
  it('passes the continuation distinction from the Inbox page for an empty stale cursor', async () => {
    readers.listTaskReviewMessages.mockResolvedValue({ items: [], nextCursor: null });
    readers.queryInbox.mockResolvedValue({ items: [{ id: 'notification', userId: 'owner', title: 'Existing saved notification', body: 'Keep ordinary triage', read: false, category: null, targetUrl: null, readAt: null, archivedAt: null, createdAt: 1000 }], nextCursor: null });
    const Page = (await import('../app/me/inbox/page')).default;
    const stale = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ reviewCursor: '1000:stale' }) }));
    expect(readers.listTaskReviewMessages).toHaveBeenLastCalledWith('owner', { limit: 10, cursor: '1000:stale' });
    expect(stale).toContain('aria-label="Quest review message pages"'); expect(stale).toContain('>Latest<'); expect(stale).toContain('href="/me/inbox"'); expect(stale).not.toContain('Quest review messages'); expect(stale).not.toContain('Nothing on this page'); expect(stale).toContain('Existing saved notification');
    const initial = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
    expect(readers.listTaskReviewMessages).toHaveBeenLastCalledWith('owner', { limit: 10 });
    expect(initial).not.toContain('Quest review messages'); expect(initial).not.toContain('aria-label="Quest review message pages"'); expect(initial).toContain('Existing saved notification');
  });
  it('keeps review pagination separate and labels older versions as history', () => {
    const html = render([message], '/me/inbox?state=ARCHIVED&reviewCursor=1000%3Ap'); expect(html).toContain('>Older<'); expect(html).toContain('state=ARCHIVED&amp;reviewCursor='); expect(html).toContain('underline underline-offset-4');
  });
  it('keeps the actual Inbox notification list available when its independent review read fails', async () => {
    readers.listTaskReviewMessages.mockRejectedValue(new Error('LOCAL read failure fixture'));
    readers.queryInbox.mockResolvedValue({ items: [{ id: 'notification', userId: 'owner', title: 'Existing saved notification', body: 'Keep ordinary triage', read: false, category: null, targetUrl: null, readAt: null, archivedAt: null, createdAt: 1000 }], nextCursor: null });
    const Page = (await import('../app/me/inbox/page')).default;
    const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ state: 'ALL' }) }));
    expect(html).toContain('Could not load');
    expect(html).toContain('Existing saved notification');
    expect(readers.listTaskReviewMessages).toHaveBeenCalledWith('owner', { limit: 10 });
    expect(readers.queryInbox).toHaveBeenCalledTimes(1);
  });

});
