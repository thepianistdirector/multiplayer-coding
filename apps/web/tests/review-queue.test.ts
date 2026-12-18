import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReviewQueueItem } from '@multiplayer/server';
import HowItWorks from '../app/how-it-works/page';
import Review from '../app/review/page';

const mocks = vi.hoisted(() => ({
  currentActor: vi.fn(),
  countReviewQueue: vi.fn(),
  listReviewQueuePage: vi.fn(),
}));
vi.mock('../lib/actor', () => ({ currentActor: mocks.currentActor }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => mocks }));
vi.mock('next/navigation', () => ({ usePathname: () => '/review', useRouter: () => ({ refresh: () => {} }) }));

const actor = { id: 'reviewer', username: 'riley', displayName: 'Riley' };
function item(n: number): ReviewQueueItem {
  return {
    pullNumber: n, title: 'Correct the offsets', htmlUrl: `https://github.com/org/tide/pull/${n}`,
    taskId: 'task-' + n, questTitle: 'Fix the tide table', projectSlug: 'tide', projectName: 'Tide',
    evidence: { headSha: 'a'.repeat(40), publishState: 'FAILED', checks: [{ key: 'ci', status: 'pass' }] },
    authorLogin: null, changedLines: null, budget: null, passedAt: Date.now() - (101 - n) * 60_000,
  };
}

const whole = (items: unknown[]) => ({ items, nextCursor: null });
/** The first hundred of a longer queue. */
const firstOfMore = () => ({ items: Array.from({ length: 100 }, (_, index) => item(index + 1)), nextCursor: 'after 100' });

function reviewLinks(html: string) {
  const header = html.split('</header>')[0]!;
  return [...header.matchAll(/<a [^>]*href="\/review"[^>]*>([\s\S]*?)<\/a>/g)].map((link) => link[1]!);
}

