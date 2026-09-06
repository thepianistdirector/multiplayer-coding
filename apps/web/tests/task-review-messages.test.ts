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
const message: TaskReviewMessage = { id: 'publication:attempt', publicationId: 'publication', attemptId: 'attempt', projectName: 'My project', planTitle: 'Saved plan', status: 'FAILED', summary: 'The review timed out before returning a completed verdict.', findings: [], findingCount: 0, failureReason: 'timeout', fixture: false, timestamp: 1000, timestampLabel: 'Review started', submittedAt: 0, targetUrl: '/p/project/proposals/poll/tasks', nextStep: 'Open the saved review to inspect the failure and retry when ready. This is not a verdict on the task content.' };
const render = (items: TaskReviewMessage[] | null, olderHref: string | null = null) => renderToStaticMarkup(React.createElement(TaskReviewMessages, { page: items ? { items, nextCursor: null } : null, olderHref, latestHref: '/app/inbox?state=ARCHIVED' }));
describe('ordinary task review messages presentation', () => {
  beforeEach(() => vi.stubGlobal('React', React)); afterEach(() => vi.unstubAllGlobals());
  it('labels technical failure honestly with exact review link and stable UTC start time', () => {
    const html = render([message]); expect(html).toContain('Task review messages'); expect(html).toContain('Review could not complete'); expect(html).toContain('not a verdict on the task content'); expect(html).toContain('href="/p/project/proposals/poll/tasks"'); expect(html).toContain('Review started:'); expect(html).toContain('1970-01-01T00:00:01.000Z'); expect(html).not.toContain('unread'); expect(html).not.toContain('type="checkbox"'); expect(html).not.toContain('Completed at');
  });
  it('shows real changes, fixture limitation, bounded finding count, and escapes submitted text', () => {
    const html = render([{ ...message, status: 'CHANGES_REQUESTED', summary: '<script>not instructions</script>', findings: [{ taskId: 'task', severity: 'blocking', detail: 'Name the output.' }], findingCount: 5, fixture: true, timestampLabel: 'Submitted' }]);
    expect(html).toContain('Changes requested'); expect(html).toContain('Fixture result'); expect(html).toContain('Required change: Name the output.'); expect(html).toContain('5 findings recorded'); expect(html).toContain('&lt;script&gt;'); expect(html).toContain('Submitted:');
  });
  it('keeps empty separate from unavailable and offers a real full-load retry', () => {
    expect(render([])).toContain('No task review messages on this page.'); const failed = render(null); expect(failed).toContain('could not be loaded'); expect(failed).toContain('href="/app/inbox?state=ARCHIVED"'); expect(failed).not.toContain('No task review messages');
  });
  it('keeps review pagination separate and labels older versions as history', () => {
    const html = render([message], '/app/inbox?state=ARCHIVED&reviewCursor=1000%3Ap'); expect(html).toContain('Older versions may still appear'); expect(html).toContain('Older task review messages'); expect(html).toContain('state=ARCHIVED&amp;reviewCursor='); expect(html).toContain('underline underline-offset-4');
  });
  it('keeps the actual Inbox notification list available when its independent review read fails', async () => {
    readers.listTaskReviewMessages.mockRejectedValue(new Error('LOCAL read failure fixture'));
    readers.queryInbox.mockResolvedValue({ items: [{ id: 'notification', userId: 'owner', title: 'Existing saved notification', body: 'Keep ordinary triage', read: false, category: null, targetUrl: null, readAt: null, archivedAt: null, createdAt: 1000 }], nextCursor: null });
    const Page = (await import('../app/app/inbox/page')).default;
    const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ state: 'ALL' }) }));
    expect(html).toContain('Task review messages could not be loaded');
    expect(html).toContain('Existing saved notification');
    expect(readers.listTaskReviewMessages).toHaveBeenCalledWith('owner', { limit: 10 });
    expect(readers.queryInbox).toHaveBeenCalledTimes(1);
  });

});
