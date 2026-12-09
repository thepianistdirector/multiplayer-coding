import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ReviewQueueItem } from '@multiplayer/server';
import { ReviewQueue } from '../components/tanduna/ReviewQueue';
import { reviewHref, waitedFor } from '../lib/review-queue';

const HOUR = 3_600_000;
const item = (pullNumber: number, passedAt: number): ReviewQueueItem => ({
  taskId: 'tsk_1', questTitle: 'Quest one', pullNumber, title: `Fix ${pullNumber}`, htmlUrl: `https://github.com/o/r/pull/${pullNumber}`,
  authorLogin: 'octo', changedLines: 120, budget: 600, passedAt,
});

describe('review queue', () => {
  beforeAll(() => (globalThis as { React?: unknown }).React = React);
  afterAll(() => delete (globalThis as { React?: unknown }).React);

  it('links each pull request straight to its GitHub review, with the wait', () => {
    const now = 100 * HOUR;
    const html = renderToStaticMarkup(createElement(ReviewQueue, { slug: 'demo', items: [item(3, now - 72 * HOUR), item(9, now - 2 * HOUR)], now }));
    expect(html).toContain('href="https://github.com/o/r/pull/3/files"');
    expect(html).toContain('href="/projects/demo/tasks/tsk_1"');
    expect(html).toContain('waiting 3 days');
    expect(html).toContain('waiting 2 hours');
    expect(html.indexOf('#3 Fix 3')).toBeLessThan(html.indexOf('#9 Fix 9'));
    expect(html).toContain('120 / 600 lines');
  });

  it('says so when nothing waits', () => {
    expect(renderToStaticMarkup(createElement(ReviewQueue, { slug: 'demo', items: [], now: 0 }))).toContain('Nothing waits for review.');
  });

  it('words the wait in whole units', () => {
    expect(waitedFor(0, 30_000)).toBe('under a minute');
    expect(waitedFor(0, 5 * 60_000)).toBe('5 minutes');
    expect(waitedFor(0, HOUR)).toBe('1 hour');
    expect(waitedFor(0, 47 * HOUR)).toBe('47 hours');
    expect(waitedFor(0, 49 * HOUR)).toBe('2 days');
    expect(reviewHref('https://github.com/o/r/pull/3/')).toBe('https://github.com/o/r/pull/3/files');
  });
});
