import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import Page from '../app/quests/page';

const app = vi.hoisted(() => ({ getPublicQuestFacets: vi.fn(), searchPublicQuests: vi.fn() }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => app }));
vi.mock('../lib/actor', () => ({ currentActor: async () => null }));

it('keeps a full board in server HTML and sends only the visible ticket fields for hydration', async () => {
  vi.stubGlobal('React', React);
  try {
    const quests = Array.from({ length: 48 }, (_, i) => ({
      project: { name: 'Flight', slug: 'flight', category: 'science' }, sizeClass: 'M', prohibitedPaths: ['private/**'],
      task: {
        id: 'tsk_' + i, title: 'Read route ' + i, goal: 'A traveller can find the next turn.',
        status: i ? 'READY' : 'CLAIMED', available: i > 0, revision: 7, revisionHash: 'omit-revision-hash',
        projectId: 'omit-project-id', modelRequirement: { note: 'omit-planning-note' },
        publication: { wave: { name: 'Wayfinding', id: 'omit-wave-id' } },
        claim: i ? null : { displayName: 'Bea', userId: 'omit-claim-identity', note: 'omit-claim-note', claimedAt: 1 },
        allowedPaths: ['map/**'], requiredCommands: ['pnpm test'],
        acceptanceCriteria: ['One', 'Two', 'Three', 'omit-criterion-four'],
      },
    }));
    app.getPublicQuestFacets.mockResolvedValue({ open: 50, categories: ['science'] });
    app.searchPublicQuests.mockResolvedValue({ quests, total: 50 });
    const page = await Page({ searchParams: Promise.resolve({ q: 'route' }) });
    const html = renderToStaticMarkup(page);
    expect(html.match(/data-preview=/g)).toHaveLength(48);
    expect(html).toContain('Claimed · Bea');
    expect(html).toContain('Wayfinding');
    expect(html).toContain('4 criteria');
    expect(html).toContain('1 more on the quest page');
    expect(html).toContain('href="/projects/flight/quests/tsk_47/brief"');
    expect(html).toContain('rel="next"');
    expect(JSON.stringify(page.props).match(/omit-[a-z-]+/g)).toBeNull();
    expect(quests[0]!.task.acceptanceCriteria).toHaveLength(4);
  } finally {
    vi.unstubAllGlobals();
  }
});
