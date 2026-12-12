import React, { createElement } from 'react';
import { renderToReadableStream } from 'react-dom/server.edge';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The landing goes out at once and fills in what is live with a handful of reads. It used to read
// every featured project four times over before sending a byte (about 5 s on 2026-12-10).
const mocks = vi.hoisted(() => ({ searchProjects: vi.fn(), listPublicProjectCards: vi.fn(), getPublicQuestFacets: vi.fn(), searchPublicQuests: vi.fn() }));
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('next/server', async (importOriginal) => ({ ...(await importOriginal<typeof import('next/server')>()), connection: async () => {} }));
vi.mock('../lib/actor', () => ({ currentActor: async () => null }));
vi.mock('../lib/app-instance', () => ({ getApp: async () => mocks }));

import LandingPage from '../app/page';
import { loadLandingData } from '../lib/landing';

const project = (n: number) => ({ id: `p${n}`, slug: `project-${n}`, name: `Project ${n}`, tagline: `Tagline ${n}`, category: '', kind: 'OPEN_SOURCE', licenseSpdx: 'MIT', visibility: 'PUBLIC' });
const card = (id: string) => ({
  progress: { project: { id }, progress: { total: 0, done: 0, active: 0, blocked: 0, cancelled: 0 }, waves: { total: 0, done: 0 }, originalBaseline: null },
  cover: null,
  available: id === 'p21' ? 3 : 0,
  activity: { kind: 'added', taskId: `tsk_${id}`, questTitle: `Quest of ${id}`, at: Number(id.slice(1)) * 1000 },
});

function twentyTwoProjects() {
  mocks.searchProjects.mockResolvedValue(Array.from({ length: 22 }, (_, n) => project(n)));
  mocks.listPublicProjectCards.mockImplementation(async (ids: string[]) => ids.map(card));
  mocks.getPublicQuestFacets.mockResolvedValue({ open: 640, categories: [] });
  mocks.searchPublicQuests.mockResolvedValue({ total: 600, quests: [{ project: { slug: 'project-3', name: 'Project 3', category: '' }, task: { id: 't1', title: 'Fix the parser', available: true }, sizeClass: null }] });
}

function counts(html: string) {
  return [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*><strong>([\d,]+)<\/strong> (ready to claim|open quests?|public projects?)<\/a>/g)]
    .map(([, href, value, label]) => [href, `${value} ${label}`]);
}

async function wholePage(): Promise<string> {
  const stream = await renderToReadableStream(await LandingPage());
  await stream.allReady;
  return (await new Response(stream).text()).replace(/<!-- -->/g, '');
}

beforeAll(() => vi.stubGlobal('React', React));
beforeEach(() => {
  for (const read of Object.values(mocks)) read.mockReset();
});

describe('landing data', () => {
  it('reads the same few things however many projects there are, and keeps the six that moved last', async () => {
    twentyTwoProjects();
    const data = await loadLandingData(mocks as never);
    expect(data.projects.map((entry) => entry.project.slug)).toEqual([21, 20, 19, 18, 17, 16].map((n) => `project-${n}`));
    expect(data).toMatchObject({ total: 22, openQuests: 640, readyQuests: 600, quest: { title: 'Fix the parser', project: 'Project 3', href: '/projects/project-3/quests/t1' } });
    expect(mocks.searchPublicQuests).toHaveBeenCalledWith({ q: '', available: true, limit: 1, offset: 0 });
    for (const read of Object.values(mocks)) expect(read).toHaveBeenCalledTimes(1);
  });
});

