import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const actor = { id: 'u1', displayName: 'Bob', username: 'bob', isJamHost: false };
vi.mock('../lib/actor', () => ({ requireActor: async () => actor, currentActor: async () => actor }));
vi.mock('../lib/app-instance', () => ({
  getApp: async () => ({ capabilitiesFor: async () => new Set(['task.create']), listReviewQueue: async () => [] }),
}));
vi.mock('../lib/scoped', () => ({
  listActorProjects: async () => [],
  listPersonalRunners: async () => [],
  listProjectPulls: async () => ({ project: { id: 'p1', slug: 'demo', name: 'Demo' }, pulls: [] }),
}));

describe('empty states name the next step', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  it('offers the agent guide on an empty runners page, as Home does', async () => {
    const { default: RunnersPage } = await import('../app/app/runners/page');
    const html = renderToStaticMarkup(await RunnersPage());
    expect(html).toContain('No runners yet.');
    expect(html).toContain('href="/guide/work-with-your-agent"');
  });

  it('says which pull requests this list holds on an empty pulls page', async () => {
    const { default: PullsPage } = await import('../app/p/[projectSlug]/pulls/page');
    const html = renderToStaticMarkup(await PullsPage({ params: Promise.resolve({ projectSlug: 'demo' }) }));
    // A maintainer (this fixture) sees the review queue above, so the empty list names runner pull requests.
    expect(html).toContain('No runner pull requests yet.');
    expect(html).toContain('Draft pull requests that runners open for this project&#x27;s quests appear here.');
    expect(html).not.toContain('repository is connected');
    // A maintainer also sees the (empty) review queue above the list.
    expect(html).toContain('Nothing waits for review.');
  });
});
