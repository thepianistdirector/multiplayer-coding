import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { loadNeedSummaries } from '../lib/project-needs-form';
import { exploreHref } from '../lib/campaign-discovery';
import { DiscoveryNeeds } from '../components/tanduna/DiscoveryNeeds';
it('queries every candidate in bounded batches with conjunctive filters', async () => {
  const ids = Array.from({ length: 205 }, (_, index) => `project-${index}`);
  const getPublicProjectNeedSummaries = vi.fn(async ({ projectIds }: { projectIds: string[] }) =>
    projectIds.map((projectId) => ({
      projectId,
      projectSlug: projectId,
      projectName: projectId,
      openNeedCount: projectId === 'project-204' ? 105 : 0,
      sample: [],
    })),
  );
  const result = await loadNeedSummaries({ getPublicProjectNeedSummaries }, [...ids, ids[0]!], {
    needKind: 'TESTING',
    skill: 'Rust',
  });
  expect(
    getPublicProjectNeedSummaries.mock.calls.map(([query]) => query.projectIds.length),
  ).toEqual([100, 100, 5]);
  for (const [query] of getPublicProjectNeedSummaries.mock.calls)
    expect(query).toMatchObject({ kind: 'TESTING', skill: 'Rust' });
  expect(result['project-204']?.openNeedCount).toBe(105);
  expect(Object.keys(result)).toHaveLength(205);
});
it('query failure remains failure instead of false absence', async () => {
  await expect(
    loadNeedSummaries(
      {
        getPublicProjectNeedSummaries: async () => {
          throw new Error('unavailable');
        },
      },
      ['one'],
      {},
    ),
  ).rejects.toThrow('unavailable');
});
it('preserves all compatible filters and omits pagination from new searches', () => {
  expect(
    exploreHref({
      q: 'map',
      kind: 'OPEN_SOURCE',
      category: 'tools',
      needs: '1',
      needKind: 'DESIGN',
      skill: 'UI',
    }),
  ).toBe('/explore?q=map&kind=OPEN_SOURCE&category=tools&needs=1&needKind=DESIGN&skill=UI');
});
it('silent zero, authoritative total, canonical link and no nested anchors', () => {
  expect(
    renderToStaticMarkup(
      React.createElement(DiscoveryNeeds, { needs: [], slug: 'demo', count: 0 }),
    ),
  ).toBe('');
  const need = {
    id: 'one',
    content: { kind: 'TESTING', summary: 'Test the flow', skills: ['Rust'] },
    destinationAvailable: true,
    destinationUrl: '/p/demo/tasks/late',
  } as Parameters<typeof DiscoveryNeeds>[0]['needs'][number];
  const html = renderToStaticMarkup(
    React.createElement(DiscoveryNeeds, { needs: [need], slug: 'demo', count: 101 }),
  );
  expect(html).toContain('101 open');
  expect(html).toContain('/p/demo/tasks/late');
  expect(html).toContain('View all open needs');
  expect(html).toContain('Rust');
  expect(html).not.toMatch(/<a[^>]*>[^]*?<a[^>]*>[^]*?<\/a>[^]*?<\/a>/);
});
