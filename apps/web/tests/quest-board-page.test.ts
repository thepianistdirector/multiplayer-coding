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
        projectId: 'omit-project-id',
        // Every other quest carries instructions; an option's own extra fields stay on the server too.
        modelRequirement: i % 2 ? null : {
          note: 'omit-planning-note',
          allowed: [
            { provider: 'anthropic', model: 'claude-opus-5', minEffort: 'high', id: 'omit-option-id' },
            { provider: 'acme', model: 'acme-unlisted-model', minEffort: null },
          ],
        },
        planningRequirements: { evidence: 'omit-planning-requirement' }, planningSourceEvidence: 'omit-planning-source',
        supersession: { reason: 'omit-supersession' },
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
    expect(html.match(/Model instructions/g)).toHaveLength(24);
    expect(html.match(/Claude Opus 5/g)).toHaveLength(24);
    expect(html).toContain('Anthropic · effort high or higher');
    expect(html.match(/acme-unlisted-model/g)).toHaveLength(24);
    expect(JSON.stringify(page.props).match(/omit-[a-z-]+/g)).toBeNull();
    // The whole display boundary, field by field: a new field has to be added here on purpose.
    const sent = page.props.board.quests as { task: Record<string, unknown> }[];
    const ticket = ['project', 'task', 'prohibitedPaths', 'sizeClass'];
    const fields = ['id', 'title', 'goal', 'status', 'available', 'claim', 'wave', 'allowedPaths', 'requiredCommands', 'criteriaCount', 'acceptanceCriteria'];
    expect(sent.map((quest) => Object.keys(quest))).toEqual(sent.map(() => ticket));
    expect(sent.map((quest) => Object.keys(quest.task))).toEqual(sent.map((_, i) => (i % 2 ? fields : [...fields, 'allowedModels'])));
    expect(sent[0]!.task.allowedModels).toEqual([
      { provider: 'anthropic', model: 'claude-opus-5', minEffort: 'high' },
      { provider: 'acme', model: 'acme-unlisted-model', minEffort: null },
    ]);
    expect(quests[0]!.task.modelRequirement).toHaveProperty('note', 'omit-planning-note');
    expect(quests[0]!.task.acceptanceCriteria).toHaveLength(4);
  } finally {
    vi.unstubAllGlobals();
  }
});
