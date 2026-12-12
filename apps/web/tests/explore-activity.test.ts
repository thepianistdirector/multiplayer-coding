import React from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import Projects from '../app/projects/page';

const { mixed, cards, search, currentActor, privateProgress } = vi.hoisted(() => {
  const project = (slug: string, name: string) => ({
    id: slug, slug, name, tagline: 'Choose a public project.', kind: 'OPEN_SOURCE', visibility: 'PUBLIC', category: 'science',
  });
  const mixed = [project('zero', 'Acorn'), project('z', 'beacon'), project('first', 'Waves'),
    project('blue', 'Atlas'), project('amber', 'Atlas'), project('last', 'Delta')];
  const event = (kind: string, at: number) => ({ kind, at, taskId: 'q', questTitle: 'A quest' });
  const cards = { covers: {}, progress: {}, available: { first: 4, zero: 0, z: 1 }, activity: {
    z: event('claimed', 200), first: event('passed', 300), blue: event('merged', 200),
    amber: event('added', 200), last: event('completed', 100), zero: null,
  } };
  return { mixed, cards, privateProgress: vi.fn().mockResolvedValue({}), search: vi.fn(async () => mixed), currentActor: vi.fn().mockResolvedValue(null) };
});
vi.mock('../lib/actor', () => ({ currentActor }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => ({ searchProjects: search }) }));
vi.mock('../lib/project-progress', () => ({ loadPublicDiscoveryCards: async () => cards, loadDiscoveryProgress: privateProgress }));
vi.mock('next/navigation', () => ({ usePathname: () => '/projects', useRouter: () => ({ refresh: () => {} }) }));

async function view(params: Record<string, string | string[]>) {
  return renderToStaticMarkup(await Projects({ searchParams: Promise.resolve(params) }));
}

function order(html: string) {
  return [...html.matchAll(/<h3><a[^>]*href="\/projects\/([a-z]+)"/g)].map((m) => m[1]);
}