describe('Review in the site bar, menu and queue', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.currentActor.mockResolvedValue(actor);
  });

  it('reads one total for the current person and keeps guest and other accounts separate', async () => {
    mocks.countReviewQueue.mockResolvedValueOnce(3).mockResolvedValueOnce(0);
    const first = reviewLinks(renderToStaticMarkup(await HowItWorks()));
    expect(first).toHaveLength(2);
    for (const link of first) expect(link).toContain('3 pull requests awaiting review');
    mocks.currentActor.mockResolvedValueOnce(null);
    expect(reviewLinks(renderToStaticMarkup(await HowItWorks()))).toHaveLength(0);
    mocks.currentActor.mockResolvedValueOnce({ ...actor, id: 'another' });
    const other = reviewLinks(renderToStaticMarkup(await HowItWorks()));
    expect(other).toHaveLength(2);
    for (const link of other) expect(link).not.toContain('awaiting review');
    expect(mocks.countReviewQueue.mock.calls).toEqual([['reviewer'], ['another']]);
  });

  it('keeps both links without inventing a zero if the optional count fails', async () => {
    mocks.countReviewQueue.mockRejectedValueOnce(new Error('private error'));
    const page = renderToStaticMarkup(await HowItWorks());
    expect(mocks.countReviewQueue).toHaveBeenCalledTimes(1);
    expect(reviewLinks(page)).toHaveLength(2);
    expect(page).not.toMatch(/private error|awaiting review|td-review-count/);
  });

  it('uses the complete global list once and names missing evidence', async () => {
    mocks.listReviewQueuePage.mockResolvedValueOnce(whole([item(1)]));
    const html = renderToStaticMarkup(await Review());
    expect(mocks.listReviewQueuePage.mock.calls).toEqual([['reviewer', {}]]);
    expect(mocks.countReviewQueue).not.toHaveBeenCalled();
    expect(html).toContain('Author unavailable');
    expect(html).toContain('Size unavailable');
    expect(html).toContain('Partial details');
    expect(html).toContain('Not on GitHub yet: retrying');
    expect(html).toContain('<dt>CI</dt><dd>Passed</dd>');
    expect(html).toContain('<dt>Claim</dt><dd>Unavailable</dd>');
    expect(html).not.toContain('data-tone="success"');
    expect(html).toContain('https://github.com/org/tide/pull/1/files');
    for (const link of reviewLinks(html)) expect(link).toContain('1 pull request awaiting review');
  });

  it('retains a recorded size warning without treating it as a failed verdict', async () => {
    mocks.listReviewQueuePage.mockResolvedValueOnce(whole([{
      ...item(2), authorLogin: 'mia', changedLines: 330, budget: 250,
      evidence: {
        headSha: 'b'.repeat(40), publishState: 'PUBLISHED',
        checks: ['link', 'claim', 'fence', 'size', 'ci'].map((key) => ({ key, status: key === 'size' ? 'warn' : 'pass' })),
      },
    }]));
    const html = renderToStaticMarkup(await Review());
    expect(html).toContain('Gauntlet passed');
    expect(html).toContain('Size warning');
    expect(html).toContain('b'.repeat(40));
    expect(html).toContain('On GitHub');
    expect(html).toContain('Check proof commands, model and independent reviews on GitHub.');
    expect(html).not.toContain('data-tone="success"');
  });

  it('preserves partial size evidence and never renders a blank login as an author', async () => {
    mocks.listReviewQueuePage.mockResolvedValueOnce(whole([
      { ...item(1), authorLogin: '   ', budget: 250 },
      { ...item(2), authorLogin: 'mira', changedLines: 1 },
      { ...item(3), changedLines: 0, budget: 300 },
    ]));
    const html = renderToStaticMarkup(await Review());
    expect(html).toContain('Author unavailable · Size unavailable · 250-line budget at check');
    expect(html).toContain('@mira · 1 line at check · Budget unavailable');
    expect(html).toContain('0 of 300 lines at check');
  });

  it.each([null, 95])('does not present a capped list as a total on a failed or racing read (%s)', async (total) => {
    mocks.listReviewQueuePage.mockResolvedValueOnce(firstOfMore());
    if (total === null) mocks.countReviewQueue.mockRejectedValueOnce(new Error('private error'));
    else mocks.countReviewQueue.mockResolvedValueOnce(total);
    const html = renderToStaticMarkup(await Review());
    expect(html).toContain('Showing the first 100 pull requests');
    expect(html).not.toContain('td-review-count');
    expect(html).not.toContain('private error');
    expect(html).not.toMatch(/<h1[^>]*>Review[^<]*<span/);
    expect(mocks.countReviewQueue).toHaveBeenCalledTimes(1);
  });

  it('keeps the exact total separate from the first 100 rows', async () => {
    mocks.listReviewQueuePage.mockResolvedValueOnce(firstOfMore());
    mocks.countReviewQueue.mockResolvedValueOnce(107);
    const html = renderToStaticMarkup(await Review());
    expect(reviewLinks(html)).toHaveLength(2);
    for (const link of reviewLinks(html)) {
      expect(link).toContain('107 pull requests awaiting review');
      expect(link).toMatch(/td-review-count[^>]*>107</);
    }
    expect(html).toContain('Showing the first 100 of 107');
    expect(html.indexOf('/tide/pull/1/files')).toBeLessThan(html.indexOf('/tide/pull/100/files'));
    expect(html).not.toContain('/tide/pull/101/files');
    // The rest is one keyboard-reachable link away; the first page offers no way back to itself.
    expect(html).toMatch(/<nav[^>]*aria-label="Review queue pages"[^>]*>\s*<a [^>]*href="\/review\?after=after%20100"[^>]*>Next page<\/a>/);
    expect(html).not.toContain('Back to the oldest');
  });

  it('shows a later page with the way on and the way back to the oldest', async () => {
    mocks.listReviewQueuePage.mockResolvedValueOnce({ items: [item(101), item(102)], nextCursor: 'after 102' });
    mocks.countReviewQueue.mockResolvedValueOnce(207);
    const html = renderToStaticMarkup(await Review({ searchParams: Promise.resolve({ after: 'after 100' }) }));
    expect(mocks.listReviewQueuePage.mock.calls).toEqual([['reviewer', { after: 'after 100' }]]);
    expect(html).toContain('Showing 2 more of 207 pull requests that passed the Gauntlet, oldest first.');
    expect(html).toContain('/tide/pull/101/files');
    const nav = /<nav[^>]*aria-label="Review queue pages"[^>]*>([\s\S]*?)<\/nav>/.exec(html)![1]!;
    expect([...nav.matchAll(/<a [^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((link) => [link[1], link[2]])).toEqual([
      ['/review', 'Back to the oldest'], ['/review?after=after%20102', 'Next page'],
    ]);
    for (const link of reviewLinks(html)) expect(link).toContain('207 pull requests awaiting review');
  });

  it('ends on the last page, and starts again from the oldest when a page link is stale', async () => {
    mocks.listReviewQueuePage.mockResolvedValueOnce(whole([item(201)]));
    mocks.countReviewQueue.mockResolvedValueOnce(201);
    const last = renderToStaticMarkup(await Review({ searchParams: Promise.resolve({ after: 'after 200' }) }));
    expect(last).toContain('Back to the oldest');
    expect(last).not.toContain('Next page');

    mocks.listReviewQueuePage.mockRejectedValueOnce(Object.assign(new Error('bad cursor'), { code: 'INVALID_INPUT' })).mockResolvedValueOnce(whole([item(1)]));
    const stale = renderToStaticMarkup(await Review({ searchParams: Promise.resolve({ after: 'gone' }) }));
    expect(mocks.listReviewQueuePage.mock.calls.slice(1)).toEqual([['reviewer', { after: 'gone' }], ['reviewer', {}]]);
    expect(stale).toContain('/tide/pull/1/files');
    expect(stale).not.toContain('Back to the oldest');
    expect(stale).not.toContain('bad cursor');
  });
});