describe('landing page', () => {
  it('sends the page before the database answers', async () => {
    for (const read of Object.values(mocks)) read.mockReturnValue(new Promise(() => {}));
    const gaveUp = new AbortController();
    const stream = await renderToReadableStream(await LandingPage(), { signal: gaveUp.signal, onError: () => {} });
    gaveUp.abort();
    const html = await new Response(stream).text();
    expect(html).toContain('AI slop is killing open source.');
    expect(html).toContain('aria-busy="true"');
  });

  it('resolves equal activity by project name before limiting the landing to six cards', async () => {
    twentyTwoProjects();
    mocks.searchProjects.mockResolvedValue([20, 11, 4, 2, 5, 3, 12].map(project));
    mocks.listPublicProjectCards.mockImplementation(async (ids: string[]) =>
      ids.map((id) => ({ ...card(id), activity: { ...card(id).activity, at: 5000 } })));
    const data = await loadLandingData(mocks as never);
    expect(data.projects.map((entry) => entry.project.name)).toEqual([2, 3, 4, 5, 11, 12].map((n) => `Project ${n}`));
  });

  it('then shows a quest to take, the counts and what moved', async () => {
    twentyTwoProjects();
    const html = await wholePage();
    expect(html).toMatch(/Open now<\/span><a[^>]*href="\/projects\/project-3\/quests\/t1"/);
    expect(counts(html)).toEqual([
      ['/quests?open=1', '600 ready to claim'],
      ['/quests', '640 open quests'],
      ['/projects', '22 public projects'],
    ]);
    const destinations = [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>Find a quest/g)];
    expect(destinations.map(([, url]) => url)).toEqual(['/quests?open=1', '/quests?open=1']);
    expect(html).toContain('Link your GitHub account before opening a pull request.');
    expect(html).toContain('Quest of p21');
    expect(html).toContain('href="/projects/project-21/quests?available=1"');
    expect(html).toContain('aria-label="3 ready quests for Project 21"');
    expect(html).not.toContain('/projects/project-20/quests?available=1');
    expect(html).toContain('href="/projects/project-21/quests/tsk_p21"');
    // The first ticket and project choices have to be real, even when the page streams them.
    expect(html.indexOf('Open now')).toBeLessThan(html.indexOf('Example quest'));
    expect(html.indexOf('Quest of p21')).toBeLessThan(html.indexOf('Example verdicts'));
    expect(html).not.toContain('Tagline 15');
    expect(html).toMatch(/<a[^>]*href="\/projects"[^>]*>All 22 projects/);
  });

  it('labels a maintainer completion by its recorded date, without inferring a GitHub merge date', async () => {
    twentyTwoProjects();
    mocks.listPublicProjectCards.mockImplementation(async (ids: string[]) => ids.map((id) => ({
      ...card(id), activity: { ...card(id).activity, kind: 'completed', at: Date.now() - 60_000 },
    })));
    const html = await wholePage();
    expect(html).toContain('Marked done today');
    expect(html).not.toContain('Merged today');
  });

  it('does not label a project with no history as recently active', async () => {
    twentyTwoProjects();
    mocks.listPublicProjectCards.mockImplementation(async (ids: string[]) => ids.map((id) => ({ ...card(id), activity: null })));
    const html = await wholePage();
    expect(html).toContain('No activity yet');
    expect(html).not.toContain('Recently active projects');
  });

  it('distinguishes no available work from a failed read', async () => {
    twentyTwoProjects();
    mocks.searchPublicQuests.mockResolvedValue({ total: 0, quests: [] });
    const html = await wholePage();
    expect(counts(html).slice(0, 2)).toEqual([['/quests?open=1', '0 ready to claim'], ['/quests', '640 open quests']]);
    expect(html).not.toContain('Open now');
    const { LandingFacts } = await import('../components/tanduna/LandingLive');
    expect(await LandingFacts({ data: Promise.resolve(null) })).toBeNull();
  });

  it('offers the first seat, with no counts, while no project is public', async () => {
    mocks.searchProjects.mockResolvedValue([]);
    mocks.getPublicQuestFacets.mockResolvedValue({ open: 0, categories: [] });
    mocks.searchPublicQuests.mockResolvedValue({ total: 0, quests: [] });
    const html = await wholePage();
    expect(html).toContain('The first roadmaps are on their way');
    expect(html).toContain('This spot is for the first public roadmap.');
    expect(html).not.toContain('Open now');
    expect(html).not.toMatch(/\d+ public projects?/);
    expect(counts(html)).toEqual([]);
  });
});