describe('public project order', () => {
  beforeAll(() => vi.stubGlobal('React', React));
  afterAll(() => vi.unstubAllGlobals());

  it('starts with recent public work, breaking ties by name and slug, with quiet projects last', async () => {
    const html = await view({});
    expect(order(html)).toEqual(['first', 'amber', 'blue', 'z', 'last', 'zero']);
    expect(html).toContain('Gauntlet passed');
    expect(html).toContain('aria-label="Sort public projects"');
    expect(html).toMatch(/<a[^>]+aria-current="page"[^>]*>Recent activity<\/a>/);
    expect(html).toContain('href="/projects?sort=name"');
    expect(mixed.map((p) => p.slug)).toEqual(['zero', 'z', 'first', 'blue', 'amber', 'last']);
  });

  it('hydrates a complete, ordered catalogue without serializing whole records or unrelated rows', async () => {
    currentActor.mockResolvedValueOnce({ id: 'user-7', username: 'night', displayName: 'Night', email: 'omit-email', isPlatformAdmin: true });
    const hidden = { ...mixed[0]!, name: 'Night flight', slug: 'night', id: 'night', visibility: 'PRIVATE', licenseSpdx: 'omit-private-license' };
    search.mockResolvedValueOnce([{ ...mixed[0]!, descriptionMarkdown: 'omit-description' }, ...mixed.slice(1), hidden]);
    const event = { ...cards.activity.first, internal: 'omit-activity-data' };
    const thumb = { id: 'cover-2', altText: 'Visible illustration', caption: 'omit-unused-caption', isReference: true, uploadKey: 'omit-upload-key' };
    const stats = {
      progress: { done: 0, active: 1, total: 2, blocked: 0, cancelled: 0, internal: 'omit-progress' },
      originalTaskCount: null, waves: { total: 2, done: 0, internal: 'omit-wave-plan' },
      linkedPulls: { total: 1, open: 1, closed: 0, merged: 0, internal: 'omit-pull-data' },
    };
    privateProgress.mockResolvedValueOnce({ night: { ...stats, linkedPulls: { total: 87, open: 6, closed: 1, merged: 80 } } });
    try {
      Object.assign(cards.covers, { first: thumb, outside: { ...thumb, altText: 'omit-outside' } });
      Object.assign(cards.progress, { first: stats });
      cards.activity.first = event;
      const screen = await Projects({ searchParams: Promise.resolve({}) });
      const body = renderToStaticMarkup(screen);
      expect(order(body).slice(0, 3)).toEqual(['first', 'amber', 'blue']);
      expect(search).toHaveBeenLastCalledWith('user-7', '');
      expect(screen.props.viewer).toEqual({ displayName: 'Night', username: 'night' });
      expect(screen.props).not.toHaveProperty('children');
      expect(screen.props.progressByProject.night).toEqual({
        progress: { done: 0, active: 1, total: 2, blocked: 0 },
        waves: { total: 2, done: 0 },
        originalTaskCount: null,
      });
      expect(screen.props.progressByProject.first.linkedPulls).toEqual({ total: 1, open: 1, closed: 0, merged: 0 });
      // All results share the same category, so offering it would select everything.
      expect(body).not.toContain('Filter by category');
      expect(screen.props.otherProjects[0]).not.toHaveProperty('licenseSpdx');
      expect(screen.props.publicProjects.map((p: { slug: string }) => p.slug)).toEqual(['first', 'amber', 'blue', 'z', 'last', 'zero']);
      expect(screen.props.otherProjects).toMatchObject([{ slug: 'night', visibility: 'PRIVATE' }]);
      expect(body).toContain('Also visible to you');
      expect(body).toContain('Night flight');
      expect(body).toContain('Visible illustration');
      expect(body).toContain('1 linked PR');
      expect(body).toContain('id="explore-q"');
      expect(body).toContain('href="/projects/first/quests?available=1"');
      const sent = JSON.stringify(screen.props);
      expect(sent).not.toContain('omit-');
      expect(sent).toContain('Night flight');
      expect(sent).toContain('Visible illustration');
      expect(sent).toContain('A quest');
      expect(screen.props.now).toEqual(expect.any(Number));
    } finally {
      delete (cards.covers as Record<string, unknown>).first;
      delete (cards.covers as Record<string, unknown>).outside;
      delete (cards.progress as Record<string, unknown>).first;
      Reflect.deleteProperty(cards.activity.first, 'internal');
    }
  });

  it('keeps the full list next to a real ready count and distinguishes zero from unknown', async () => {
    const html = await view({});
    expect(html).toContain('href="/projects/first/quests?available=1"');
    expect(html).toContain('aria-label="4 ready quests for Waves"');
    expect(html).toContain('aria-label="1 ready quest for beacon"');
    expect(html.match(/\?available=1"/g)).toHaveLength(2);
    expect(html.match(/0 ready/g)).toHaveLength(1);
    expect(html.match(/aria-label="View quests for /g)).toHaveLength(mixed.length);
  });

  it('preserves a search, filters and ordering across the form, sort links and empty results', async () => {
    const html = await view({ q: 'sky view', category: 'science', kind: 'OPEN_SOURCE', sort: ['name', 'bad'] });
    expect(order(html)).toEqual(['zero', 'amber', 'blue', 'z', 'last', 'first']);
    expect(search).toHaveBeenCalledWith(null, 'sky view');
    expect(html).toMatch(/<a[^>]+aria-current="page"[^>]*>Name A–Z<\/a>/);
    expect(html).toContain('name="sort" value="name"');
    expect(html).toContain('href="/projects?q=sky+view&amp;kind=OPEN_SOURCE&amp;category=science"');
    expect(html).toContain('href="/projects?q=sky+view&amp;kind=OPEN_SOURCE&amp;sort=name"');
    const empty = await view({ kind: 'absent', sort: 'name' });
    expect(empty).toContain('No public projects match.');
    expect(empty).toMatch(/href="\/projects\?sort=name"[^>]*>Clear filters/);
    expect(order(await view({ sort: 'bad' }))).toEqual(order(await view({})));
  });
});
